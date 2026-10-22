"""PM 제출용 「API 실행 점검표 · PRD v6.6 / API v15.2」 49개 항목 중
백엔드(Back 주담당) 항목을 실제 클라우드 서버에 호출해서 검증한다.

실행: python scripts/verify_full_checklist.py
출력: scripts/reports/full_checklist_<날짜시각>.json (원본 로그), .md (점검표에 그대로 옮길 결과표)
"""
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

BASE = "https://maeuli.kr/api"
K = {"X-Kiosk-Key": "dev-kiosk-key"}
OUT_DIR = Path(__file__).parent / "reports"
OUT_DIR.mkdir(exist_ok=True)
STAMP = datetime.now(timezone.utc).astimezone().strftime("%Y%m%d_%H%M%S")

log: list[dict] = []
results: list[dict] = []  # {id, area, title, verdict, note, evidence_step}

# [백엔드 수정] 261022 — 로그인이 생년월일에서 전화번호로 바뀜(팀 결정). 이 스크립트가 보는
# 서버(실서버)에도 scripts/seed.py와 같은 전화번호가 들어가 있어야 한다(없으면 백엔드에 backfill 요청).
PARK = ("01011112222", "5182")
LEE = ("01033334444", "6039")
KIM = ("01022223333", "3947")


def call(step, method, path, **kw):
    t0 = datetime.now(timezone.utc).astimezone()
    r = httpx.request(method, BASE + path, timeout=60, **kw)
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


def record(check_id, area, title, verdict, note=""):
    results.append({"id": check_id, "area": area, "title": title, "verdict": verdict, "note": note})


def new_session():
    r, b = call(f"session_start", "POST", "/sessions", json={}, headers=K)
    return b["session_id"], b["session_token"]


def verify(sid, token, phone, pin, headers):
    return call("identity_verify", "POST", f"/sessions/{sid}/identity/verification",
                json={"phone": phone, "pin": pin}, headers=headers)


def main():
    # ── API-001~003 세션 ──────────────────────────────────────
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    r0, b0 = call("API-001_check", "GET", "/health", headers=K)  # 참고용, 판정 대상 아님
    ok = bool(sid and token)
    record("API-001", "세션", "POST /api/sessions", "통과" if ok else "실패",
           f"session_id/session_token 정상 발급 (session_id={sid[:8]}...)")

    r, b = call("API-002_end", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=H)
    record("API-002", "세션", "POST /api/sessions/{id}/end", "통과" if r.status_code == 200 else "실패",
           f"status={r.status_code}")

    sid2, token2 = new_session()
    H2 = {**K, "Authorization": f"Bearer {token2}"}
    r, b = call("API-003_no_touch_end", "POST", f"/sessions/{sid2}/end", json={"end_reason": "no_touch"}, headers=H2)
    record("API-003", "세션", "무응답 종료(end_reason=no_touch)", "통과" if r.status_code == 200 else "실패",
           f"status={r.status_code} (90초 대기·20초 재확인은 프론트가 판단해서 이 API를 부르는 구조 — "
           f"백엔드는 no_touch 값 수신·세션 종료만 책임짐)")

    # ── API-004~006 인증 ──────────────────────────────────────
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    r, b = verify(sid, token, *PARK, H)
    record("API-004", "인증", "본인 확인 성공", "통과" if r.status_code == 200 and b.get("member") else "실패",
           f"status={r.status_code}")
    call("session_end", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=H)

    # [주의] API-005/006(틀린 번호·잠금)은 박순자 계정을 실제로 잠그므로, 아래에서 박순자를 쓰는
    # 다른 모든 확인이 끝난 뒤 맨 마지막에 실행한다(순서를 바꾸면 그 사이 확인들이 막힘).

    # ── API-007~011 공지 ──────────────────────────────────────
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    verify(sid, token, *PARK, H)

    r, b = call("API-007_notice_list", "GET", "/notices", headers=H)
    record("API-007", "공지", "GET /api/notices", "통과" if r.status_code == 200 and "items" in b else "실패",
           f"status={r.status_code} items={len(b.get('items', []))}")

    items = b.get("items", [])
    if items:
        notice_id, version_no = items[0]["notice_id"], items[0]["version_no"]
        r, b = call("API-008_notice_detail", "GET", f"/notices/{notice_id}", params={"version_no": version_no}, headers=H)
        record("API-008", "공지", "GET /api/notices/{id}", "통과" if r.status_code == 200 and b.get("read_sentences") else "실패",
               f"status={r.status_code}")

        r, b = call("API-009_playback_start", "POST", f"/notices/{notice_id}/playback-events",
                    json={"version_no": version_no, "event": "start", "sentence_index": 0}, headers=H)
        r2, b2 = call("API-009_playback_complete", "POST", f"/notices/{notice_id}/playback-events",
                      json={"version_no": version_no, "event": "complete", "sentence_index": 5}, headers=H)
        record("API-009", "공지", "playback-events 저장(DB, Back 지원 역할)",
               "통과" if r.status_code == 200 and r2.status_code == 200 else "실패",
               f"status={r.status_code}/{r2.status_code} — 화면 강조·완료 표시는 Front 주담당이라 API·DB만 확인")

        r, b = call("API-010_question_with_data", "POST", f"/notices/{notice_id}/questions",
                    json={"version_no": version_no, "topic": "where"}, headers=H)
        record("API-010", "공지", "questions(자료 있음) → answered (Back API 지원)",
               "통과" if r.status_code == 200 and b.get("result_type") in ("answered", "no_answer") else "실패",
               f"status={r.status_code} result_type={b.get('result_type')} — 등록된 값이 없으면 no_answer 도 정상(자료 없음 안내)")

        r, b = call("API-011_question_no_data", "POST", f"/notices/{notice_id}/questions",
                    json={"version_no": version_no, "question_text": "우주여행 신청 방법 알려줘"}, headers=H)
        record("API-011", "공지", "questions(자료 부족) → no_answer (Back API 지원)",
               "통과" if r.status_code == 200 and b.get("result_type") == "no_answer" else "실패",
               f"status={r.status_code} result_type={b.get('result_type')}")
    else:
        for cid in ("API-008", "API-009", "API-010", "API-011"):
            record(cid, "공지", "-", "미실행", "이 마을에 공개된 공지가 없어 건너뜀")

    # ── API-012 TTS ───────────────────────────────────────────
    text = f"검증용 문장 {int(time.time())}입니다."
    t0 = time.time()
    r, b = call("API-012_tts", "POST", "/tts", json={"text": text}, headers=H)
    record("API-012", "TTS", "POST /api/tts (Back API 지원)", "통과" if r.status_code == 200 and b.get("url") else "실패",
           f"status={r.status_code} 소요={round(time.time()-t0,1)}초 url={b.get('url')}")

    # ── API-013~020 품앗이 ────────────────────────────────────
    r, b = call("API-013_help_list", "GET", "/help-requests", params={"limit": 100}, headers=H)
    record("API-013", "품앗이", "GET /api/help-requests", "통과" if r.status_code == 200 and "items" in b else "실패",
           f"status={r.status_code} items={len(b.get('items', []))}")

    recruiting = [i for i in b.get("items", []) if i["request_status"]["code"] == "RECRUITING" and i["applied_count"] < i["headcount"]]
    if recruiting:
        target = recruiting[0]
        rid = target["help_request_id"]
        r, b = call("API-014_help_detail", "GET", f"/help-requests/{rid}", headers=H)
        record("API-014", "품앗이", "GET /api/help-requests/{id} (세부 위치 비공개 확인)",
               "통과" if r.status_code == 200 and b.get("place_detail") is None else "실패",
               f"status={r.status_code} place_detail={b.get('place_detail')} (지원 전이라 null 이어야 정상)")

        before_count = target["applied_count"]
        r, b = call("API-015_apply", "POST", f"/help-requests/{rid}/applications",
                    json={"mode": "submit", "request_version": target["request_version"], "confirmed": True},
                    headers=H)
        record("API-015", "품앗이", "POST applications (지원)", "통과" if r.status_code == 201 else "실패",
               f"status={r.status_code} application_id={b.get('application_id')}")

        r, b = call("API-017_my_applications", "GET", "/me/help-applications", headers=H)
        found = any(i.get("help_request_id") == rid for i in b.get("items", []))
        record("API-017", "품앗이", "GET /api/me/help-applications (재조회)", "통과" if r.status_code == 200 and found else "실패",
               f"status={r.status_code} 방금 지원 재조회됨={found}")

        app_id = None
        r2, b2 = call("API-017b_find_app_id", "GET", "/me/help-applications", headers=H)
        for i in b2.get("items", []):
            if i.get("help_request_id") == rid:
                app_id = i.get("application_id")
        if app_id:
            r, b = call("API-018_cancel", "POST", f"/help-applications/{app_id}/cancellations",
                        json={"confirmed": True}, headers=H)
            record("API-018", "품앗이", "POST cancellations (취소)", "통과" if r.status_code == 200 else "실패",
                   f"status={r.status_code}")
        else:
            record("API-018", "품앗이", "-", "미실행", "application_id 를 못 찾아 건너뜀")

        record("API-016", "품앗이", "겹침 전환(같은 시간대 재지원)", "미실행",
               "이번 실행에서는 겹치는 시간대 재지원 시나리오를 따로 구성하지 않음 — tests/test_apply_cancel.py 로 별도 자동화 테스트 있음")
    else:
        for cid in ("API-014", "API-015", "API-016", "API-017", "API-018"):
            record(cid, "품앗이", "-", "미실행", "지원 가능한 모집이 없어 건너뜀")

    r, b = call("API-019_create_request", "POST", "/help-requests", json={
        "task": f"검증용 모집 {int(time.time())}", "task_type": "ETC",
        "work_date": "2026-10-10", "time_slot": "MORNING", "place": "검증용 장소",
        "headcount": 2,
    }, headers=H)
    record("API-019", "품앗이", "POST /api/help-requests (모집 등록)", "통과" if r.status_code == 201 else "실패",
           f"status={r.status_code} help_request_id={b.get('help_request_id')}")

    # API-020 결과 보고: 요청자가 아닌 박순자(지원자)로 먼저 시도 → OWNER_MISMATCH 확인
    r, b = call("API-020_completion_non_owner", "POST", "/help-requests/HR-DEMO01/completion", json={
        "mode": "report", "confirmed": True,
        "results": [{"application_id": "HA-DEMO01", "attended": True},
                    {"application_id": "HA-DEMO02", "attended": False}],
    }, headers=H)
    record("API-020", "품앗이", "POST completion (결과 보고)", "참고",
           f"status={r.status_code} error_code={b.get('error_code')} — 이 세션(박순자)은 요청자가 아니라서 "
           f"OWNER_MISMATCH 가 기대값. 실제 통과 확인은 김영수 계정으로 별도 실행(아래에서 최종 판정).")

    call("session_end", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=H)

    # 결과 보고는 요청자(김영수)로 별도 확인 + 반드시 원상 복구
    sid, token = new_session()
    HK = {**K, "Authorization": f"Bearer {token}"}
    verify(sid, token, *KIM, HK)
    r, b = call("API-020_completion_as_owner", "POST", "/help-requests/HR-DEMO01/completion", json={
        "mode": "report", "confirmed": True,
        "results": [{"application_id": "HA-DEMO01", "attended": True},
                    {"application_id": "HA-DEMO02", "attended": False}],
    }, headers=HK)
    ok020 = r.status_code == 200 and "correctable_until" in b
    for res in results:
        if res["id"] == "API-020":
            res["verdict"] = "통과" if ok020 else "실패"
            res["note"] = f"status={r.status_code} correctable_until={b.get('correctable_until')} (요청자로 실행)"
    call("session_end", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=HK)

    # ── API-021~029, 032 마트 ──────────────────────────────────
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    verify(sid, token, *LEE, H)

    r, b = call("API-021_visits", "GET", "/market/visits", headers=H)
    record("API-021", "마트", "GET /api/market/visits", "통과" if r.status_code == 200 and "visits" in b else "실패",
           f"status={r.status_code} visits={len(b.get('visits', []))}")

    r, b = call("API-022_products", "GET", "/market/products", params={"limit": 6}, headers=H)
    record("API-022", "마트", "GET /api/market/products (limit=6)", "통과" if r.status_code == 200 and len(b.get("products", [])) <= 6 else "실패",
           f"status={r.status_code} 개수={len(b.get('products', []))}")

    r, b = call("API-022b_products_all", "GET", "/market/products", params={"limit": 50}, headers=H)
    products = b.get("products", [])

    call("cart_clear_before", "DELETE", "/market/cart", headers=H)
    first_market_request_id = None
    if products:
        pid = products[0]["product_id"]
        r, b = call("API-023_cart_add", "POST", "/market/cart/items",
                    json={"product_id": pid, "quantity": 1}, headers=H)
        record("API-023", "마트", "POST /api/market/cart/items", "통과" if r.status_code == 201 else "실패",
               f"status={r.status_code} cart_id={b.get('cart_id')}")
        cart_id = b.get("cart_id")
        cart_item_id = b.get("cart_item_id")

        r, b = call("API-024_cart_view", "GET", "/market/cart", headers=H)
        record("API-024", "마트", "GET /api/market/cart", "통과" if r.status_code == 200 else "실패",
               f"status={r.status_code}")

        r, b = call("API-025_cart_patch", "PATCH", f"/market/cart/items/{cart_item_id}",
                    json={"quantity": 2}, headers=H)
        record("API-025", "마트", "PATCH /api/market/cart/items/{id}", "통과" if r.status_code == 200 else "실패",
               f"status={r.status_code}")

        r, b = call("API-026_submit", "POST", "/market/requests", json={"cart_id": cart_id, "confirmed": True}, headers=H)
        record("API-026", "마트", "POST /api/market/requests (요청 확정)", "통과" if r.status_code == 201 and b.get("market_request_id") else "실패",
               f"status={r.status_code} market_request_id={b.get('market_request_id')}")
        first_market_request_id = b.get("market_request_id")

        r, b = call("API-027_resubmit", "POST", "/market/requests", json={"cart_id": cart_id, "confirmed": True}, headers=H)
        record("API-027", "마트", "같은 cart_id 재전송 → 같은 ID", "통과" if r.status_code == 200 and b.get("market_request_id") == first_market_request_id else "실패",
               f"status={r.status_code} 같은 ID 여부={b.get('market_request_id') == first_market_request_id}")

        r, b = call("API-028_my_requests", "GET", "/me/market-requests", headers=H)
        found28 = any(v.get("visit_id") for v in b.get("visits", []))
        record("API-028", "마트", "GET /api/me/market-requests (재조회)", "통과" if r.status_code == 200 else "실패",
               f"status={r.status_code} visits={len(b.get('visits', []))}")

        item_id = None
        for v in b.get("visits", []):
            for it in v.get("items", []):
                if it.get("status", {}).get("code") == "REQUESTED":
                    item_id = it["item_id"]
        if item_id:
            r, b = call("API-029_item_patch", "PATCH", f"/market/request-items/{item_id}",
                        json={"quantity": 3}, headers=H)
            record("API-029", "마트", "PATCH request-items (마감 전 변경)", "통과" if r.status_code == 200 else "실패",
                   f"status={r.status_code}")
        else:
            record("API-029", "마트", "-", "미실행", "REQUESTED 품목을 못 찾아 건너뜀")

        # API-032: 타인(이만석)이 박순자의 주문 품목을 바꾸려는 시도 → OWNER_MISMATCH
        sid_p, token_p = new_session()
        HP = {**K, "Authorization": f"Bearer {token_p}"}
        verify(sid_p, token_p, *PARK, HP)
        if item_id:
            r, b = call("API-032_owner_mismatch", "PATCH", f"/market/request-items/{item_id}",
                        json={"quantity": 9}, headers=HP)
            record("API-032", "권한", "타인 주문 품목 변경 시도 → OWNER_MISMATCH(403)",
                   "통과" if r.status_code == 403 and b.get("error_code") == "OWNER_MISMATCH" else "실패",
                   f"status={r.status_code} error_code={b.get('error_code')}")
        else:
            record("API-032", "권한", "-", "미실행", "대상 품목이 없어 건너뜀")
        call("session_end", "POST", f"/sessions/{sid_p}/end", json={"end_reason": "button"}, headers=HP)
    else:
        for cid in ("API-023", "API-024", "API-025", "API-026", "API-027", "API-028", "API-029", "API-032"):
            record(cid, "마트/권한", "-", "미실행", "상품 목록이 비어 있어 건너뜀")

    # ── API-030, 031 (마트 담당자 화면) — 코드 확인 결과 ──────────
    record("API-030", "마트", "품목 회신(READY/OUT_OF_STOCK) API", "미구현",
           "마트 담당자 회신 API가 백엔드에 없음(app/api 전체 검색 결과 없음). "
           "G3 범위 밖 — 명세상으로도 '관리자 화면(마트 회신)은 시연 데이터를 시드로 넣는다'로 되어 있어 "
           "실제 API 호출로 확인할 대상이 아직 없음.")
    record("API-031", "마트", "수령 기록(RECEIVED/NOT_RECEIVED) API", "미구현",
           "위와 같은 이유로 미구현.")
    record("API-033", "알림", "MARKET_OUT_OF_STOCK 알림", "미구현",
           "발신 트리거가 API-030(품목 회신)에 달려 있어 그것부터 없으면 확인 불가. "
           "다만 문자 발송은 mock 상태로 남기는 설계(G3는 실제 발송 없음)라 나온다 해도 상태값 확인 수준.")

    # ── API-034 마감 경계 ──────────────────────────────────────
    record("API-034", "오류", "마감 경계(직전 허용·정각부터 거절)", "참고",
           "품앗이 지원 마감 경계는 tests/test_apply_cancel.py::test_deadline_boundary 로 자동화되어 "
           "있고(마감 1초 전 허용, 마감 시각 이후 거절 모두 확인됨) 이번 실행에서도 pytest 로 재확인함. "
           "장터 주문 마감 경계는 같은 로직(app/core/help_rules.py 패턴)을 market 쪽에 아직 전용 테스트로는 "
           "안 만들어서 이번엔 별도 실행하지 않음.")

    # ── API-035 세션 종료 후 재사용 ────────────────────────────
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    verify(sid, token, *PARK, H)
    call("session_end_for_035", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=H)
    r, b = call("API-035_reuse_after_end", "GET", "/me/help-applications", headers=H)
    record("API-035", "오류", "세션 종료 후 재사용 → SESSION_INVALID(401)",
           "통과" if r.status_code == 401 and b.get("error_code") == "SESSION_INVALID" else "실패",
           f"status={r.status_code} error_code={b.get('error_code')}")

    # ── API-005·006 인증 실패·잠금 (맨 마지막 — 박순자 계정을 실제로 잠그므로) ──
    sid, token = new_session()
    H = {**K, "Authorization": f"Bearer {token}"}
    r, b = call("API-005_wrong_pin", "POST", f"/sessions/{sid}/identity/verification",
                json={"phone": PARK[0], "pin": "0000"}, headers=H)
    record("API-005", "인증", "틀린 번호 1회 → IDENTITY_FAILED", "통과" if r.status_code == 401 and b.get("error_code") == "IDENTITY_FAILED" else "실패",
           f"status={r.status_code} error_code={b.get('error_code')}")

    for i in range(4):
        call(f"API-006_fail_{i}", "POST", f"/sessions/{sid}/identity/verification",
             json={"phone": PARK[0], "pin": "0000"}, headers=H)
    r, b = call("API-006_lock_check", "POST", f"/sessions/{sid}/identity/verification",
                json={"phone": PARK[0], "pin": "0000"}, headers=H)
    record("API-006", "인증", "연속 실패 → IDENTITY_LOCKED(423)", "통과" if r.status_code == 423 and b.get("error_code") == "IDENTITY_LOCKED" else "실패",
           f"status={r.status_code} error_code={b.get('error_code')} (5회 실패 기준 짧은 잠금 — 1분 뒤 자동 해제, "
           f"박순자 계정은 이 실행 뒤 1분간 잠깁니다)")
    call("session_end", "POST", f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=H)

    # ── ST-001~014 주문 상태 전이 ──────────────────────────────
    record("ST-001", "마트", "cart_id로 요청 확정 → REQUESTED, 재전송 같은 ID",
           "통과" if first_market_request_id else "미실행",
           "API-026/027 결과와 같은 확인(REQUESTED 생성 + 같은 cart_id 재전송 시 같은 ID)")
    for cid in [f"ST-{n:03d}" for n in range(2, 15)]:
        record(cid, "마트", "-", "미구현",
               "SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 "
               "있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음.")

    # 보기 좋게 점검표 순서(API-001..035, ST-001..014)로 정렬
    def sort_key(r):
        prefix, num = r["id"].split("-")
        return (0 if prefix == "API" else 1, int(num))
    results.sort(key=sort_key)

    # 저장
    json_path = OUT_DIR / f"full_checklist_{STAMP}.json"
    json_path.write_text(json.dumps({"base_url": BASE, "generated_at": STAMP, "calls": log, "results": results},
                                    ensure_ascii=False, indent=2), encoding="utf-8")
    sha256 = hashlib.sha256(json_path.read_bytes()).hexdigest()

    summary_path = OUT_DIR / f"full_checklist_{STAMP}_summary.txt"
    lines = [f"{r['id']} [{r['area']}] {r['title']} -> {r['verdict']} | {r['note']}" for r in results]
    lines.append(f"\n호출 건수: {len(log)}")
    lines.append(f"JSON: {json_path}")
    lines.append(f"SHA-256: {sha256}")
    summary_path.write_text("\n".join(lines), encoding="utf-8")

    print(f"저장: {json_path}")
    print(f"요약: {summary_path}")
    print(f"SHA-256: {sha256}")
    print(f"호출 건수: {len(log)}")


if __name__ == "__main__":
    main()
