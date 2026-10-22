# [AI 추가] 261006
# 시나리오(scenarios.json)의 문장들을 /api/ai/chat 에 차례로 보내고, 턴마다 응답 시간을 잰다.
# Swagger 에서 하나씩 입력하는 대신 같은 대화를 여러 번 반복해서 평균·최대 시간을 본다.
#
# - 서버(로컬 docker 또는 시연 서버)가 떠 있어야 한다. 이 스크립트는 HTTP 로만 호출하므로 requests 만 있으면 된다.
# - 반복할 때마다 새 세션을 만들고(SES-01), "member": true 인 시나리오는 본인 확인(ACC-03)을 한 뒤 대화한다.
#   끝나면 세션을 종료(SES-05)해서 대화 기록을 지운다.
# - 여기서 재는 시간은 키오스크 입장의 전체 시간(네트워크 + 세션 확인 + 그래프 + TTS)이다.
#   그래프 안의 노드별 시간은 LangSmith 에서 thread_id(예: notice_browse-r1)로 찾아 본다.
# - [AI 추가] 261012 LangSmith 없이도 보도록, 턴마다 서버의 실행 기록(debug_trace)을 함께 받는다.
#   결과 CSV 에 요약 열(model_calls, gpt_calls, jev_calls, 토큰, node_path, 서버 시간)과
#   상세 열(route_path 분기 결과, jev_detail 확률·입력, gpt_detail 보낸 메시지·답, state_changes 노드가 바꾼 state)을 함께 남긴다.
#   서버 설정 ai_debug_trace=false 이거나 예전 서버면 이 열들은 비어 있다. 끄려면 --no-trace.
# - [AI 추가] 261020 상세 열은 결과 CSV 가 너무 커져서 result_..._detail.csv 로 따로 남긴다 (scenario·run·turn 으로 맞춰 본다).
#   결과 CSV 에는 응답과 요약 열(model_calls, gpt_calls, gpt_ms, node_path, errors)만 남긴다.
#   gpt_detail 은 시간·출력만 남기고, GPT 에 보낸 입력까지 보려면 --gpt-input.
# - 주의: 회원 시나리오에서 지원·주문을 끝까지 확정하면 실제 DB 에 기록이 생긴다.
#
# 실행 예 (프로젝트 루트에서):
#   python app/ai/test_ai_scenarios.py
#   python app/ai/test_ai_scenarios.py --base-url https://maeuli.kr --repeat 5  # [백엔드 수정] 261019 도메인 연결
#   python app/ai/test_ai_scenarios.py --only notice_browse
#   python app/ai/test_ai_scenarios.py --scenarios app/ai/scenarios_exceptions_market.json   (시나리오마다 장바구니·주문 초기화)

import argparse
import csv
import json
import statistics
import time
from datetime import datetime
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent


def start_session(base_url: str, kiosk_key: str) -> dict:
    res = requests.post(
        f"{base_url}/api/sessions",
        json={"trigger": "touch"},
        headers={"X-Kiosk-Key": kiosk_key},
        timeout=30,
    )
    res.raise_for_status()
    return res.json()


def verify_identity(base_url: str, kiosk_key: str, session: dict, login: dict) -> None:
    res = requests.post(
        f"{base_url}/api/sessions/{session['session_id']}/identity/verification",
        json=login,
        headers=session_headers(kiosk_key, session),
        timeout=30,
    )
    if not res.ok:
        raise RuntimeError(f"본인 확인 실패 ({res.status_code}): {res.text}")


def end_session(base_url: str, kiosk_key: str, session: dict) -> None:
    # "leave" 는 저장 안 된 초안이 있어도 재확인 없이 끝낸다
    try:
        requests.post(
            f"{base_url}/api/sessions/{session['session_id']}/end",
            json={"end_reason": "leave"},
            headers=session_headers(kiosk_key, session),
            timeout=30,
        )
    except requests.RequestException:
        pass  # 종료에 실패해도 세션은 만료 시간이 지나면 정리된다


def session_headers(kiosk_key: str, session: dict) -> dict:
    return {
        "X-Kiosk-Key": kiosk_key,
        "Authorization": f"Bearer {session['session_token']}",
    }


# [AI 추가] 261011 시나리오 사이 상태 격리
# thread_id 는 시나리오마다 새로 만들지만 장바구니·주문은 백엔드 DB 에 "회원" 기준으로 남는다.
# 그래서 앞 시나리오에서 담은 계란·우유가 다음 시나리오의 "세제 하나 살래" 확인 화면에 같이 나왔다.
# 시나리오 JSON 의 "reset_before_each" 에 적은 것만, 원래 있던 API 로 비운다 (테스트 전용 API 를 만들지 않는다).
#   "cart"   : 장바구니 보기(API-MKT-17) -> 장바구니 전체 비우기(API-MKT-20). 확정 전 장바구니라 되돌릴 필요가 없다.
#   "orders" : 내 요청 보기(API-MKT-05) -> 요청 접수(REQUESTED) 품목을 하나씩 취소(API-MKT-06 cancel).
#              취소는 되돌릴 수 없으므로 테스트 회원으로만, 시연 서버가 아닌 곳에서 쓴다.
# 주문 이력이 필요한 시나리오는 자기 시나리오 안에서 주문 발화로 만든다.
def reset_member_state(base_url: str, kiosk_key: str, session: dict, targets: list[str]) -> dict:
    headers = session_headers(kiosk_key, session)
    done = {"cart_items": 0, "cancelled_orders": 0}

    if "cart" in targets:
        for _ in range(5):  # 방문일마다 장바구니가 따로 있을 수 있다
            res = requests.get(f"{base_url}/api/market/cart", headers=headers, timeout=30)
            res.raise_for_status()
            body = res.json()
            items = body.get("items") or []
            if not items:
                break
            visit_id = (body.get("cart") or {}).get("visit_id")
            requests.delete(f"{base_url}/api/market/cart", params={"visit_id": visit_id} if visit_id else None,
                            headers=headers, timeout=30).raise_for_status()
            done["cart_items"] += len(items)

    if "orders" in targets:
        res = requests.get(f"{base_url}/api/me/market-requests", params={"limit": 20}, headers=headers, timeout=30)
        res.raise_for_status()
        for visit in res.json().get("visits") or []:
            for item in visit.get("items") or []:
                if (item.get("status") or {}).get("code") != "REQUESTED":
                    continue  # 마감이 지난(SENT) 품목은 취소할 수 없다 -> 결과에 남을 수 있음
                patched = requests.patch(
                    f"{base_url}/api/market/request-items/{item['item_id']}",
                    json={"expected_version": item["item_version"], "action": "cancel", "confirmed": True},
                    headers=headers, timeout=30,
                )
                if patched.ok:
                    done["cancelled_orders"] += 1

    return done


def send_chat(base_url: str, kiosk_key: str, session: dict, thread_id: str, text: str, tts: bool,
              trace: bool = True) -> tuple[float, int, dict]:
    start = time.perf_counter()
    res = requests.post(
        f"{base_url}/api/ai/chat",
        json={
            "message": text,
            "thread_id": thread_id,
            "session_id": session["session_id"],
            "session_token": session["session_token"],
            "tts": tts,
            "debug_trace": trace,  # [AI 추가] 261012
        },
        headers=session_headers(kiosk_key, session),
        timeout=120,
    )
    elapsed = time.perf_counter() - start

    try:
        body = res.json()
    except ValueError:
        body = {"response": res.text}
    return elapsed, res.status_code, body


# [AI 추가] 261012 서버 실행 기록(debug_trace)을 CSV 열로 펼친다 (LangSmith 에서 보던 내용)
# 한 칸에 여러 개가 들어가는 열은 줄바꿈으로 나눈다 (엑셀에서 셀 안 줄바꿈으로 보인다)
TRACE_COLUMNS = ["server_graph_ms", "model_calls", "jev_calls", "gpt_calls", "gpt_ms", "input_tokens", "output_tokens",
                 "node_path", "route_path", "jev_detail", "gpt_detail", "state_changes", "errors"]
CELL_LIMIT = 30000  # 엑셀 한 칸 최대 32767자

# [AI 추가] 261020 결과 CSV / 상세 CSV 에 들어갈 열
BASE_COLUMNS = ["scenario", "run", "turn", "member", "tts", "message", "elapsed_s", "status",
                "agent", "action", "screen", "response", "thread_id"]
RESULT_COLUMNS = BASE_COLUMNS + ["model_calls", "gpt_calls", "gpt_ms", "node_path", "errors"]
DETAIL_COLUMNS = ["scenario", "run", "turn", "message", "server_graph_ms", "jev_calls", "gpt_calls", "gpt_ms",
                  "input_tokens", "output_tokens", "route_path", "jev_detail", "gpt_detail", "state_changes"]


def compact_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def cell(lines: list[str]) -> str:
    text = "\n".join(lines)
    return text if len(text) <= CELL_LIMIT else text[:CELL_LIMIT] + "…(잘림)"


def trace_columns(trace: dict | None, gpt_input: bool = False) -> dict:
    if not trace:
        return {column: "" for column in TRACE_COLUMNS}

    runs = trace.get("runs") or []
    jev_lines, gpt_lines, route_lines, state_lines = [], [], [], []
    for run in runs:
        if run["kind"] == "route":  # 분기 함수가 고른 길
            route_lines.append(f"{run['name']}={run.get('output')}")
        elif run["kind"] == "node":  # 노드가 바꾼 state
            state_lines.append(f"[{run['name']}] {compact_json(run.get('output'))}")
        elif run["kind"] == "jev":  # 고른 값, confidence, 선택지별 확률, 받은 입력
            for tag, answer in (run.get("output") or {}).items():
                jev_lines.append(
                    f"[{run['node']}.{tag}] {answer.get('choice')} (conf {answer.get('confidence')}, {run.get('ms')}ms) "
                    f"확률 {compact_json(answer.get('probabilities'))} 입력 {compact_json(run.get('input'))}"
                )
        elif run["kind"] == "gpt":  # 모델, 시간, 토큰, 받은 답 (+ --gpt-input 이면 보낸 메시지. system 은 코드에 있는 고정 문장이라 뺀다)
            line = f"[{run['node']}] {run['name']} / {run.get('model')} / {run.get('ms')}ms / 토큰 {run.get('input_tokens')}/{run.get('output_tokens')}"
            if gpt_input:  # [AI 추가] 261020 입력은 상품 목록·장바구니가 매번 반복돼 길어서 기본으로는 뺀다
                sent = [m.get("content") for m in run.get("input") or [] if isinstance(m, dict) and m.get("role") != "system"]
                line += f"\n  입력: {compact_json(sent)}"
            line += f"\n  출력: {compact_json(run.get('output'))}"
            if run.get("error"):
                line += f"\n  오류: {run['error']}"
            gpt_lines.append(line)

    return {
        "server_graph_ms": (trace.get("server_ms") or {}).get("graph", trace.get("graph_ms")),
        "model_calls": trace.get("model_calls"),
        "jev_calls": trace.get("jev_calls"),
        "gpt_calls": trace.get("gpt_calls"),
        "gpt_ms": trace.get("gpt_ms"),
        "input_tokens": trace.get("input_tokens"),
        "output_tokens": trace.get("output_tokens"),
        "node_path": trace.get("node_path"),
        "route_path": cell(route_lines),
        "jev_detail": cell(jev_lines),
        "gpt_detail": cell(gpt_lines),
        "state_changes": cell(state_lines),
        "errors": cell(trace.get("errors") or []),
    }


def run_scenario(args, scenario: dict, run_no: int, login: dict | None) -> list[dict]:
    name = scenario["name"]
    member = scenario.get("member", False)
    tts = scenario.get("tts", False)
    thread_id = f"{name}-r{run_no}"  # LangSmith 에서 이 이름으로 찾을 수 있다

    session = start_session(args.base_url, args.kiosk_key)
    rows = []
    try:
        if member:
            if not login:
                raise RuntimeError("member 시나리오인데 scenarios.json 에 login 정보가 없어요.")
            verify_identity(args.base_url, args.kiosk_key, session, login)
            # [AI 추가] 261011 앞 시나리오의 장바구니·주문이 이 시나리오 결과에 섞이지 않게 한다
            targets = [] if args.no_reset else scenario.get("reset_before_each", args.reset_before_each)
            if targets:
                print(f"  [{name} r{run_no}] 상태 초기화 {targets}: {reset_member_state(args.base_url, args.kiosk_key, session, targets)}")

        for turn_no, text in enumerate(scenario["turns"], start=1):
            elapsed, status, body = send_chat(args.base_url, args.kiosk_key, session, thread_id, text, tts,
                                              trace=not args.no_trace)
            trace = body.get("debug_trace")
            row = {
                "scenario": name,
                "run": run_no,
                "turn": turn_no,
                "member": member,
                "tts": tts,
                "message": text,
                "elapsed_s": round(elapsed, 3),
                "status": status,
                "agent": body.get("selected_agent"),
                "action": body.get("action"),
                "screen": body.get("screen"),
                "response": (body.get("response") or "").replace("\n", " "),
                "thread_id": thread_id,
                **trace_columns(trace, gpt_input=args.gpt_input),  # [AI 추가] 261012
            }
            rows.append(row)
            print(f"  [{name} r{run_no} t{turn_no}] {elapsed:6.2f}s  {status}  agent={row['agent']} action={row['action']}")
            print(f"      사용자 > {text}")
            print(f"      AI     > {row['response'][:120]}")
            if trace:
                print(f"      모델   > {row['model_calls']}  (GPT {row['gpt_calls']}회 {row['gpt_ms']}ms, 토큰 {row['input_tokens']}/{row['output_tokens']})")
                if row["errors"]:
                    print(f"      오류   > {row['errors']}")

            if body.get("should_end"):
                break
    finally:
        end_session(args.base_url, args.kiosk_key, session)

    return rows


def print_summary(rows: list[dict]) -> None:
    print()
    print("=" * 72)
    print("턴별 응답 시간 (초)")
    print(f"{'scenario':<22}{'turn':>5}{'n':>4}{'avg':>8}{'min':>8}{'max':>8}  message")
    print("-" * 72)

    keys = []
    for r in rows:
        key = (r["scenario"], r["turn"])
        if key not in keys:
            keys.append(key)

    for scenario, turn in keys:
        times = [r["elapsed_s"] for r in rows if r["scenario"] == scenario and r["turn"] == turn and r["status"] == 200]
        message = next(r["message"] for r in rows if r["scenario"] == scenario and r["turn"] == turn)
        if not times:
            print(f"{scenario:<22}{turn:>5}{0:>4}{'-':>8}{'-':>8}{'-':>8}  {message}  (모두 실패)")
            continue
        print(f"{scenario:<22}{turn:>5}{len(times):>4}{statistics.mean(times):>8.2f}{min(times):>8.2f}{max(times):>8.2f}  {message}")

    failed = [r for r in rows if r["status"] != 200]
    if failed:
        print(f"\n실패한 요청 {len(failed)}개 (status != 200) — CSV 의 response 열을 확인하세요.")

    # [AI 추가] 261012 모델 호출 합계 (실행 기록을 받은 턴만)
    traced = [r for r in rows if r.get("gpt_calls") != ""]
    if traced:
        gpt_turns = sum(1 for r in traced if r["gpt_calls"])
        print(
            f"\n모델 호출 ({len(traced)}턴): GPT {sum(r['gpt_calls'] for r in traced)}회 "
            f"(GPT 를 부른 턴 {gpt_turns}개), Jev {sum(r['jev_calls'] for r in traced)}회, "
            f"토큰 입력 {sum(r['input_tokens'] for r in traced)} / 출력 {sum(r['output_tokens'] for r in traced)}"
        )
        errors = [r for r in traced if r["errors"]]
        if errors:
            print(f"실행 중 오류가 기록된 턴 {len(errors)}개 — CSV 의 errors 열을 확인하세요.")


def main():
    parser = argparse.ArgumentParser(description="AI 대화 시나리오 응답 시간 측정")
    parser.add_argument("--base-url", default="http://localhost:8000", help="서버 주소 (시연 서버: https://maeuli.kr)")  # [백엔드 수정] 261019 도메인 연결
    parser.add_argument("--scenarios", default=str(HERE / "scenarios_notice.json"), help="시나리오 JSON 경로")
    parser.add_argument("--repeat", type=int, help="반복 횟수 (JSON 의 repeat 대신 사용)")
    parser.add_argument("--only", help="이 이름의 시나리오만 실행")
    parser.add_argument("--kiosk-key", default="dev-kiosk-key", help="X-Kiosk-Key 단말 키")
    parser.add_argument("--no-reset", action="store_true", help="JSON 의 reset_before_each 를 무시한다")  # [AI 추가] 261011
    parser.add_argument("--no-trace", action="store_true", help="서버 실행 기록(debug_trace)을 받지 않는다")  # [AI 추가] 261012
    parser.add_argument("--gpt-input", action="store_true", help="상세 CSV 의 gpt_detail 에 GPT 에 보낸 입력도 남긴다")  # [AI 추가] 261020
    args = parser.parse_args()
    args.base_url = args.base_url.rstrip("/")

    with open(args.scenarios, encoding="utf-8") as f:
        config = json.load(f)
    args.reset_before_each = config.get("reset_before_each", [])  # [AI 추가] 261011 ["cart", "orders"]

    repeat = args.repeat or config.get("repeat", 1)
    login = config.get("login")
    scenarios = [s for s in config["scenarios"] if not args.only or s["name"] == args.only]
    if not scenarios:
        raise SystemExit(f"실행할 시나리오가 없어요. (--only {args.only})")

    print(f"서버: {args.base_url} / 시나리오 {len(scenarios)}개 × {repeat}회")

    rows = []
    for run_no in range(1, repeat + 1):
        for scenario in scenarios:
            try:
                rows.extend(run_scenario(args, scenario, run_no, login))
            except (requests.RequestException, RuntimeError) as e:
                print(f"  [{scenario['name']} r{run_no}] 중단: {e}")

    if not rows:
        raise SystemExit("기록된 결과가 없어요.")

    out_dir = HERE / "scenario_results"
    out_dir.mkdir(exist_ok=True)
    stamp = f"{datetime.now():%Y%m%d_%H%M%S}"
    out_path = out_dir / f"result_{stamp}.csv"
    detail_path = out_dir / f"result_{stamp}_detail.csv"  # [AI 추가] 261020 상세 열은 따로
    for path, columns in ((out_path, RESULT_COLUMNS), (detail_path, DETAIL_COLUMNS)):
        if path == detail_path and args.no_trace:
            continue
        with open(path, "w", newline="", encoding="utf-8-sig") as f:  # utf-8-sig: 엑셀에서 한글이 깨지지 않게
            writer = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows)

    print_summary(rows)
    print(f"\n결과 CSV: {out_path}")
    if not args.no_trace:
        print(f"상세 CSV: {detail_path}")


if __name__ == "__main__":
    main()
