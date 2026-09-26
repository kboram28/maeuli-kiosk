"""T1 · T4 · T5 — 결과 보고 시연 데이터, 정정 기한(correctable_until), 응답·오류."""
from datetime import datetime, timedelta

from tests.conftest import KIM, LEE, PARK, db_run, set_config

REPORT = lambda apps: {"mode": "report", "confirmed": True,
                       "results": [{"application_id": a, "attended": ok} for a, ok in apps]}
DEMO_APPS = ("HA-DEMO01", "HA-DEMO02")


def report_body(attended=(True, False)):
    return REPORT(list(zip(DEMO_APPS, attended)))


def open_gate():
    set_config("help.allow_completion_before_work_date", "true")


def test_demo_data_is_before_report(kiosk, demo_completion):
    kim = kiosk(KIM)
    mine = kim.get("/me/help-requests").json()["items"]
    row = next(i for i in mine if i["help_request_id"] == demo_completion)
    assert row["headcount"] == 2 and row["applied_count"] == 2
    # 저장값은 CLOSED. 표시 상태는 마감(9/29 18:00) 전에는 인원이 찬 FULL, 이후(시연일 10/1)에는 CLOSED
    from app.models.mvp import HelpRequest
    async def stored(s): return (await s.get(HelpRequest, demo_completion)).request_status_code
    assert db_run(stored) == "CLOSED"
    passed = datetime.now().astimezone() >= datetime.fromisoformat(row["apply_deadline_at"].replace("Z", "+00:00"))
    assert row["status"]["code"] == ("CLOSED" if passed else "FULL")
    assert row["work_date"] == "2026-09-30"
    assert row["correctable_until"] is None                       # 보고 전


def test_completion_before_work_date_is_rejected_by_default(kiosk, demo_completion):
    r = kiosk(KIM).post(f"/help-requests/{demo_completion}/completion", json=report_body())
    today_is_before = __import__("datetime").date.today() < __import__("datetime").date(2026, 9, 30)
    if today_is_before:                                           # 작업일 전이면 기본값(false)으로 거절
        assert r.status_code == 400 and r.json()["error_code"] == "VALIDATION_FAILED"
    else:
        assert r.status_code == 200


def test_report_and_reset_can_repeat(kiosk, demo_completion):
    """김영수 → 내가 올린 모집 → 결과 보고 200, attended_count 정확. 초기화 뒤 다시 보고 가능."""
    from scripts.demo_completion import reset_demo_completion
    open_gate()
    for _ in range(2):
        kim = kiosk(KIM)
        r = kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((True, False)))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["attended_count"] == 1 and body["no_show_count"] == 1
        assert body["status"] == {"code": "COMPLETED", "label": "완료"}
        async def reset(s): return await reset_demo_completion(s)
        db_run(reset)


def test_response_shape_and_compat(kiosk, demo_completion):
    open_gate()
    r = kiosk(KIM).post(f"/help-requests/{demo_completion}/completion", json=report_body((True, True)))
    b = r.json()
    assert {"status", "mode", "attended_count", "no_show_count", "results", "correctable_until", "counted"} <= set(b)
    assert b["mode"] == "report"
    assert {x["application_id"] for x in b["counted"]} == set(DEMO_APPS)       # 호환용 counted[] 유지
    names = {x["applicant_display_name"] for x in b["results"]}
    assert names == {"박순자", "이만석"}
    assert all(set(x) == {"application_id", "applicant_display_name", "attended"} for x in b["results"])


def test_only_requester_can_report(kiosk, demo_completion):
    open_gate()
    park = kiosk(PARK)                                             # 지원자여도 요청자가 아니면 OWNER_MISMATCH
    r = park.post(f"/help-requests/{demo_completion}/completion", json=report_body())
    assert r.status_code == 403 and r.json()["error_code"] == "OWNER_MISMATCH"


def test_confirmation_required(kiosk, demo_completion):
    open_gate()
    body = report_body()
    body.pop("confirmed")
    r = kiosk(KIM).post(f"/help-requests/{demo_completion}/completion", json=body)
    assert r.status_code == 400 and r.json()["error_code"] == "CONFIRMATION_REQUIRED"


def test_same_report_returns_first_result_and_different_is_409(kiosk, demo_completion):
    open_gate()
    kim = kiosk(KIM)
    first = kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((True, False)))
    again = kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((True, False)))
    other = kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((False, False)))
    assert first.status_code == 200 and again.status_code == 200 and again.json() == first.json()
    assert other.status_code == 409 and other.json()["error_code"] == "ALREADY_PROCESSED"


def test_cancelled_request_is_already_processed(kiosk, make_request):
    rid, _ = make_request(KIM, work_days=-1)                       # 작업일 지남
    kim = kiosk(KIM)
    kim.post(f"/help-requests/{rid}/changes", json={"expected_version": 1, "cancel_request": True})
    r = kim.post(f"/help-requests/{rid}/completion", json={"mode": "report", "confirmed": True, "results": []})
    assert r.status_code == 409 and r.json()["error_code"] == "ALREADY_PROCESSED"


def test_correctable_until_lifecycle(kiosk, demo_completion):
    open_gate()
    kim = kiosk(KIM)

    def values():
        listing = next(i for i in kim.get("/me/help-requests").json()["items"]
                       if i["help_request_id"] == demo_completion)["correctable_until"]
        detail = kim.get(f"/me/help-requests/{demo_completion}").json()["request"]["correctable_until"]
        return listing, detail

    assert values() == (None, None)                                # 보고 전 null
    done = kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((True, False))).json()
    listing, detail = values()
    assert done["correctable_until"] == listing == detail          # 세 API 값이 같음
    reported_at = datetime.fromisoformat(done["correctable_until"]) - timedelta(days=7)
    assert abs((datetime.now(reported_at.tzinfo) - reported_at).total_seconds()) < 60   # 보고 시각 + 7일
    assert done["correctable_until"].endswith("+09:00")           # 한국 시간

    fix = kim.post(f"/help-requests/{demo_completion}/completion",
                   json={**report_body((True, True)), "mode": "correct"})
    assert fix.status_code == 200 and fix.json()["attended_count"] == 2
    assert values() == (listing, detail)                           # 정정해도 기한은 그대로
    assert fix.json()["correctable_until"] == done["correctable_until"]


def test_correction_window_uses_config_days(kiosk, demo_completion):
    open_gate()
    kim = kiosk(KIM)
    kim.post(f"/help-requests/{demo_completion}/completion", json=report_body((True, False)))
    set_config("help.result_correction_days", "0")                 # 기간을 0일로 → 바로 지남
    try:
        import time; time.sleep(1.1)
        r = kim.post(f"/help-requests/{demo_completion}/completion",
                     json={**report_body((True, True)), "mode": "correct"})
        assert r.status_code == 409 and r.json()["error_code"] == "ALREADY_PROCESSED"
    finally:
        set_config("help.result_correction_days", None)
