# -*- coding: utf-8 -*-
"""LLM 모델 속도·정확도 비교 스크립트 (개발용, 일회성).

실제 서비스 코드(app/ai/llm.py)는 건드리지 않고, 같은 프롬프트·스키마를 그대로 재사용해서
후보 모델들에 각각 호출해보고 응답 시간과 분류/추출 정확도를 비교한다.

실행: docker exec m-ai-api-1 python scripts/bench_llm_models.py
(컨테이너 안에서 실행해야 OPENAI_API_KEY 등 .env 값과 langchain/openai 패키지를 그대로 쓸 수 있다)
"""
import time

from dotenv import load_dotenv
from langchain.chat_models import init_chat_model

load_dotenv()

# ── 비교할 모델들. ──
# reasoning_effort: 이 모델이 reasoning_effort 파라미터를 지원하면 "none", 아니면 None(안 보냄).
MODELS = [
    {"name": "gpt-5.6-luna", "reasoning_effort": "none"},
    {"name": "gpt-4o-mini", "reasoning_effort": None},
    # gpt-5.6-luna 와 같은 계열이라 reasoning_effort="none"으로 우선 넣어둠.
    # 호출 시 이 파라미터 때문에 오류가 나면(예: "Unsupported parameter") None으로 바꿔서 다시 실행할 것.
    {"name": "gpt-6-luna", "reasoning_effort": "none"},
]

TRIALS = 2  # 케이스마다 이만큼 반복해서 평균 낸다


def build_model(cfg: dict):
    kwargs = {"model_provider": "openai", "temperature": 0}
    if cfg["reasoning_effort"]:
        kwargs["reasoning_effort"] = cfg["reasoning_effort"]
    return init_chat_model(cfg["name"], **kwargs)


# ── 실제 앱이 쓰는 프롬프트·스키마를 그대로 재사용 ──
from app.ai.nodes.supervisor import SUPERVISOR_SYSTEM, SupervisorDecision
from app.ai.nodes.market import MARKET_ORDER_SYSTEM, MarketOrderInfo

# 라우팅 케이스: (사용자 발화, 정답 route)
# "쌀 취소할게" 는 gpt-4o-mini 에서 실제로 잘못 분류됐던(market이 아니라 other로 감) 케이스다.
ROUTING_CASES = [
    ("장보고 싶어", "market"),
    ("품앗이 목록 보여줘", "pumasi"),
    ("요즘 마을에 무슨 소식 있어?", "village_info"),
    ("이제 그만할게", "exit_check"),
    ("쌀 취소할게", "market"),
    ("내가 지원한 거 취소할래", "pumasi"),
]

# 주문 추출 케이스: (사용자 발화, 검증 함수)
def _check_multi_item(result: MarketOrderInfo) -> bool:
    names = {item.product for item in result.items}
    qtys = {item.quantity for item in result.items}
    return len(result.items) == 3 and not result.wants_search and qtys == {1}

def _check_search(result: MarketOrderInfo) -> bool:
    return result.wants_search and not result.items

def _check_change_qty(result: MarketOrderInfo) -> bool:
    return len(result.items) == 1 and result.items[0].quantity == 3

EXTRACTION_CASES = [
    ("계란 하나, 물 하나, 우유 일리터 하나 시킬래", _check_multi_item),
    ("라면 있어?", _check_search),
    ("계란 3개로 바꿔줘", _check_change_qty),
]


def run_routing(model, text: str):
    router = model.with_structured_output(SupervisorDecision)
    start = time.perf_counter()
    decision = router.invoke([
        {"role": "system", "content": SUPERVISOR_SYSTEM},
        {"role": "user", "content": f"""
현재 보고 있는 마을 공지: 없음
현재 진행 중인 기능: 없음
답을 기다리는 질문: 없음
사용자 발화: {text}
"""},
    ])
    elapsed = time.perf_counter() - start
    return decision.route, elapsed


def run_extraction(model, text: str):
    extractor = model.with_structured_output(MarketOrderInfo)
    start = time.perf_counter()
    result = extractor.invoke([
        {"role": "system", "content": MARKET_ORDER_SYSTEM},
        {"role": "user", "content": f"""
[장바구니]
(비어 있음)

수량을 아직 말하지 않은 상품:
{{'items': []}}

사용자에게 번호를 붙여 보여준 상품:
(없음)

사용자 발화:
{text}
"""},
    ])
    elapsed = time.perf_counter() - start
    return result, elapsed


def main():
    report_lines = []

    for cfg in MODELS:
        report_lines.append(f"\n{'='*60}\n모델: {cfg['name']}\n{'='*60}")
        try:
            model = build_model(cfg)
        except Exception as e:
            report_lines.append(f"  모델 초기화 실패: {e}")
            continue

        total_latency = 0.0
        total_calls = 0
        correct = 0
        total_checks = 0

        report_lines.append("-- 라우팅 분류 --")
        for text, expected in ROUTING_CASES:
            latencies = []
            got = None
            error = None
            for _ in range(TRIALS):
                try:
                    got, elapsed = run_routing(model, text)
                    latencies.append(elapsed)
                except Exception as e:
                    error = str(e)
                    break
            total_checks += 1
            if error:
                report_lines.append(f"  [오류] '{text}' -> {error}")
                continue
            avg = sum(latencies) / len(latencies)
            total_latency += sum(latencies)
            total_calls += len(latencies)
            ok = got == expected
            if ok:
                correct += 1
            mark = "O" if ok else "X"
            report_lines.append(
                f"  [{mark}] '{text}' -> got={got} expected={expected} 평균 {avg*1000:.0f}ms"
            )

        report_lines.append("-- 주문 추출 --")
        for text, check_fn in EXTRACTION_CASES:
            latencies = []
            result = None
            error = None
            for _ in range(TRIALS):
                try:
                    result, elapsed = run_extraction(model, text)
                    latencies.append(elapsed)
                except Exception as e:
                    error = str(e)
                    break
            total_checks += 1
            if error:
                report_lines.append(f"  [오류] '{text}' -> {error}")
                continue
            avg = sum(latencies) / len(latencies)
            total_latency += sum(latencies)
            total_calls += len(latencies)
            ok = check_fn(result)
            if ok:
                correct += 1
            mark = "O" if ok else "X"
            items_repr = [(i.product, i.quantity, i.remove) for i in result.items]
            report_lines.append(
                f"  [{mark}] '{text}' -> items={items_repr} wants_search={result.wants_search} 평균 {avg*1000:.0f}ms"
            )

        if total_calls:
            report_lines.append(
                f"\n  요약: 정확도 {correct}/{total_checks}, 평균 응답 시간 {(total_latency/total_calls)*1000:.0f}ms"
            )

    output = "\n".join(report_lines)
    print(output)
    with open("scripts/bench_llm_models_result.txt", "w", encoding="utf-8") as f:
        f.write(output)


if __name__ == "__main__":
    main()
