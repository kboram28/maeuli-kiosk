# [AI 추가] 261006
# 시나리오(scenarios.json)의 문장들을 /api/ai/chat 에 차례로 보내고, 턴마다 응답 시간을 잰다.
# Swagger 에서 하나씩 입력하는 대신 같은 대화를 여러 번 반복해서 평균·최대 시간을 본다.
#
# - 서버(로컬 docker 또는 시연 서버)가 떠 있어야 한다. 이 스크립트는 HTTP 로만 호출하므로 requests 만 있으면 된다.
# - 반복할 때마다 새 세션을 만들고(SES-01), "member": true 인 시나리오는 본인 확인(ACC-03)을 한 뒤 대화한다.
#   끝나면 세션을 종료(SES-05)해서 대화 기록을 지운다.
# - 여기서 재는 시간은 키오스크 입장의 전체 시간(네트워크 + 세션 확인 + 그래프 + TTS)이다.
#   그래프 안의 노드별 시간은 LangSmith 에서 thread_id(예: notice_browse-r1)로 찾아 본다.
# - 주의: 회원 시나리오에서 지원·주문을 끝까지 확정하면 실제 DB 에 기록이 생긴다.
#
# 실행 예 (프로젝트 루트에서):
#   python app/ai/test_ai_scenarios.py
#   python app/ai/test_ai_scenarios.py --base-url http://211.233.192.254 --repeat 5
#   python app/ai/test_ai_scenarios.py --only notice_browse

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


def send_chat(base_url: str, kiosk_key: str, session: dict, thread_id: str, text: str, tts: bool) -> tuple[float, int, dict]:
    start = time.perf_counter()
    res = requests.post(
        f"{base_url}/api/ai/chat",
        json={
            "message": text,
            "thread_id": thread_id,
            "session_id": session["session_id"],
            "session_token": session["session_token"],
            "tts": tts,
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

        for turn_no, text in enumerate(scenario["turns"], start=1):
            elapsed, status, body = send_chat(args.base_url, args.kiosk_key, session, thread_id, text, tts)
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
            }
            rows.append(row)
            print(f"  [{name} r{run_no} t{turn_no}] {elapsed:6.2f}s  {status}  agent={row['agent']} action={row['action']}")
            print(f"      사용자 > {text}")
            print(f"      AI     > {row['response'][:120]}")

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


def main():
    parser = argparse.ArgumentParser(description="AI 대화 시나리오 응답 시간 측정")
    parser.add_argument("--base-url", default="http://localhost:8000", help="서버 주소 (시연 서버: http://211.233.192.254)")
    parser.add_argument("--scenarios", default=str(HERE / "scenarios_notice.json"), help="시나리오 JSON 경로")
    parser.add_argument("--repeat", type=int, help="반복 횟수 (JSON 의 repeat 대신 사용)")
    parser.add_argument("--only", help="이 이름의 시나리오만 실행")
    parser.add_argument("--kiosk-key", default="dev-kiosk-key", help="X-Kiosk-Key 단말 키")
    args = parser.parse_args()
    args.base_url = args.base_url.rstrip("/")

    with open(args.scenarios, encoding="utf-8") as f:
        config = json.load(f)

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
    out_path = out_dir / f"result_{datetime.now():%Y%m%d_%H%M%S}.csv"
    with open(out_path, "w", newline="", encoding="utf-8-sig") as f:  # utf-8-sig: 엑셀에서 한글이 깨지지 않게
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    print_summary(rows)
    print(f"\n결과 CSV: {out_path}")


if __name__ == "__main__":
    main()
