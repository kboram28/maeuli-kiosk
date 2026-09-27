"""T2 · T3 — 지원 취소 마감 검사, 내 지원 내역의 마감 시각."""
from datetime import datetime, timedelta

from app.core.help_rules import deadline_passed
from app.models.mvp import HelpRequest
from tests.conftest import KIM, LEE, PARK, db_run


def cancel(k, application_id, **body):
    return k.post(f"/help-applications/{application_id}/cancellations",
                  json={"confirmed": True, **body})


async def _stored_deadline(s, rid):
    return (await s.get(HelpRequest, rid)).apply_deadline_at


def test_deadline_boundary_is_inclusive():
    """마감 정각(>=)부터 지난 것으로 본다. 1초 전은 아직."""
    d = datetime.fromisoformat("2026-10-01T18:00:00+09:00")
    assert not deadline_passed(d, d - timedelta(seconds=1))
    assert deadline_passed(d, d)
    assert deadline_passed(d, d + timedelta(seconds=1))


def test_cancel_before_deadline_succeeds(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=30)     # 마감 30초 전
    r = cancel(kiosk(PARK), aid, reason="일이 생겼어요")
    assert r.status_code == 200, r.text
    assert r.json()["status"]["code"] == "CANCELLED"


def test_cancel_after_deadline_is_rejected(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=-1)     # 마감 1초 지남
    r = cancel(kiosk(PARK), aid)
    body = r.json()
    assert r.status_code == 409 and body["error_code"] == "HELP_DEADLINE_PASSED"
    assert body["next_action"] == "none"
    assert body["user_sentences"] == ["작업일 전날 저녁 6시가 지나 취소할 수 없어요."]
    assert not any("이장님" in x for x in body["user_sentences"])              # 이장님은 관여하지 않는다


def test_apply_after_deadline_sentences(kiosk, make_request):
    rid, _ = make_request(KIM, deadline_in_sec=-1)
    r = kiosk(PARK).post(f"/help-requests/{rid}/applications", json={"mode": "submit", "confirmed": True})
    body = r.json()
    assert r.status_code == 409 and body["error_code"] == "HELP_DEADLINE_PASSED"
    assert body["next_action"] == "none"
    assert body["user_sentences"] == ["작업일 전날 저녁 6시에 마감됐어요.", "다른 모집을 확인해 주세요."]


def test_already_cancelled_then_cancel_again_after_deadline(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=30)
    park = kiosk(PARK)
    assert cancel(park, aid).status_code == 200

    async def past(s):                                                          # 이제 마감이 지나게 한다
        (await s.get(HelpRequest, rid)).apply_deadline_at = datetime.now().astimezone() - timedelta(seconds=5)
        await s.commit()
    db_run(past)
    r = cancel(park, aid)                                                       # 이미 취소된 지원 → 마감 검사보다 먼저
    assert r.status_code == 409 and r.json()["error_code"] == "ALREADY_PROCESSED"


def test_other_members_application_is_owner_mismatch(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=3600)
    r = cancel(kiosk(LEE), aid)
    assert r.status_code == 403 and r.json()["error_code"] == "OWNER_MISMATCH"
    assert r.json()["next_action"] == "none"


def test_cancel_body_with_reason_only_is_accepted(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=3600)
    r = kiosk(PARK).post(f"/help-applications/{aid}/cancellations", json={"reason": "몸이 안 좋아요"})
    assert r.status_code == 200


def test_my_applications_have_stored_deadline(kiosk, make_request):
    rid, (aid,) = make_request(KIM, applicants=[PARK], deadline_in_sec=3600)
    stored = db_run(lambda s: _stored_deadline(s, rid))
    items = kiosk(PARK).get("/me/help-applications").json()["items"]
    row = next(i for i in items if i["application_id"] == aid)
    assert row["apply_deadline_at"].endswith("+09:00")
    assert datetime.fromisoformat(row["apply_deadline_at"]) == stored          # 저장값 그대로
