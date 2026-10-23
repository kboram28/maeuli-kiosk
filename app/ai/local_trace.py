# [AI 추가] 261012 LangSmith 대신 쓰는 로컬 실행 기록
# LangSmith 와 같은 LangChain 콜백으로 한 턴 동안의 실행을 모아서 응답에 실어 보낸다 (외부로 보내지 않는다).
# - 노드: 지나간 그래프 노드와 걸린 시간, 노드가 바꾼 state
# - 분기: route_after_* 함수가 고른 길
# - Jev: 어떤 질문(tag)에 무엇을 골랐는지, confidence·probabilities
# - GPT: 모델 이름, structured output 이름, 보낸 메시지, 받은 답, 토큰 수, 걸린 시간
# - 오류: 어느 실행에서 어떤 오류가 났는지
# 시나리오 실행기(app/ai/test_ai_scenarios.py)가 CSV 요약 열과 _trace.jsonl 상세 기록으로 저장한다.
import time
from typing import Any
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler

MAX_TEXT = 4000  # 긴 문자열(목록 프롬프트 등)은 이 길이까지만 남긴다
MAX_ITEMS = 30  # 긴 목록은 앞쪽만 남긴다
MAX_DEPTH = 6

# [AI 추가] 261020 supervisor 는 기능을 바꿀 때 flow_state_reset() 으로 모든 기능의 진행 상태를 비워서 돌려준다.
# 원래 비어 있던 값을 다시 비운 것까지 남기면 state_changes 가 읽기 어려워서,
# supervisor 는 라우팅 결과 키만 항상 남기고 나머지는 실제로 값이 있다가 비워진 키만 남긴다.
SUPERVISOR_ROUTING_KEYS = ("selected_agent", "should_end", "active_flow")


def to_plain(value: Any, depth: int = 0) -> Any:
    """JSON 으로 저장할 수 있게 바꾼다 (pydantic·메시지 객체 포함). 너무 긴 값은 자른다."""
    if depth > MAX_DEPTH:
        return "…"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return value if len(value) <= MAX_TEXT else value[:MAX_TEXT] + f"…(+{len(value) - MAX_TEXT}자)"
    if isinstance(value, dict):
        return {str(k): to_plain(v, depth + 1) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        items = list(value)
        plain = [to_plain(v, depth + 1) for v in items[:MAX_ITEMS]]
        if len(items) > MAX_ITEMS:
            plain.append(f"…(+{len(items) - MAX_ITEMS}개)")
        return plain
    if hasattr(value, "content") and hasattr(value, "type"):  # LangChain 메시지 (pydantic 이라 model_dump 보다 먼저 본다)
        return {"role": value.type, "content": to_plain(value.content, depth + 1)}
    if hasattr(value, "model_dump"):
        try:
            return to_plain(value.model_dump(), depth + 1)
        except Exception:
            pass
    return to_plain(str(value), depth + 1)


class LocalTrace(BaseCallbackHandler):
    """graph.invoke(config={"callbacks": [trace]}) 로 넘기면 그 턴의 실행을 모은다."""

    def __init__(self):
        self.started = time.perf_counter()
        self.runs: list[dict] = []
        self.by_id: dict[UUID, dict] = {}
        self.graph_id: UUID | None = None  # 그래프 전체 실행 (노드는 이 실행의 바로 아래)
        self.node_ids: set[UUID] = set()

    # ── 공통 ──
    def _now_ms(self) -> int:
        return round((time.perf_counter() - self.started) * 1000)

    def _open(self, run_id: UUID, parent_run_id: UUID | None, kind: str, name: str | None, metadata: dict | None, **fields):
        run = {
            "kind": kind,
            "name": name,
            "node": (metadata or {}).get("langgraph_node"),
            "start_ms": self._now_ms(),
            **fields,
        }
        self.runs.append(run)
        self.by_id[run_id] = run
        return run

    def _close(self, run_id: UUID, **fields):
        run = self.by_id.pop(run_id, None)
        if run is not None:
            run["ms"] = self._now_ms() - run["start_ms"]
            run.update(fields)

    # ── 체인: 그래프 노드, 분기 함수, Jev ──
    def on_chain_start(self, serialized, inputs, *, run_id, parent_run_id=None, metadata=None, name=None, **kwargs):
        name = name or (serialized or {}).get("name")

        if parent_run_id is None and self.graph_id is None:  # 그래프 전체
            self.graph_id = run_id
        elif name == "TypeSafeClassifier":  # Jev
            questions = (inputs.get("questions") or {}) if isinstance(inputs, dict) else {}
            state = inputs.get("state") if isinstance(inputs, dict) else inputs
            self._open(run_id, parent_run_id, "jev", name, metadata, tags=list(questions), input=to_plain(state))
        elif parent_run_id is not None and parent_run_id == self.graph_id:  # 그래프 노드
            self.node_ids.add(run_id)
            run = self._open(run_id, parent_run_id, "node", name, metadata)
            if name == "supervisor" and isinstance(inputs, dict):  # [AI 추가] 261020 바뀐 값만 남기려고 실행 전 state 를 잠시 둔다
                run["_before"] = inputs
        elif parent_run_id in self.node_ids and name and name[:1].islower():  # 노드 뒤의 조건부 분기 함수 (route_after_* 등)
            self._open(run_id, parent_run_id, "route", name, metadata)
        # 그 밖의 내부 체인(RunnableSequence, 파서 등 클래스 이름)은 기록하지 않는다

    def on_chain_end(self, outputs, *, run_id, **kwargs):
        run = self.by_id.get(run_id)
        if run is None:
            return
        if run["kind"] == "jev":
            choices = getattr(outputs, "choices", None) or {}
            self._close(run_id, output={
                tag: {
                    "choice": getattr(answer, "choice", None),
                    "confidence": getattr(answer, "confidence", None),
                    "probabilities": to_plain(getattr(answer, "probabilities", None)),
                }
                for tag, answer in choices.items()
            })
        elif run["kind"] == "route":
            self._close(run_id, output=to_plain(outputs))
        else:  # 노드: 이 노드가 바꾼 state 만 남는다
            before = run.pop("_before", None)
            if before is not None and isinstance(outputs, dict):  # [AI 추가] 261020 supervisor
                outputs = {
                    k: v for k, v in outputs.items()
                    if k in SUPERVISOR_ROUTING_KEYS or to_plain(v) != to_plain(before.get(k)) and (v or before.get(k))
                }
            self._close(run_id, output=to_plain(outputs))

    def on_chain_error(self, error, *, run_id, **kwargs):
        self._close(run_id, error=repr(error))

    # ── GPT ──
    def on_chat_model_start(self, serialized, messages, *, run_id, parent_run_id=None, metadata=None, invocation_params=None, name=None, **kwargs):
        params = invocation_params or {}
        schema = params.get("response_format")
        tools = params.get("tools") or []
        schema_name = getattr(schema, "__name__", None) or (
            ", ".join(t.get("function", {}).get("name", "") for t in tools if isinstance(t, dict)) or None
        )
        self._open(run_id, parent_run_id, "gpt", schema_name or name or "chat_model", metadata,
                   model=params.get("model") or params.get("model_name"),
                   input=[to_plain(m) for batch in messages for m in batch])

    def on_llm_start(self, serialized, prompts, *, run_id, parent_run_id=None, metadata=None, invocation_params=None, name=None, **kwargs):
        params = invocation_params or {}
        self._open(run_id, parent_run_id, "gpt", name or "llm", metadata,
                   model=params.get("model") or params.get("model_name"), input=to_plain(prompts))

    def on_llm_end(self, response, *, run_id, **kwargs):
        generation = response.generations[0][0] if response.generations and response.generations[0] else None
        message = getattr(generation, "message", None)
        usage = getattr(message, "usage_metadata", None) or {}
        parsed = (getattr(message, "additional_kwargs", None) or {}).get("parsed")
        output = parsed if parsed is not None else (
            getattr(message, "tool_calls", None) or getattr(message, "content", None) or getattr(generation, "text", None)
        )
        self._close(run_id, output=to_plain(output),
                    input_tokens=usage.get("input_tokens"), output_tokens=usage.get("output_tokens"))

    def on_llm_error(self, error, *, run_id, **kwargs):
        self._close(run_id, error=repr(error))

    # ── 검색(RAG) ──
    def on_retriever_start(self, serialized, query, *, run_id, parent_run_id=None, metadata=None, name=None, **kwargs):
        self._open(run_id, parent_run_id, "retriever", name, metadata, input=to_plain(query))

    def on_retriever_end(self, documents, *, run_id, **kwargs):
        self._close(run_id, output=[to_plain(getattr(d, "metadata", None)) for d in documents[:MAX_ITEMS]],
                    count=len(documents))

    def on_retriever_error(self, error, *, run_id, **kwargs):
        self._close(run_id, error=repr(error))

    # ── 결과 ──
    def summary(self) -> dict:
        """CSV 한 줄에 넣을 요약 + 상세 실행 목록."""
        def label(run: dict) -> str:
            if run["kind"] == "jev":
                picks = ",".join(f"{tag}={v.get('choice')}" for tag, v in (run.get("output") or {}).items())
                return f"Jev({run['node']}.{picks or ','.join(run.get('tags') or [])})"
            return f"GPT({run['node']}:{run['name']})"

        model_runs = [r for r in self.runs if r["kind"] in ("jev", "gpt")]
        gpt_runs = [r for r in self.runs if r["kind"] == "gpt"]
        return {
            "graph_ms": self._now_ms(),
            "node_path": " > ".join(f"{r['name']}({r.get('ms', '?')}ms)" for r in self.runs if r["kind"] == "node"),
            "model_calls": " > ".join(label(r) for r in model_runs) or "-",
            "jev_calls": sum(r["kind"] == "jev" for r in self.runs),
            # [AI 추가] 261023 Jev 가 고른 값과 confidence (chat 로그에도 남기려고 runs 에서 꺼낸다)
            "route_confidence": [
                {"at": f"{r['node']}.{tag}", "choice": v.get("choice"), "confidence": v.get("confidence")}
                for r in self.runs if r["kind"] == "jev"
                for tag, v in (r.get("output") or {}).items()
            ],
            "gpt_calls": len(gpt_runs),
            "gpt_ms": sum(r.get("ms") or 0 for r in gpt_runs),
            "input_tokens": sum(r.get("input_tokens") or 0 for r in gpt_runs),
            "output_tokens": sum(r.get("output_tokens") or 0 for r in gpt_runs),
            "errors": [f"{r['kind']}:{r['name']}: {r['error']}" for r in self.runs if r.get("error")],
            "runs": self.runs,
        }
