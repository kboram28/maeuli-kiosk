"""BE-058 회귀 테스트 — 동시 요청·중복 저장·정원 보호가 "주민이 보는 화면"(내 지원 내역)에도
정확히 반영되는지 확인한다. 04_확인자료/2026-11-02_BE058_확인자료.md의 수동 시험(시나리오 1·3)을
자동 테스트로 고정하고, 거기서는 API·DB까지만 확인했던 것을 /me/help-applications 조회까지 이어서
"API는 맞는데 화면에 중복/누락으로 보이지 않는지"를 추가로 본다."""
from concurrent.futures import ThreadPoolExecutor

from tests.conftest import KIM, LEE, PARK


def _apply(k, help_request_id: str):
    return k.post(f"/help-requests/{help_request_id}/applications", json={"confirmed": True})


def _my_applications_for(k, help_request_id: str) -> list[dict]:
    items = k.get("/me/help-applications").json()["items"]
    return [i for i in items if i["help_request_id"] == help_request_id]


def test_capacity_race_winner_and_loser_screens_match_db(kiosk, make_request):
    """정원 1명 모집에 서로 다른 회원 2명이 동시에 지원 — 승자 화면엔 지원이 보이고,
    패자 화면엔 안 보여야 한다(화면이 DB와 같은 결과를 보여주는지가 핵심)."""
    rid, _ = make_request(KIM, headcount=1)
    k_park, k_lee = kiosk(PARK), kiosk(LEE)

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_apply, k_park, rid)
        f2 = pool.submit(_apply, k_lee, rid)
        r1, r2 = f1.result(), f2.result()

    codes = sorted([r1.status_code, r2.status_code])
    assert codes == [201, 409], (r1.status_code, r1.text, r2.status_code, r2.text)
    winner, loser = (k_park, k_lee) if r1.status_code == 201 else (k_lee, k_park)

    winner_items = _my_applications_for(winner, rid)
    loser_items = _my_applications_for(loser, rid)
    assert len(winner_items) == 1 and winner_items[0]["status"]["code"] == "APPLIED"
    assert loser_items == []   # 떨어진 사람 화면엔 지원 기록이 없어야 한다(생겼다가 사라진 것도 아님)


def test_resend_after_response_lost_does_not_duplicate_on_screen(kiosk, make_request):
    """1차 요청이 서버에서는 성공했는데 응답을 못 받아 같은 요청을 재전송하는 상황 —
    재전송은 막히지만(기존 확인자료 시나리오 3), 화면(내 지원 내역)에는 1건만 보여야 한다."""
    rid, _ = make_request(KIM, headcount=5)
    k = kiosk(PARK)

    first = _apply(k, rid)
    assert first.status_code == 201, first.text
    resend = _apply(k, rid)   # 응답을 못 받았다고 가정하고 같은 요청을 즉시 재전송
    assert resend.status_code == 409, resend.text
    assert resend.json()["error_code"] == "SLOT_DUPLICATE_APPLICATION"

    items = _my_applications_for(k, rid)
    assert len(items) == 1   # 재전송으로 화면에 2건으로 보이지 않는다
