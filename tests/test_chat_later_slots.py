# [AI 추가] 261105 Front 요청 3번: /ai/chat 의 slots·later_slots 나누기
from app.api.ai import _split_pumasi_slots

DRAFT = {"task": "마을회관 주변 제초", "work_date": "2026-11-07", "headcount": 2}


def test_step1_keeps_task_and_moves_date_later():  # [AI 수정] 261111 6단계: E-02 는 할 일만, 날짜는 E-02d
    slots, later = _split_pumasi_slots(DRAFT, "E-02")
    assert slots == {"task": "마을회관 주변 제초"}
    assert later == {"work_date": "2026-11-07", "headcount": 2}


def test_date_step_keeps_date():  # [AI 추가] 261111 6단계 E-02d (날짜)
    slots, later = _split_pumasi_slots(DRAFT, "E-02d")
    assert slots == {"work_date": "2026-11-07"}
    assert later == {"task": "마을회관 주변 제초", "headcount": 2}


def test_step3_moves_earlier_values_later():
    slots, later = _split_pumasi_slots(DRAFT, "E-03a")
    assert slots == {"headcount": 2}
    assert later == {"task": "마을회관 주변 제초", "work_date": "2026-11-07"}


def test_step_without_own_values():
    slots, later = _split_pumasi_slots(DRAFT, "E-03")
    assert slots is None
    assert later == DRAFT


def test_not_a_step_screen_sends_all_as_slots():
    for screen in ("E-04", None, "D-01"):
        slots, later = _split_pumasi_slots(DRAFT, screen)
        assert slots == DRAFT and later is None


def test_no_draft():
    assert _split_pumasi_slots(None, "E-02") == (None, None)
