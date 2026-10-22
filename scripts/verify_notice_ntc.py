"""API-NTC-01~04 개발 서버(네이버클라우드) 실제 연동 검증.

PM 제출용 증빙: 실제 요청·응답을 그대로 남기고, v15.2 명세와 다른 점을 비교한다.
실행: python scripts/verify_notice_ntc.py
출력: scripts/reports/ntc_verification_<날짜시각>.json (원본 로그), .md(사람이 읽는 대조표)
"""
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import httpx

BASE = "https://maeuli.kr/api"
K = {"X-Kiosk-Key": "dev-kiosk-key"}
OUT_DIR = Path(__file__).parent / "reports"
OUT_DIR.mkdir(exist_ok=True)
STAMP = datetime.now(timezone.utc).astimezone().strftime("%Y%m%d_%H%M%S")

log: list[dict] = []


def call(step, method, path, **kw):
    t0 = datetime.now(timezone.utc).astimezone()
    r = httpx.request(method, BASE + path, timeout=30, **kw)
    try:
        body = r.json()
    except ValueError:
        body = r.text
    entry = {
        "step": step, "at": t0.isoformat(timespec="seconds"),
        "request": {"method": method, "url": BASE + path,
                    "headers": {k: v for k, v in kw.get("headers", {}).items() if k != "Authorization"} | (
                        {"Authorization": "Bearer (생략)"} if "Authorization" in kw.get("headers", {}) else {}),
                    "params": kw.get("params"), "json": kw.get("json")},
        "response": {"status": r.status_code, "body": body},
    }
    log.append(entry)
    return r, body


def main():
    c = httpx
    # 세션 시작 + 본인 확인 (박순자) — 공지 API는 세션 토큰만 있으면 되지만, 실제 서비스 흐름 그대로 재현
    r, b = call("00_session_start", "POST", "/sessions", json={}, headers=K)
    session_id, token = b["session_id"], b["session_token"]
    H = {**K, "Authorization": f"Bearer {token}"}
    call("00_identity_verify", "POST", f"/sessions/{session_id}/identity/verification",
         json={"phone": "01011112222", "pin": "5182"}, headers=H)  # [백엔드 수정] 261022

    # ── API-NTC-01 목록 ──────────────────────────────────────
    call("NTC-01_정상", "GET", "/notices", headers=H)
    call("NTC-01_카테고리필터", "GET", "/notices", params={"category": "NOTICE"}, headers=H)
    r, b = call("NTC-01_세션無", "GET", "/notices", headers=K)  # Authorization 없이

    notices, _ = call("_참고_목록조회", "GET", "/notices", headers=H)
    first = notices.json()["items"][0]
    notice_id, version_no = first["notice_id"], first["version_no"]

    # ── API-NTC-02 상세 ──────────────────────────────────────
    call("NTC-02_정상", "GET", f"/notices/{notice_id}", params={"version_no": version_no}, headers=H)
    call("NTC-02_version_no_누락", "GET", f"/notices/{notice_id}", headers=H)
    call("NTC-02_없는_공지", "GET", "/notices/00000000-0000-0000-0000-000000000000",
         params={"version_no": 1}, headers=H)
    call("NTC-02_없는_버전", "GET", f"/notices/{notice_id}", params={"version_no": 9999}, headers=H)

    # ── API-NTC-03 재생 이벤트 ────────────────────────────────
    call("NTC-03_start", "POST", f"/notices/{notice_id}/playback-events",
         json={"version_no": version_no, "event": "start", "sentence_index": 0}, headers=H)
    call("NTC-03_complete", "POST", f"/notices/{notice_id}/playback-events",
         json={"version_no": version_no, "event": "complete", "sentence_index": 5}, headers=H)
    call("NTC-03_fail", "POST", f"/notices/{notice_id}/playback-events",
         json={"version_no": version_no, "event": "fail", "error_code": "AUDIO_DEVICE_ERROR"}, headers=H)
    call("NTC-03_sentence_index_음수", "POST", f"/notices/{notice_id}/playback-events",
         json={"version_no": version_no, "event": "stop", "sentence_index": -1}, headers=H)
    call("NTC-03_없는_버전", "POST", f"/notices/{notice_id}/playback-events",
         json={"version_no": 9999, "event": "start"}, headers=H)

    # ── API-NTC-04 질문 ──────────────────────────────────────
    call("NTC-04_question_text", "POST", f"/notices/{notice_id}/questions",
         json={"version_no": version_no, "question_text": "언제 하나요?"}, headers=H)
    call("NTC-04_topic", "POST", f"/notices/{notice_id}/questions",
         json={"version_no": version_no, "topic": "where"}, headers=H)
    call("NTC-04_자료없음", "POST", f"/notices/{notice_id}/questions",
         json={"version_no": version_no, "question_text": "우주여행 신청 방법 알려줘"}, headers=H)
    call("NTC-04_topic·question_text_모두_없음", "POST", f"/notices/{notice_id}/questions",
         json={"version_no": version_no}, headers=H)
    call("NTC-04_version_no_누락", "POST", f"/notices/{notice_id}/questions",
         json={"question_text": "언제 하나요?"}, headers=H)
    call("NTC-04_없는_공지", "POST", "/notices/00000000-0000-0000-0000-000000000000/questions",
         json={"version_no": 1, "question_text": "언제 하나요?"}, headers=H)
    call("NTC-04_없는_버전", "POST", f"/notices/{notice_id}/questions",
         json={"version_no": 9999, "question_text": "언제 하나요?"}, headers=H)

    call("99_session_end", "POST", f"/sessions/{session_id}/end", json={"end_reason": "user_end"}, headers=H)

    json_path = OUT_DIR / f"ntc_verification_{STAMP}.json"
    json_path.write_text(json.dumps({"base_url": BASE, "generated_at": STAMP, "calls": log},
                                    ensure_ascii=False, indent=2), encoding="utf-8")
    sha256 = hashlib.sha256(json_path.read_bytes()).hexdigest()
    print(f"저장: {json_path}")
    print(f"SHA-256: {sha256}")
    print(f"호출 건수: {len(log)}")
    return json_path, sha256, len(log)


if __name__ == "__main__":
    main()
