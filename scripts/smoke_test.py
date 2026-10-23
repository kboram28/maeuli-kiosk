"""시연 시나리오 스모크 테스트 (공지 / 품앗이 / 장터 / 회원·비회원 구분).

서버가 떠 있는 상태에서 실제 API 를 호출해 핵심 흐름이 살아 있는지 확인한다. 만든 자료는 마지막에 되돌린다.
  docker compose exec api python -m scripts.smoke_test
  docker compose exec api python -m scripts.smoke_test --base http://localhost:8000/api   # 주소를 바꿀 때
하나라도 실패하면 종료 코드 1. 병합 뒤나 시연 전에 돌린다. (개발용 시드 계정을 쓴다)
"""
import argparse
import sys
from datetime import date, timedelta

import httpx

KIOSK_KEY = "dev-kiosk-key"
MEMBER = {"phone": "01011112222", "pin": "5182"}   # 박순자 (개발용) [백엔드 수정] 261022

results: list[tuple[bool, str]] = []


def check(ok: bool, name: str, detail: str = "") -> bool:
    results.append((ok, name))
    print(f"  {'통과' if ok else '실패'}  {name}" + (f"  ← {detail}" if not ok and detail else ""))
    return ok


def start(client: httpx.Client, verified: bool) -> tuple[str, dict]:
    r = client.post("/sessions", json={}, headers={"X-Kiosk-Key": KIOSK_KEY})
    body = r.json()
    headers = {"X-Kiosk-Key": KIOSK_KEY, "Authorization": f"Bearer {body['session_token']}"}
    if verified:
        client.post(f"/sessions/{body['session_id']}/identity/verification", json=MEMBER, headers=headers)
    return body["session_id"], headers


def end(client: httpx.Client, sid: str, headers: dict) -> None:
    client.post(f"/sessions/{sid}/end", json={"end_reason": "button"}, headers=headers)


def scenario_notice(c: httpx.Client) -> None:
    print("\n[1] 공지 (비회원)")
    sid, h = start(c, verified=False)
    r = c.get("/notices", headers=h)
    items = (r.json() or {}).get("items", []) if r.status_code == 200 else []
    check(r.status_code == 200 and len(items) > 0, "공지 목록 조회", f"{r.status_code}")
    if items:
        d = c.get(f"/notices/{items[0]['notice_id']}", params={"version_no": items[0]["version_no"]}, headers=h)
        check(d.status_code == 200 and bool(d.json().get("read_sentences")), "공지 상세와 읽어 줄 문장", f"{d.status_code}")
    end(c, sid, h)


def scenario_pumasi(c: httpx.Client) -> None:
    print("\n[2] 품앗이 (비회원 조회 → 회원 지원·취소 → 모집 등록·취소)")
    sid, h = start(c, verified=False)
    r = c.get("/help-requests", headers=h)
    body = r.json() if r.status_code == 200 else {}
    check(r.status_code == 200 and body.get("personalized") is False, "비회원 품앗이 목록", f"{r.status_code}")
    check(all(not i.get("place_detail") for i in body.get("items", [])), "비회원에게는 자세한 장소를 숨김")
    a = c.post("/help-requests/none/applications", json={"mode": "submit", "confirmed": True}, headers=h)
    check(a.status_code == 403 and a.json().get("error_code") == "IDENTITY_NOT_VERIFIED", "비회원 지원은 본인 확인 요구", f"{a.status_code}")
    end(c, sid, h)

    sid, h = start(c, verified=True)
    r = c.get("/help-requests", headers=h)
    body = r.json() if r.status_code == 200 else {}
    check(r.status_code == 200 and body.get("personalized") is True, "회원 품앗이 목록")
    candidates = [i for i in body.get("items", []) if (i.get("status") or {}).get("code") == "RECRUITING"]
    if check(bool(candidates), "지원할 수 있는 모집이 있음"):
        # [백엔드 수정] 목록 응답에는 "이게 내가 만든 모집인지" 알 수 있는 값이 없어서(개인정보 보호상
        # 요청자를 안 알려줌) 미리 걸러낼 수 없다. 자기 모집이면 SELF_PARTICIPATION(422)이 오므로
        # 그 경우만 다음 후보로 넘어간다.
        hid = None
        s = None
        for cand in candidates:
            cand_id = cand.get("help_request_id") or cand.get("id")
            s = c.post(f"/help-requests/{cand_id}/applications", json={"mode": "submit", "confirmed": True}, headers=h)
            # [백엔드 수정] 자기 모집(SELF_PARTICIPATION)이거나, 공유 서버에 이 계정이 이미 겹치는
            # 시간대에 지원해 둔 기록이 있으면(SLOT_DUPLICATE_APPLICATION) 다음 후보로 넘어간다.
            if s.status_code in (422, 409) and s.json().get("error_code") in (
                "SELF_PARTICIPATION", "SLOT_DUPLICATE_APPLICATION"
            ):
                continue
            hid = cand_id
            break
        p = c.post(f"/help-requests/{hid}/applications", json={"mode": "preview"}, headers=h) if hid else None
        if p is not None:
            check(p.status_code == 200, "지원 미리보기", f"{p.status_code} {p.text[:120]}")
        ok = hid is not None and s.status_code in (200, 201)
        if check(ok, "품앗이 지원", f"{s.status_code if s else 'N/A'} {s.text[:160] if s else '지원 가능한 모집이 전부 본인 소유'}"):
            aid = s.json().get("application_id")
            mine = c.get("/me/help-applications", headers=h).json()
            check(any(x.get("application_id") == aid for x in mine.get("items", [])), "내 지원 내역에 나옴")
            dup = c.post(f"/help-requests/{hid}/applications", json={"mode": "submit", "confirmed": True}, headers=h)
            check(dup.status_code == 409, "같은 모집 중복 지원은 거절", f"{dup.status_code}")
            cx = c.post(f"/help-applications/{aid}/cancellations", json={}, headers=h)
            check(cx.status_code == 200, "지원 취소", f"{cx.status_code} {cx.text[:120]}")

    work_date = (date.today() + timedelta(days=4)).isoformat()
    created = c.post("/help-requests", headers=h, json={
        "work_date": work_date, "time_slot": {"code": "MORNING"}, "place": "마을회관",
        "place_detail": "스모크 테스트", "task": "스모크 테스트 일손", "headcount": 1, "confirmed": True})
    if check(created.status_code == 201, "품앗이 모집 등록", f"{created.status_code} {created.text[:160]}"):
        rid = created.json().get("help_request_id") or created.json().get("id")
        mine = c.get("/me/help-requests", headers=h).json()
        check(any((x.get("help_request_id") or x.get("id")) == rid for x in mine.get("items", [])), "내 기록에 내가 등록한 모집이 나옴")
        st = c.get(f"/help-requests/{rid}/status", headers=h)
        check(st.status_code == 200, "모집 현황 보기", f"{st.status_code}")
        cx = c.post(f"/help-requests/{rid}/changes", headers=h,
                    json={"expected_version": 1, "cancel_request": True, "reason": "스모크 테스트 정리"})
        check(cx.status_code == 200, "모집 취소(정리)", f"{cx.status_code} {cx.text[:120]}")
    end(c, sid, h)


def scenario_market(c: httpx.Client) -> None:
    print("\n[3] 장터 (비회원 조회 → 회원 장바구니·주문)")
    sid, h = start(c, verified=False)
    v = c.get("/market/visits", headers=h)
    check(v.status_code == 200 and len(v.json().get("visits", [])) > 0, "방문 일정 조회 (비회원)", f"{v.status_code}")
    p = c.get("/market/products", headers=h)
    products = p.json().get("products", []) if p.status_code == 200 else []
    check(p.status_code == 200 and len(products) > 0, "상품 조회 (비회원)", f"{p.status_code}")
    cart = c.get("/market/cart", headers=h)
    check(cart.status_code == 403, "비회원 장바구니는 거절", f"{cart.status_code}")
    end(c, sid, h)

    sid, h = start(c, verified=True)
    c.delete("/market/cart", headers=h)
    if products:
        pid = products[0].get("product_id") or products[0].get("id")
        add = c.post("/market/cart/items", json={"product_id": pid, "quantity": 2}, headers=h)
        if check(add.status_code == 201, "장바구니 담기", f"{add.status_code} {add.text[:160]}"):
            cart_id = add.json()["cart_id"]
            order = c.post("/market/requests", json={"cart_id": cart_id, "confirmed": True}, headers=h)
            if check(order.status_code == 201, "주문 확정 (cart_id)", f"{order.status_code} {order.text[:160]}"):
                again = c.post("/market/requests", json={"cart_id": cart_id, "confirmed": True}, headers=h)
                check(again.status_code in (200, 201), "같은 장바구니 재확정은 처음 결과를 돌려줌", f"{again.status_code}")
                mine = c.get("/me/market-requests", headers=h)
                check(mine.status_code == 200, "내 주문 내역", f"{mine.status_code}")
                # 응답은 방문(visits)별로 묶여 있다. 테스트가 넣은 주문 항목을 취소해 자료가 쌓이지 않게 한다.
                left = 0
                for visit in mine.json().get("visits", []):
                    for it in visit.get("items", []):
                        if (it.get("status") or {}).get("code") == "REQUESTED":
                            cx = c.patch(f"/market/request-items/{it['item_id']}", headers=h,
                                         json={"expected_version": it["item_version"], "action": "cancel", "confirmed": True})
                            left += cx.status_code != 200
                check(left == 0, "주문 항목 취소(정리)", f"{left}건 취소 실패")
    end(c, sid, h)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000/api")
    args = ap.parse_args()
    with httpx.Client(base_url=args.base, timeout=20) as c:
        health = c.get("/health")
        check(health.status_code == 200, "서버 상태 점검(/health)", f"{health.status_code}")
        for scenario in (scenario_notice, scenario_pumasi, scenario_market):
            try:
                scenario(c)
            except Exception as e:   # 한 시나리오가 깨져도 나머지는 계속 본다
                check(False, f"{scenario.__name__} 실행 중 오류", repr(e))
    failed = [name for ok, name in results if not ok]
    print(f"\n합계: {len(results) - len(failed)}/{len(results)} 통과")
    for name in failed:
        print(f"  - 실패: {name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
