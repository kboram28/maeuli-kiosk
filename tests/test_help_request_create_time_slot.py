"""Front 발견(261112) — 터치 경로로 품앗이 모집을 만들 때 time_slot.code가 서버 검사
없이 그대로 저장되던 구멍(실제로 8002에 code="AM"인 모집이 생겨 있었음). MORNING·
AFTERNOON·ALL_DAY가 아니면 거부하는지 확인한다."""
from datetime import date, timedelta

from tests.conftest import PARK


def _payload(**overrides):
    work_date = (date.today() + timedelta(days=3)).isoformat()
    payload = {
        "work_date": work_date, "place": "마을회관", "task": "제초",
        "headcount": 2, "confirmed": True,
    }
    payload.update(overrides)
    return payload


def test_create_with_invalid_time_slot_code_is_rejected(kiosk):
    k = kiosk(PARK)
    r = k.post("/help-requests", json=_payload(time_slot={"code": "AM", "label": "AM"}))
    assert r.status_code == 400, r.text
    assert r.json()["error_code"] == "VALIDATION_FAILED"


def test_create_with_valid_time_slot_code_succeeds(kiosk):
    k = kiosk(PARK)
    r = k.post("/help-requests", json=_payload(time_slot={"code": "MORNING", "label": "오전"}))
    assert r.status_code == 201, r.text
    assert r.json()["time_slot"]["code"] == "MORNING"


def test_create_with_start_end_time_overrides_mismatched_code(kiosk):
    # 보낸 time_slot.code가 틀려도(또는 서버가 모르는 값이어도) 시작·끝 시간이 둘 다 있으면
    # 그 값으로 다시 계산하므로 거부되지 않는다(이게 바로 Front가 항상 같이 보내는 방식).
    k = kiosk(PARK)
    r = k.post("/help-requests", json=_payload(
        time_slot={"code": "ALL_DAY", "label": "종일"}, start_time="09:00", end_time="11:00"))
    assert r.status_code == 201, r.text
    assert r.json()["time_slot"]["code"] == "MORNING"
