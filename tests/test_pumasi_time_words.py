# [AI 추가] 261120 FE 확인 부탁 3번: 지원·취소 확인과 목록은 시작·끝 시각을 화면과 같게 읽는다
from app.ai.nodes import pumasi as pm
from app.ai.services.korean_time import pumasi_time_words

ALL_DAY = {"code": "ALL_DAY", "label": "종일"}


def item(**times):
    return {
        "help_request_id": "HR1", "task": "감자 캐기", "work_date": "2026-11-21",
        "time_slot": ALL_DAY, "place": "윗마을", "headcount": 3, "applied_count": 1,
        "request_status": {"code": "OPEN", "label": "모집 중"}, **times,
    }


def test_time_words_uses_start_end():
    assert pumasi_time_words(item(start_time="07:00", end_time="18:00")) == "오전 7시 ~ 오후 6시"


def test_time_words_falls_back_to_slot_label():  # 옛 모집 글: 시각이 없으면 이름표
    assert pumasi_time_words(item()) == "종일"
    assert pumasi_time_words(item(start_time=None, end_time=None)) == "종일"


def test_apply_confirm_reads_clock_not_slot():
    out = pm.confirm_pumasi_apply_node({"selected_pumasi": item(start_time="07:00", end_time="18:00")})
    assert "시간: 오전 7시 ~ 오후 6시" in out["response"]
    assert "종일" not in out["response"]


def test_cancel_confirm_reads_clock_not_slot():
    out = pm.check_cancel_node({"selected_pumasi_cancel": item(start_time="07:00", end_time="18:00")})
    assert "시간: 오전 7시 ~ 오후 6시" in out["response"]


def test_list_line_reads_clock():
    assert "/ 오전 7시 ~ 오후 6시 /" in pm.pumasi_item_line(1, item(start_time="07:00", end_time="18:00"))
