#!/usr/bin/env python3
"""[AI 추가] 261027 AI-029 CPU/GPU 처리시간 표 만들기 (app/ai/perf_log.py 가 남긴 perf 기록 → 마크다운 표)

  python scripts/perf_table.py                         # 오늘 logs/ai/perf_*.jsonl 에서 최근 5회
  python scripts/perf_table.py --date 20261027 --last 5
  python scripts/perf_table.py --traces 3f2a...,9b1c...   # 회차를 trace_id 로 직접 고르기 (앞 8자리만 써도 된다)
  python scripts/perf_table.py --docker-log api.log    # docker compose logs api > api.log 로 받은 파일도 읽는다
  python scripts/perf_table.py --out logs/ai/perf_report.md

- 한 행 = 음성 발화 하나(trace_id). 브라우저 기록(browser_result)이 있는 발화만 회차로 센다.
- CPU / GPU 는 그 발화 첫 TTS 문장을 합성한 모델의 실제 장치(tts_synth_model.device)로 나눈다.
  캐시 적중으로 합성하지 않은 발화는 장치를 알 수 없어 「cache」 묶음이 된다 (측정 전에 TTS 캐시를 지울 것).
- 미호출·미계측·실패는 0 으로 바꾸지 않는다. 중앙값·최댓값은 측정값이 있는 칸만으로 내고 유효 표본 수를 같이 적는다.
- 차이·변화율은 로컬 모델(TTS) 구간만 낸다. STT(CLOVA)·라우팅(Jev)·LLM(OpenAI)은 외부 API 라서 장치 비교 대상이 아니다.
"""
import argparse
import json
import re
import statistics
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KST = timezone(timedelta(hours=9))
DOCKER_RE = re.compile(r"\[perf\] (\{.*\})\s*$")

STATUS_LABEL = {"skipped": "미호출", "not_measured": "미계측", "failed": "실패", "cancelled": "취소",
                "timeout": "시간초과"}

# (열 이름, stage, part) — part 는 같은 발화 안에서 여러 번 남는 stage 를 고를 때 쓴다
COLUMNS = [
    ("STT(s)", "browser_stt", None),
    ("라우팅(s)", "routing", None),
    ("LLM·값 추출(s)", "extraction", None),
    ("API·DB(s)", "backend_api", None),
    ("화면(s)", "screen", None),
    ("TTS(s)", "tts", None),
    ("전체(s)", "total", None),
]
DETAILS = [
    ("STT 백엔드→STT서버", "stt_backend_roundtrip", "stt"),
    ("STT 변환(ffmpeg)", "stt_convert", "stt"),
    ("STT CLOVA 인식", "stt_recognize", "stt"),
    ("chat 왕복(브라우저)", "browser_chat", None),
    ("chat 서버 전체", "chat_result", "chat"),
    ("라우팅 상위(supervisor)", "routing:top_ms", "chat"),
    ("라우팅 하위", "routing:sub_ms", "chat"),
    ("추출 LLM", "extraction_llm", "chat"),
    ("그 밖 LLM", "llm_other", "chat"),
    ("화면 DOM 반영", "screen:dom_ms", None),
    ("TTS API 왕복(브라우저)", "tts:api_ms", None),
    ("TTS 오디오 준비", "tts:prepare_ms", None),
    ("TTS 재생 시작", "tts:play_start_ms", None),
    ("TTS 백엔드→TTS서버", "tts_synth_roundtrip", "tts:0"),
    ("TTS 순수 합성(모델)", "tts_synth_model", "tts:0"),
    ("전체→재생 시작", "total:to_play_ms", None),
]
# 장치(CPU/GPU) 비교: 로컬 TTS 모델이 도는 구간만 차이·변화율을 낸다
COMPARABLE = {"TTS(s)", "TTS 백엔드→TTS서버", "TTS 순수 합성(모델)", "TTS API 왕복(브라우저)"}
# 전체는 외부 API 변동이 섞여 있어 참고로만 차이를 낸다
REFERENCE = {"전체(s)", "전체→재생 시작"}
EXTERNAL = {"STT(s)", "라우팅(s)", "LLM·값 추출(s)", "STT 백엔드→STT서버", "STT CLOVA 인식", "chat 왕복(브라우저)",
            "chat 서버 전체", "라우팅 상위(supervisor)", "라우팅 하위", "추출 LLM", "그 밖 LLM", "API·DB(s)"}


def read_records(paths: list[Path]) -> list[dict]:
    out = []
    for path in paths:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            if path.suffix == ".jsonl":
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
            else:
                m = DOCKER_RE.search(line)
                if not m:
                    continue
                rec = json.loads(m.group(1))
            if rec.get("event") == "perf" and rec.get("trace_id"):
                out.append(rec)
    return out


class Trace:
    def __init__(self, trace_id: str, records: list[dict]):
        self.id = trace_id
        self.records = sorted(records, key=lambda r: r.get("ts", ""))
        self.ts = self.records[0].get("ts", "")

    def get(self, stage: str, part: str | None = None) -> dict | None:
        for r in self.records:
            if r["stage"] == stage and (part is None or r.get("part") == part):
                return r
        return None

    def all(self, stage: str) -> list[dict]:
        return [r for r in self.records if r["stage"] == stage]

    @property
    def browser(self) -> dict | None:
        return self.get("browser_result")

    @property
    def device(self) -> str:
        r = self.get("tts_synth_model", "tts:0")
        if r and r["status"] == "ok":
            return r.get("device") or "unknown"
        if r and r["status"] == "skipped":
            return "cache"
        return "unknown"

    @property
    def env(self) -> str:
        return next((r.get("env") for r in self.records if r.get("execution_location") != "browser"), "unknown")

    def value(self, stage_key: str, part: str | None):
        """(초 또는 None, 상태 라벨)"""
        stage, _, sub = stage_key.partition(":")
        r = self.get(stage, part)
        if r is None:
            return None, "기록없음"
        if sub:
            v = r.get(sub)
            return (v / 1000, "ok") if isinstance(v, (int, float)) else (None, "미계측")
        if r["status"] == "ok" and isinstance(r.get("elapsed_ms"), (int, float)):
            return r["elapsed_ms"] / 1000, "ok"
        return None, STATUS_LABEL.get(r["status"], r["status"])


def result_of(t: Trace, expect_action: str | None, expect_screen: str | None) -> str:
    b = t.browser
    if b is None:
        return "실패(브라우저 기록 없음)"
    problems = []
    for key, st in (b.get("statuses") or {}).items():
        if st not in ("ok",) and not (key == "tts" and st == "skipped" and b.get("audio_on") is False):
            problems.append(f"{key} {STATUS_LABEL.get(st, st)}({(b.get('reasons') or {}).get(key, '')})")
    chat = t.get("chat_result")
    if chat is None:
        problems.append("chat 서버 기록 없음")
    else:
        if chat["status"] != "ok":
            problems.append(f"chat {chat.get('error') or '실패'}")
        if expect_action and chat.get("action") != expect_action:
            problems.append(f"분기 {chat.get('action')}≠{expect_action}")
    if expect_screen and b.get("screen_final") != expect_screen:
        problems.append(f"화면 {b.get('screen_final')}≠{expect_screen}")
    if b.get("statuses", {}).get("tts") != "ok" and b.get("audio_on") is not False:
        problems.append("음성 재생 시작 안 됨")
    for key in ("screen_paint", "tts_play_start"):
        if key not in (b.get("marks") or {}) and not problems:
            problems.append(f"{key} 시각 없음")
    return "성공" if not problems else "실패: " + "; ".join(dict.fromkeys(problems))


def fmt(v, label):
    return f"{v:.2f}" if v is not None else label


def stats_row(name, values):
    vals = [v for v in values if v is not None]
    if not vals:
        return f"| {name} | 측정값 없음 | | |"
    return f"| {name} | {len(vals)}/{len(values)} | {statistics.median(vals):.2f} | {max(vals):.2f} |"


def group_report(title: str, traces: list[Trace], args) -> list[str]:
    lines = [f"## {title} ({len(traces)}회)", ""]
    envs = sorted({t.env for t in traces})
    lines.append(f"- 장비·배포(PERF_ENV): {', '.join(envs)} / TTS 장치: {', '.join(sorted({t.device for t in traces}))}")
    first = [t for t in traces if (t.get("tts_synth_model", "tts:0") or {}).get("request_index") == 1]
    if first:
        lines.append(f"- 주의: TTS 서버 시작 뒤 첫 요청(예열 직후)이 포함됨: {', '.join(t.id[:8] for t in first)}")
    lines += ["", "| 회차 | " + " | ".join(c[0] for c in COLUMNS) + " | 결과 |",
              "|" + "---|" * (len(COLUMNS) + 2)]
    col_values = {c[0]: [] for c in COLUMNS}
    for i, t in enumerate(traces, 1):
        cells = []
        for name, stage, part in COLUMNS:
            v, label = t.value(stage, part)
            col_values[name].append(v)
            cells.append(fmt(v, label))
        lines.append(f"| {i} ({t.id[:8]}) | " + " | ".join(cells) + f" | {result_of(t, args.expect_action, args.expect_screen)} |")
    lines += ["", "| 열 | 유효 표본 | 중앙값(s) | 최댓값(s) |", "|---|---|---|---|"]
    lines += [stats_row(name, vals) for name, vals in col_values.items()]

    lines += ["", "### 세부 구간 (초)", "", "| 회차 | " + " | ".join(d[0] for d in DETAILS) + " |",
              "|" + "---|" * (len(DETAILS) + 1)]
    det_values = {d[0]: [] for d in DETAILS}
    for i, t in enumerate(traces, 1):
        cells = []
        for name, stage, part in DETAILS:
            v, label = t.value(stage, part)
            det_values[name].append(v)
            cells.append(fmt(v, label))
        lines.append(f"| {i} | " + " | ".join(cells) + " |")
    lines += ["", "| 세부 구간 | 유효 표본 | 중앙값(s) | 최댓값(s) |", "|---|---|---|---|"]
    lines += [stats_row(name, vals) for name, vals in det_values.items()]

    lines += ["", "### 증빙 (시간 칸에 넣지 않는 값)", "",
              "| 회차 | trace_id | 녹음(s) | STT conf | 상위 분류 | 하위 분류 | 추출값 | 빠진 항목 | LLM(추출) | action | 화면 | 응답 글자수 | TTS 캐시 | TTS 장치 |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for i, t in enumerate(traces, 1):
        stt = t.get("stt_backend_roundtrip") or {}
        chat = t.get("chat_result") or {}
        routes = chat.get("route_confidence") or []
        top = next((f"{r['choice']}({r['confidence']})" for r in routes if r["at"].startswith("supervisor")), "-")
        sub = ", ".join(f"{r['choice']}({r['confidence']})" for r in routes if not r["at"].startswith("supervisor")) or "-"
        llm = t.get("extraction_llm") or {}
        llm_txt = (f"{llm.get('calls')}회 {llm.get('model')}" if llm.get("status") == "ok"
                   else STATUS_LABEL.get(llm.get("status"), "-") + (f"({llm.get('reason')})" if llm.get("reason") else ""))
        cache = t.get("tts_cache", "tts:0") or {}
        tts_model = t.get("tts_synth_model", "tts:0") or {}
        b = t.browser or {}
        lines.append(
            f"| {i} | {t.id} | {stt.get('audio_sec') if stt.get('audio_sec') is not None else '-'} | "
            f"{round(stt['confidence'], 3) if isinstance(stt.get('confidence'), (int, float)) else '-'} | {top} | {sub} | "
            f"{json.dumps(chat.get('extracted'), ensure_ascii=False) if chat.get('extracted') else '-'} | "
            f"{','.join(chat.get('missing_fields') or []) or '-'} | {llm_txt} | {chat.get('action') or '-'} | "
            f"{b.get('screen_final') or '-'} | {chat.get('response_len', '-')} | "
            f"{'적중' if cache.get('cache_hit') else ('미적중' if cache else '-')} | "
            f"{tts_model.get('device') or '-'}{' / ' + tts_model['gpu_name'] if tts_model.get('gpu_name') and tts_model.get('device', '').startswith('cuda') else ''} |")
    api = [t.get("backend_api") for t in traces]
    reasons = sorted({a.get("reason") for a in api if a and a["status"] == "skipped" and a.get("reason")})
    if reasons:
        lines += ["", "- API·DB 미호출 근거: " + " / ".join(reasons)]
    return lines


def compare(groups: dict[str, list[Trace]]) -> list[str]:
    if not ("cpu" in groups and any(k.startswith("cuda") for k in groups)):
        return []
    gpu_key = next(k for k in groups if k.startswith("cuda"))
    cpu, gpu = groups["cpu"], groups[gpu_key]
    lines = ["## CPU ↔ GPU 비교 (중앙값)", ""]
    env_cpu, env_gpu = {t.env for t in cpu}, {t.env for t in gpu}
    if env_cpu != env_gpu:
        lines.append(f"- ⚠️ 장비·배포가 다르다 (CPU: {', '.join(env_cpu)} / GPU: {', '.join(env_gpu)}). "
                     "차이를 GPU 사용만의 효과로 단정하지 않는다.")
    lines += ["", "| 구간 | CPU 중앙값(s) | GPU 중앙값(s) | 차이(s) | 변화율 | 비교 대상 |", "|---|---|---|---|---|---|"]
    for name, stage, part in COLUMNS + DETAILS:
        c = [v for v in (t.value(stage, part)[0] for t in cpu) if v is not None]
        g = [v for v in (t.value(stage, part)[0] for t in gpu) if v is not None]
        cm = statistics.median(c) if c else None
        gm = statistics.median(g) if g else None
        if (name in COMPARABLE or name in REFERENCE) and cm is not None and gm is not None:
            diff = gm - cm
            rate = f"{diff / cm * 100:+.1f}%" if cm else "-"
            kind = "예 (로컬 TTS)" if name in COMPARABLE else "참고 — 외부 API 변동 포함, GPU 효과로 단정 금지"
            lines.append(f"| {name} | {cm:.2f} (n={len(c)}) | {gm:.2f} (n={len(g)}) | {diff:+.2f} | {rate} | {kind} |")
        else:
            why = ("측정값 부족" if name in COMPARABLE or name in REFERENCE
                   else "외부 API·네트워크 — 장치 효과 아님" if name in EXTERNAL
                   else "브라우저·CPU 처리 — TTS 장치 전환과 무관")
            lines.append(f"| {name} | {f'{cm:.2f}' if cm is not None else '-'} | {f'{gm:.2f}' if gm is not None else '-'} | - | - | {why} |")
    return lines


def main():
    for stream in (sys.stdout, sys.stderr):  # Windows 콘솔(cp949)에서도 표가 깨지지 않게
        stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--date", default=datetime.now(KST).strftime("%Y%m%d"), help="logs/ai/perf_YYYYMMDD.jsonl (all 이면 전부)")
    ap.add_argument("--log-dir", default=str(ROOT / "logs" / "ai"))
    ap.add_argument("--docker-log", help="docker compose logs api 출력 파일 (지정하면 jsonl 대신 읽는다)")
    ap.add_argument("--traces", help="쉼표로 구분한 trace_id (앞부분만 써도 된다)")
    ap.add_argument("--last", type=int, default=5, help="--traces 가 없을 때 장치별 최근 N회")
    ap.add_argument("--expect-action", default="PUMASI_REQUEST_COLLECTING", help="성공으로 볼 분기 (빈 값이면 안 봄)")
    ap.add_argument("--expect-screen", default="", help="성공으로 볼 최종 화면 코드 (예: E-03a, 빈 값이면 안 봄)")
    ap.add_argument("--out", help="마크다운으로도 저장")
    args = ap.parse_args()

    if args.docker_log:
        paths = [Path(args.docker_log)]
    else:
        pattern = "perf_*.jsonl" if args.date == "all" else f"perf_{args.date}.jsonl"
        paths = sorted(Path(args.log_dir).glob(pattern))
    if not paths:
        raise SystemExit(f"perf 기록이 없습니다: {args.docker_log or Path(args.log_dir) / pattern}")

    by_id: dict[str, list[dict]] = {}
    for rec in read_records(paths):
        by_id.setdefault(rec["trace_id"], []).append(rec)
    traces = [Trace(k, v) for k, v in by_id.items()]
    traces = sorted((t for t in traces if t.browser), key=lambda t: t.ts)
    if not traces:
        raise SystemExit("브라우저 기록(browser_result)이 있는 음성 발화가 없습니다. 키오스크 화면에서 음성으로 말한 뒤 다시 실행하세요.")

    if args.traces:
        wanted = [w.strip() for w in args.traces.split(",") if w.strip()]
        picked = []
        for w in wanted:
            hits = [t for t in traces if t.id.startswith(w)]
            if len(hits) != 1:
                raise SystemExit(f"trace_id '{w}' 에 맞는 발화가 {len(hits)}개입니다.")
            picked.append(hits[0])
        traces = picked

    groups: dict[str, list[Trace]] = {}
    for t in traces:
        groups.setdefault(t.device, []).append(t)
    if not args.traces:
        groups = {k: v[-args.last:] for k, v in groups.items()}

    lines = [f"# AI-029 처리시간 ({', '.join(p.name for p in paths)})", "",
             "- 단위: 초. 「미호출」 이번 실행에 그 처리가 없음 · 「미계측」 잴 수 없었음 · 「실패/취소/시간초과」 — 0 으로 채우지 않는다.",
             "- 전체 = 녹음 종료(브라우저) → 화면 반영 뒤 다음 프레임과 TTS 첫 문장 canplay 중 늦은 시각. 단계 합이 아니다.", ""]
    names = {"cpu": "CPU", "cache": "TTS 캐시 적중 (장치 모름 — 비교에서 뺄 것)", "unknown": "TTS 장치 모름"}
    for key in sorted(groups, key=lambda k: ({"cpu": 0}.get(k, 1 if k.startswith("cuda") else 2), k)):
        title = names.get(key, "GPU" if key.startswith("cuda") else key)
        lines += group_report(title, groups[key], argparse.Namespace(
            expect_action=args.expect_action or None, expect_screen=args.expect_screen or None)) + [""]
    lines += compare(groups)
    text = "\n".join(lines)
    print(text)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
