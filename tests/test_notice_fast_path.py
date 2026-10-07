"""공지 fast path — 뜻이 분명한 요청은 공지 안에서 LLM 을 부르지 않는다. [AI 추가] 261007

서버·DB 없이 노드 함수만 부른다. LLM 과 공지 API 는 가짜로 바꾼다:
  docker compose exec api python -m pytest tests/test_notice_fast_path.py
"""
from types import SimpleNamespace

import pytest

from app.ai.nodes import notice as nt

NOTICES = [  # 게시일이 섞인 순서 (최근 순 정렬을 확인하려고)
    {"noticeId": "n1", "versionNo": 1, "title": "경로당 난방비 지원", "summary": "", "category": "복지 혜택",
     "noticeSource": "LOCAL_GOV", "publishStart": "2026-09-01"},
    {"noticeId": "n2", "versionNo": 1, "title": "10월 마을총회", "summary": "", "category": "공지사항",
     "noticeSource": "VILLAGE_HEAD", "publishStart": "2026-10-05"},
    {"noticeId": "n3", "versionNo": 1, "title": "노인 일자리 모집", "summary": "", "category": "복지 혜택",
     "noticeSource": "LOCAL_GOV", "publishStart": "2026-10-03"},
    {"noticeId": "n4", "versionNo": 1, "title": "상수도 점검 단수", "summary": "", "category": "공지사항",
     "noticeSource": "VILLAGE_HEAD", "publishStart": "2026-10-06"},
    {"noticeId": "n5", "versionNo": 1, "title": "버스 시간 변경", "summary": "", "category": "버스 시간",
     "noticeSource": "LOCAL_GOV", "publishStart": "2026-08-20"},
    {"noticeId": "n6", "versionNo": 1, "title": "폐비닐 공동 수거", "summary": "", "category": "공지사항",
     "noticeSource": "VILLAGE_HEAD", "publishStart": "2026-10-04"},
]

DETAIL = {
    "noticeId": "n6", "versionNo": 1, "title": "폐비닐 공동 수거",
    "applicationDeadline": "2026-10-16", "eventPlace": "마을 공동창고 옆 수거장",
    "eventDate": None, "cost": "별도 비용 안내 없음",
}


class StubLLM:
    def __init__(self, result=None):
        self.calls = 0
        self.result = result

    def invoke(self, messages):
        self.calls += 1
        if self.result is None:
            raise AssertionError("이 요청은 LLM 을 부르면 안 된다")
        return self.result


@pytest.fixture
def llm(monkeypatch):
    stubs = SimpleNamespace(
        router=StubLLM(), list_filter=StubLLM(), rag=StubLLM(), fetch_all_calls=0, detail_calls=0,
    )

    def fetch_list(session_id=None, session_token=None, fetch_all=False):
        stubs.fetch_all_calls += fetch_all
        return list(NOTICES)

    def fetch_detail(notice_id, session_id=None, session_token=None, version_no=None):
        stubs.detail_calls += 1
        return dict(DETAIL)

    monkeypatch.setattr(nt, "village_router_model", stubs.router)
    monkeypatch.setattr(nt, "notice_list_filter_model", stubs.list_filter)
    monkeypatch.setattr(nt, "model", stubs.rag)
    monkeypatch.setattr(nt, "fetch_notice_list", fetch_list)
    monkeypatch.setattr(nt, "fetch_notice_detail", fetch_detail)
    return stubs


def run_turn(state: dict) -> dict:  # graph.py 의 village_info -> browse_notices / question_notice 와 같은 순서
    state = {**state, **nt.village_info_agent_node(state)}
    node = nt.browse_notices_node if state["village_intent"] == "NOTICE_BROWSE" else nt.question_notice_node
    return {**state, **node(state)}


def shown_ids(state: dict) -> list[str]:
    return [n["noticeId"] for n in state["notice_context"]["items"]]


def test_recent_three_without_llm(llm):
    out = run_turn({"user_message": "최근 공지 3개만 보여줘"})
    assert llm.router.calls == 0 and llm.list_filter.calls == 0
    assert llm.fetch_all_calls == 0  # 받아 둔 최근 목록 안에서 처리
    assert shown_ids(out) == ["n4", "n2", "n6"]  # 최근 게시 순 3개
    assert out["action"] == "OPEN_NOTICE_LIST"
    assert "3개" in out["response"]
    assert not set(nt.NOTICE_FAST_KEYS) & set(out["notice_context"])  # 다음 턴에 남지 않는다


def test_welfare_five_without_llm(llm):
    out = run_turn({"user_message": "복지 공지 5개 보여줘"})
    assert llm.router.calls == 0 and llm.list_filter.calls == 0
    assert shown_ids(out) == ["n3", "n1"]  # 복지 묶음만, 최근 순
    assert out["response"].startswith("복지 공지 조건에 맞는")


def test_village_head_without_llm(llm):
    out = run_turn({"user_message": "이장님 공지 보여줘"})
    assert llm.router.calls == 0 and llm.list_filter.calls == 0
    assert set(shown_ids(out)) == {"n2", "n4", "n6"}


def test_village_news_without_llm(llm):
    out = run_turn({"user_message": "마을 소식 보여줘"})
    assert llm.router.calls == 0 and llm.list_filter.calls == 0
    assert shown_ids(out) == [n["noticeId"] for n in NOTICES]  # 기존과 같이 받아 둔 목록 그대로
    assert out["response"].startswith("현재 등록된 마을 소식이에요.")


def test_ordinal_selects_from_shown_list(llm):
    llm.rag.result = SimpleNamespace(content="두 번째 공지 설명")
    shown = [NOTICES[3], NOTICES[1], NOTICES[5]]
    state = {"user_message": "두 번째 거", "notice_list": NOTICES, "notice_context": {"items": shown}}
    routed = nt.village_info_agent_node(state)
    assert llm.router.calls == 0
    assert routed["village_intent"] == "NOTICE_QUESTION"
    assert routed["current_notice_id"] == "n2"  # 보여준 목록의 2번째


@pytest.mark.parametrize("text, expected", [
    ("언제까지야?", "신청 마감: 2026년 10월 16일"),
    ("어디서 해?", "장소: 마을 공동창고 옆 수거장"),
])
def test_field_question_direct_answer(llm, text, expected):
    out = run_turn({"user_message": text, "notice_list": NOTICES, "current_notice_id": "n6"})
    assert llm.router.calls == 0 and llm.rag.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER"
    assert out["current_notice_id"] == "n6"
    assert expected in out["response"]


@pytest.mark.parametrize("text", ["얼마야?", "언제 해?"])  # 값이 "별도 비용 안내 없음" / None 이면 RAG 로
def test_field_question_falls_back_to_rag(llm, text):
    llm.rag.result = SimpleNamespace(content="RAG 답")
    out = run_turn({"user_message": text, "notice_list": NOTICES, "current_notice_id": "n6"})
    assert llm.rag.calls == 1
    assert llm.detail_calls == 1  # 상세는 한 번만 불러온다
    assert out["response"] == "RAG 답"


def test_vague_request_falls_back_to_llm(llm):
    llm.router.result = nt.VillageDecision(intent="NOTICE_BROWSE")
    llm.list_filter.result = nt.NoticeListFilter(source="WELFARE")
    state = {
        "user_message": "나 같은 노인이 받을 만한 지원이 뭐 있어?",
        "notice_list": NOTICES,
        "notice_context": {"items": [], "fast_filter": {"source": None}, "requested_limit": 1, "latest": True},  # 지난 턴 값
    }
    out = run_turn(state)
    assert llm.router.calls == 1 and llm.list_filter.calls == 1  # 기존 LLM 경로
    assert shown_ids(out) == ["n3", "n1"]  # 지난 턴의 fast path 값(1개)이 쓰이지 않았다


@pytest.mark.parametrize("text", [
    "나 같은 노인이 받을 만한 지원이 뭐 있어?",
    "난방비 공지 보여줘",           # 키워드 조건
    "이번 주 올라온 공지",           # 날짜 조건
    "이장님이 올린 복지 공지",       # 묶음 둘
    "그 공지 보여줘",               # 지금 보던 공지일 수 있다
    "3번 공지 언제까지야",           # 번호 + 질문
    "가을 공지",                    # 조사처럼 보이는 글자로 된 말
])
def test_parser_leaves_ambiguous_to_llm(text):
    assert nt.parse_notice_fast_path(text, NOTICES, current_notice_id="n6") is None


@pytest.mark.parametrize("text, field", [
    ("언제까지야?", "applicationDeadline"),
    ("언제 해?", "eventDate"),
    ("어디서 해?", "eventPlace"),
    ("누가 받아?", "targetConditions"),
    ("준비물이 뭐야?", "preparation"),
    ("얼마야?", "cost"),
    ("신청 어떻게 해?", "howToApply"),
    ("어디로 문의해?", "contact"),
])
def test_field_question_patterns(text, field):
    assert nt.match_notice_field_question(text) == field


def test_field_question_needs_current_notice():
    assert nt.parse_notice_fast_path("언제까지야?", NOTICES, current_notice_id=None) is None
