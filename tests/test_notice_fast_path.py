"""공지 — 규칙(LLM 0회) / 검색 조건 LLM 1회 + Python 검색 / RAG 는 설명이 필요할 때만. [AI 수정] 261011

[AI 수정] 261119 7cbd9f7(261115) 설계에 맞춤: 검색어·제외어가 있는 말("보청기 관련 공지", "농사 말고 복지",
"그 지원금 알려줘")과 "찾아줘" 요청은 규칙이 읽지 않고 LLM 이 한 번 읽는다. 0건이어도 LLM 으로 다시 읽지 않는다.
규칙(LLM 0회)은 번호·개수·묶음만 있는 목록("복지 공지 보여줘")·지시어·이동처럼 경우의 수가 닫힌 말에만 쓴다.

서버·DB 없이 실제 LangGraph 를 돌린다. Jev·GPT 는 가짜로 바꿔 호출 횟수를 세고,
공지 API 는 모의 공지(209개)를 그대로 쓴다:
  docker compose exec api python -m pytest tests/test_notice_fast_path.py
"""
import uuid
from types import SimpleNamespace

import pytest

from app.ai import graph
from app.ai.nodes import community as cm
from app.ai.nodes import notice as nt
from app.ai.nodes import notice_query as nq
from app.ai.nodes import supervisor as sv
from app.ai.nodes.notice_query import NoticeSearchQuery as Q
from app.ai.nodes.notice_search import deadline_first, notice_text, search_notices  # [AI 수정] 261029, 261030
from app.ai.services import notice_service as ns
from app.ai.services.notice_service import get_mock_notice_versions, get_mock_notices

NOTICES = get_mock_notices()
TITLES = [n["title"] for n in NOTICES]


class StubJev:
    """질문 tag 마다 answers[tag] 를 답한다. 부른 횟수를 tag 별로 센다."""
    def __init__(self, **answers):
        self.answers, self.calls = answers, []

    def invoke(self, request):
        (tag, _), = request["questions"].items()
        self.calls.append(tag)
        choice = self.answers[tag]
        return SimpleNamespace(choices={tag: SimpleNamespace(choice=choice, confidence=1.0, probabilities={})})


class StubLLM:
    """results 를 차례로 돌려준다. 남은 결과가 없는데 부르면 '부르면 안 된다' 는 뜻이다."""
    def __init__(self, name):
        self.name, self.results, self.calls, self.prompts = name, [], 0, []

    def invoke(self, messages):
        self.calls += 1
        self.prompts.append("\n".join(m["content"] for m in messages))
        if not self.results:
            raise AssertionError(f"{self.name} 을 부르면 안 된다")
        return self.results.pop(0)


@pytest.fixture
def kiosk(monkeypatch):
    s = SimpleNamespace(
        jev=StubJev(route="village_info"), followup=StubJev(followup="other"), parser=StubLLM("공지 검색 조건 LLM"), rag=StubLLM("RAG LLM"), chat=StubLLM("일상대화 LLM"),
        fetch_all=0, thread=f"notice-{uuid.uuid4().hex[:8]}",
    )

    def fetch_list(session_id=None, session_token=None, fetch_all=False):
        s.fetch_all += fetch_all
        return [dict(n) for n in NOTICES]

    monkeypatch.setattr(sv, "supervisor_classifier", s.jev)
    monkeypatch.setattr(nq, "notice_query_model", s.parser)
    monkeypatch.setattr(nq, "notice_followup_classifier", s.followup)
    monkeypatch.setattr(nt, "model", s.rag)
    monkeypatch.setattr(cm, "model", s.chat)
    monkeypatch.setattr(nt, "fetch_notice_list", fetch_list)
    monkeypatch.setattr(nt, "fetch_notice_detail", lambda notice_id, *a, **k: get_mock_notice_versions(notice_id))
    # [백엔드 수정] 261013 — load_notice_list 등이 notice_service.py로 옮겨가면서, 그 안에서 부르는
    # fetch_notice_list도 notice_service 쪽에서 patch해야 한다(nt.fetch_notice_list만 바꾸면 notice_service
    # 내부 호출에는 적용 안 됨 — 모듈이 각자 들고 있는 이름이라 따로 바꿔줘야 한다).
    monkeypatch.setattr(ns, "fetch_notice_list", fetch_list)
    monkeypatch.setattr(ns, "fetch_notice_detail", lambda notice_id, *a, **k: get_mock_notice_versions(notice_id))
    # [AI 추가] 261116 통합 검색(browse_news_search)이 복지도 찾는다 -> 서버 없이: welfare fixture(모의 복지)를 켠 테스트만 복지 결과가 있다
    real_welfare = ns.fetch_welfare_programs
    monkeypatch.setattr(nt, "fetch_welfare_programs",
                        lambda *a, **k: real_welfare(*a, **k) if ns.settings.use_mock else (None if k.get("program_id") else []))

    def say(text, parsed=None, route="village_info", followup="other", screen_context=None):  # [AI 수정] 261029
        s.jev.answers["route"], s.followup.answers["followup"] = route, followup
        s.parser.results = [parsed] if parsed else []  # 규칙으로 처리되면 쓰이지 않고 버려진다
        s.parser.calls = s.rag.calls = 0
        s.followup.calls = []
        return graph.app.invoke(
            {"input_mode": "TEXT", "user_message": text, "response": "", "screen_context": screen_context},  # [AI 수정] 261029
            config={"configurable": {"thread_id": s.thread}},
        )
    s.say = say
    return s


def shown(out) -> list[dict]:
    return out["notice_context"]["items"]


def news_texts(out) -> list[str]:  # 통합 검색 결과(공지·복지)의 본문 [AI 추가] 261119
    return [nt.welfare_text(i["data"]) if i["type"] not in ("LOCAL_GOV", "VILLAGE_HEAD") else notice_text(i["data"])
            for i in out["notice_context"]["news_items"]]


def assert_no_catalog(prompt: str):  # 공지 목록을 LLM 에 보내지 않는다
    assert not any(title in prompt for title in TITLES)
    assert len(prompt) < 6000


# 1
def test_plain_list_no_llm(kiosk):
    out = kiosk.say("공지 알려줘")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "OPEN_NOTICE_LIST"
    assert out["response"].startswith("현재 등록된 마을 소식이에요.")


# 2
def test_recent_three_no_llm(kiosk):
    out = kiosk.say("최근 공지 3개 보여줘")
    assert kiosk.parser.calls == 0 and kiosk.fetch_all == 0
    latest = sorted(NOTICES, key=lambda n: n["publishStart"], reverse=True)[:3]
    assert [n["noticeId"] for n in shown(out)] == [n["noticeId"] for n in latest]
    assert "3개" in out["response"]


# 3
def test_free_keyword_browse_llm_once_python_search(kiosk):  # [AI 수정] 261119 검색어는 LLM 이 한 번 뽑고, 찾기는 Python
    out = kiosk.say("지원금 관련 소식 보여줘", Q(include_keywords=["지원금"]))
    assert kiosk.parser.calls == 1 and kiosk.rag.calls == 0
    assert_no_catalog(kiosk.parser.prompts[-1])  # 공지 목록은 LLM 에 보내지 않는다
    # [AI 수정] 261119 분류 없는 검색어 검색은 통합 검색(261116) -> 결과는 news_items
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_keywords"] == ["지원금"]
    texts = news_texts(out)
    assert texts and all("지원금" in t for t in texts)
    assert not any("독감" in t or "노동인권" in t for t in texts)
    assert out["response"].startswith("지원금 조건에 맞는")
    assert "notice_context" in out and "query" not in out["notice_context"]  # 이번 턴 값은 남지 않는다


# 4
def test_rare_keyword_browse(kiosk):
    out = kiosk.say("보청기 관련 공지 찾아줘", Q(include_keywords=["보청기"]))
    assert kiosk.parser.calls == 1  # [AI 수정] 261119 검색어는 LLM 이 뽑는다
    # [AI 수정] 261116 분류 없는 검색어 검색은 통합 검색 -> 1건이어도 바로 열지 않고 목록으로
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and [i["id"] for i in out["searched_items"]] == ["n_009"]


# 5
def test_include_exclude(kiosk):
    # [백엔드 수정] 261029 — 복지는 이제 공지가 아니라 welfare-programs를 보므로(아래 4종 묶음
    # 검색 테스트와 같은 이유), 공지 검색이 그대로인 BUS 분류로 바꿔서 같은 패턴(조건+제외)을 본다.
    out = kiosk.say("농사 공지 말고 버스 공지", Q(category="BUS", exclude_keywords=["농사"]))
    assert kiosk.parser.calls == 1  # "X 말고 Y" 도 LLM 이 읽는다 [AI 수정] 261119
    assert shown(out) and all(n["category"] == "버스 시간" and "농사" not in notice_text(n) for n in shown(out))

    out = kiosk.say("복지 말고 농업만", Q(include_keywords=["농업"], exclude_keywords=["복지"]))
    assert kiosk.parser.calls == 1
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT"  # [AI 수정] 261119 분류 없는 검색어 -> 통합 검색
    texts = news_texts(out)
    assert texts and all("복지" not in t and "농업" in t for t in texts)
    assert "복지 제외" in out["response"]


# 6
def test_reference_with_many_candidates_asks_and_number_picks(kiosk):
    kiosk.say("지원금 관련 소식 보여줘", Q(include_keywords=["지원금"]))
    out = kiosk.say("그 지원금 알려줘", Q(intent="REFERENCE", include_keywords=["지원금"]))
    assert kiosk.parser.calls == 1 and kiosk.rag.calls == 0  # "지시어 + 명사" 도 LLM 이 읽는다 [AI 수정] 261119
    assert out["action"] == "ASK_NOTICE_SELECTION"  # 임의로 고르지 않는다
    assert out["response"].startswith("지원금 관련 소식이 여러 개 있어요.")
    assert out["response"].endswith("번호로 알려주세요.")
    candidates = shown(out)
    assert len(candidates) > 1

    out = kiosk.say("2번")  # 후보 목록 기준 번호, LLM 없이
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER"
    assert out["current_notice_id"] == candidates[1]["noticeId"]


def test_reference_with_one_candidate_selects(kiosk):
    kiosk.say("복지 공지 보여줘")  # 규칙 (LLM 0회)
    out = kiosk.say("보청기 관련 공지 찾아줘", Q(include_keywords=["보청기"]))
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT"  # [AI 수정] 261116 통합 검색은 1건이어도 목록으로 보여 준다
    target = out["searched_items"][0]["id"]
    out = kiosk.say("아까 보청기 거", Q(intent="REFERENCE", include_keywords=["보청기"]))
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == target
    assert kiosk.rag.calls == 0


def test_reference_not_in_shown_list(kiosk):
    kiosk.say("이장님 공지 보여줘")
    out = kiosk.say("그 보청기 거 알려줘", Q(intent="REFERENCE", include_keywords=["보청기"]))
    assert kiosk.parser.calls == 1  # 보여준 목록에 없으면 받아 둔 목록에서 찾는다 [AI 수정] 261119 검색어는 LLM 이
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == "n_009"

    out = kiosk.say("그 우주선 거 알려줘", Q(intent="REFERENCE", include_keywords=["우주선"]))
    # 어디에도 없으면 전체 검색 결과로 답한다 [AI 수정] 261119 통합 검색(261116) 0건
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_items"] == [] and kiosk.fetch_all
    assert out["response"].startswith("우주선 조건에 맞는 소식이 없어요.")


# 7
def test_ordinal_no_llm(kiosk):
    first = shown(kiosk.say("이장님 공지 보여줘"))[0]
    out = kiosk.say("첫 번째 거")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER"
    assert out["current_notice_id"] == first["noticeId"]
    assert out["current_notice_version_no"] == first["versionNo"]


# 8 [AI 수정] 261125 상세 항목 질문도 규칙으로 「신청 마감: 값」을 읽지 않고 공지 상세를 근거로 RAG 가 답한다
def test_field_question_answers_with_rag(kiosk):
    notice_id = next(n["noticeId"] for n in NOTICES  # 마감일 값이 실제로 적힌 공지
                     if (get_mock_notice_versions(n["noticeId"])["applicationDeadline"] or "")[:1].isdigit())
    kiosk.say("공지 보여줘")
    kiosk.rag.results.append(SimpleNamespace(content="10월 10일까지 신청하시면 돼요."))
    out = graph.app.invoke(  # 그 공지를 고른 상태로 만든다
        {"user_message": "언제까지 신청해야 돼?", "current_notice_id": notice_id, "response": ""},
        config={"configurable": {"thread_id": kiosk.thread}},
    )
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 1  # 질문 분석은 여전히 규칙(LLM 0회), 답만 RAG 1회
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == notice_id
    assert out["response"] == "10월 10일까지 신청하시면 돼요."


# 9
def test_explain_uses_rag_once(kiosk):
    kiosk.say("이장님 공지 보여줘")
    kiosk.say("첫 번째 거")
    kiosk.rag.results.append(SimpleNamespace(content="쉬운 설명"))
    out = kiosk.say("쉽게 설명해줘")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 1
    assert out["response"] == "쉬운 설명"


# 10
def test_vague_recommendation_goes_to_community_chat(kiosk):
    kiosk.chat.results.append(SimpleNamespace(content="어떤 걸 추천받고 싶으세요?"))
    out = kiosk.say("그냥 아무거나 추천해", route="other")
    assert out["action"] == "COMMUNITY_CHAT" and kiosk.parser.calls == 0
    assert "임의로 추천하지 않는다" in kiosk.chat.prompts[0]


# ── 규칙 파서 ──
@pytest.mark.parametrize("text, expected", [
    ("공지 알려줘", Q()),
    ("마을 소식 보여줘", Q()),
    ("새로 올라온 거 있어", Q(sort="LATEST")),
    ("최근 공지 3개 보여줘", Q(sort="LATEST", requested_limit=3)),
    ("복지 공지 다섯 개", Q(category="WELFARE", sort="LATEST", requested_limit=5)),
    ("군청에서 온 공지만 보여줘", Q(source="LOCAL_GOV")),
    ("이장님이 올린 복지 공지", Q(source="VILLAGE_HEAD", category="WELFARE")),
    ("행정복지센터 공지", Q(source="LOCAL_GOV")),
    ("첫 번째 거", Q(intent="REFERENCE", ordinal=1)),
    ("3번 공지 보여줘", Q(intent="REFERENCE", ordinal=3)),
    ("두번째 거 언제까지야", Q(intent="QUESTION", ordinal=2, field="applicationDeadline")),
])
def test_rules(text, expected):
    assert nq.parse_notice_rules(text, current_notice_id=None) == expected


@pytest.mark.parametrize("text, expected", [
    ("언제까지 신청해야 돼?", Q(intent="QUESTION", field="applicationDeadline")),
    ("언제 해?", Q(intent="QUESTION", field="eventDate")),
    ("어디서 해?", Q(intent="QUESTION", field="eventPlace")),
    ("누가 받아?", Q(intent="QUESTION", field="targetConditions")),
    ("준비물이 뭐야?", Q(intent="QUESTION", field="preparation")),
    ("얼마야?", Q(intent="QUESTION", field="cost")),
    ("신청 어떻게 해?", Q(intent="QUESTION", field="howToApply")),
    ("어디로 문의해?", Q(intent="QUESTION", field="contact")),
    ("주소만 다시 말해줘", Q(intent="QUESTION", field="eventPlace")),
    ("그 공지 언제까지야", Q(intent="QUESTION", field="applicationDeadline")),
    ("그거 다시 알려줘", Q(intent="REFERENCE")),
    ("저번 공지 다시 알려줘", Q(intent="REFERENCE", previous=True)),
    ("아까 그 공지 보여줘", Q(intent="REFERENCE", previous=True)),
    ("방금 그거 다시", Q(intent="REFERENCE")),
    ("쉽게 설명해줘", Q(intent="QUESTION")),
])
def test_rules_about_current_notice(text, expected):
    assert nq.parse_notice_rules(text, current_notice_id="n_009") == expected


@pytest.mark.parametrize("text", [  # 검색어가 있는 말은 규칙이 읽지 않는다 -> LLM [AI 수정] 261119 (7cbd9f7)
    "지원금 관련 소식 보여줘",
    "난방비 지원 공지 찾아줘",
    "보청기 공지 있어?",
    "농기계 지원 소식",
    "노인 교육 찾아줘",
    "주택 대출이자 지원 공지 찾아줘",
    "이장님 보청기 공지",
    "최근 지원금 공지 3개",
])
def test_keyword_sentences_go_to_llm(text):
    assert nq.parse_notice_rules(text, current_notice_id=None) is None


@pytest.mark.parametrize("text", [
    "10일부터 올라온 공지",       # 날짜 조건
    "지금 신청할 공지 보여줘",    # 꾸밈말 -> 문장
    "나 같은 노인이 받을 만한 지원 공지",
    "이건 진짜 군청 공지야",      # 표지 뒤에 모르는 말 -> 질문
    "온라인 주소 알려줘",         # 검색 표지 없음
    "이번 주 올라온 공지",       # 날짜 조건
    "군청이랑 이장님 공지",      # 출처가 둘
    "보청기 공지 언제까지야",    # 다른 공지를 이름으로 부름 -> 지금 보던 공지로 단정하지 않는다
    "그거 신청하고 싶어",         # 지시어 뒤가 명사가 아니다
    "농사 말고 이번 주 공지",     # 제외 + 날짜 -> LLM
])
def test_rules_leave_free_language_to_llm(text):
    assert nq.parse_notice_rules(text, current_notice_id="n_009") is None


def test_field_rules_need_current_notice():
    assert nq.parse_notice_rules("언제까지야?", current_notice_id=None) is None


@pytest.mark.parametrize("text", ["읽어줘", "다시 읽어줘.", "한 번 들려줘", "보여줘"])
def test_bare_verb_on_current_notice(text):  # 보던 공지가 있으면 동사만 한 말은 목록으로 단정하지 않는다 [AI 추가] 261029
    assert nq.parse_notice_rules(text, current_notice_id="n_009") is None

def test_list_word_on_current_notice():  # [AI 추가] 261029
    assert nq.parse_notice_rules("읽어줘", current_notice_id=None) == Q()  # 보던 공지가 없으면 예전처럼 목록
    assert nq.parse_notice_rules("공지 읽어줘", current_notice_id="n_009") == Q()
    assert nq.parse_notice_rules("이장님 공지", current_notice_id="n_009") == Q(source="VILLAGE_HEAD")

def test_bare_read_on_current_notice(kiosk):  # AI-032: 상세를 보다 "읽어줘" [AI 추가] 261029
    first = select_first_head_notice(kiosk)
    out = kiosk.say("읽어줘", followup="current_notice")
    assert kiosk.followup.calls == ["followup"] and kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == first["noticeId"]


# ── 출처 + 번호 ("지자체 공지에서 첫 번째") [AI 추가] 261029 ──
@pytest.mark.parametrize("text, expected", [
    ("지자체 공지에서 첫 번째 소식 보여줘", Q(intent="REFERENCE", ordinal=1, source="LOCAL_GOV")),
    ("이장님 공지 두 번째 거", Q(intent="REFERENCE", ordinal=2, source="VILLAGE_HEAD")),
    ("복지 공지 첫 번째 거", Q(intent="REFERENCE", ordinal=1, category="WELFARE")),  # [AI 수정] 261030 복지도 화면(W-01) 순서로
])
def test_group_ordinal_rules(text, expected):
    assert nq.parse_notice_rules(text, current_notice_id=None) == expected


@pytest.mark.parametrize("text", [
    "지자체 공지에서 첫 번째 소식 좀 보여달라고",  # 사전에 없는 말 -> LLM
    "버스 공지 첫 번째 거",                       # 화면 목록이 없는 분류
    "군청이랑 이장님 공지 첫 번째",               # 출처가 둘
])
def test_group_ordinal_rules_leave_to_llm(text):
    assert nq.parse_notice_rules(text, current_notice_id=None) is None


def screen_order(source: str) -> list[dict]:  # 화면(C-06·C-07)과 같은 순서: 받아 둔 목록 중 그 출처를 마감 임박순
    return search_notices(NOTICES, Q(source=source))


def test_group_ordinal_counts_in_screen_order_without_list_shown(kiosk):  # 터치로 화면을 열어 AI가 목록을 보여준 적이 없다
    out = kiosk.say("이장님 공지 두 번째 거")
    assert kiosk.parser.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == screen_order("VILLAGE_HEAD")[1]["noticeId"]


def test_group_ordinal_beyond_read_three(kiosk):  # 읽어 준 3건 밖(화면 2쪽)도 고른다
    kiosk.say("이장님 공지 보여줘")
    out = kiosk.say("이장님 공지 다섯 번째 거")
    assert out["current_notice_id"] == screen_order("VILLAGE_HEAD")[4]["noticeId"]


def test_group_ordinal_via_llm(kiosk):
    out = kiosk.say("지자체 공지에서 첫 번째 소식 좀 보여달라고",
                    parsed=Q(intent="REFERENCE", ordinal=1, source="LOCAL_GOV"))
    assert kiosk.parser.calls == 1
    assert out["current_notice_id"] == screen_order("LOCAL_GOV")[0]["noticeId"]


# ── 숫자 (번호·개수) [AI 추가] 261011 ──
@pytest.mark.parametrize("text, ordinal", [
    ("첫 번째 거", 1), ("두 번째 거", 2), ("둘째 거", 2), ("스무 번째 거", 20), ("스물한 번째 거", 21),
    ("서른 번째 거", 30), ("이십 번째 거", 20), ("이십삼 번째 거", 23), ("백 번째 거", 100),
    ("백이십삼 번째 거", 123), ("천 번째 거", 1000), ("20번째 거", 20), ("103번 공지", 103),
])
def test_ordinal_numbers(text, ordinal):
    assert nq.parse_notice_rules(text, current_notice_id=None) == Q(intent="REFERENCE", ordinal=ordinal)


@pytest.mark.parametrize("text, limit", [
    ("세 개 보여줘", 3), ("열다섯 개 보여줘", 15),
    ("스무 개 보여줘", nq.NOTICE_SHOW_LIMIT), ("서른 건 보여줘", nq.NOTICE_SHOW_LIMIT), ("백 개 보여줘", nq.NOTICE_SHOW_LIMIT),
])
def test_count_numbers_clamped(text, limit):
    assert nq.parse_notice_rules(text, current_notice_id=None) == Q(sort="LATEST", requested_limit=limit)


@pytest.mark.parametrize("word, value", [
    ("하나", 1), ("마흔", 40), ("쉰", 50), ("예순", 60), ("일흔일곱", 77), ("여든", 80), ("아흔아홉", 99),
    ("서른두", 32), ("백스물한", 121), ("구십구", 99), ("이천십일", 2011),
    ("십백", None), ("백백", None), ("스물서른", None), ("두한", None), ("이십스물", None),
    ("삼", None),  # 한자어 한 글자만으로는 수로 보지 않는다 ("이건", "사건")
])
def test_normalize_korean_number(word, value):
    from app.ai.services.korean_number import normalize_korean_number
    assert normalize_korean_number(word) == value


@pytest.mark.parametrize("text", [
    "십백 번째 거", "스물서른 번째 거", "두한 번째 거", "0번째 거", "0개 보여줘",
    "이번 주 공지", "한번 보여줘", "이건 보여줘",  # "번"·"건" 앞 글자가 수처럼 보여도 번호·개수가 아니다
])
def test_unreadable_numbers_leave_to_llm(text):
    assert nq.parse_notice_rules(text, current_notice_id=None) is None


def test_unreadable_ordinal_falls_back_to_llm_once(kiosk):
    kiosk.say("이장님 공지 보여줘")
    out = kiosk.say("십백 번째 거", Q(intent="REFERENCE"))
    assert kiosk.parser.calls == 1
    assert out["action"] == "ASK_NOTICE_SELECTION"


def test_ordinal_out_of_range_fails_selection(kiosk):
    kiosk.say("이장님 공지 보여줘")
    out = kiosk.say("백 번째 거")
    assert kiosk.parser.calls == 0
    assert out["action"] == "NOTICE_NOT_IN_LIST" and out["response"] == nt.NOTICE_NOT_IN_LIST  # [AI 수정] 261116 화면 이동 없는 action


# ── 보던 공지에 대한 말: 규칙 목록에 없어도 Jev 로 (GPT 파서 없이) [AI 추가] 261011 ──
def select_first_head_notice(kiosk) -> dict:
    first = shown(kiosk.say("이장님 공지 보여줘"))[0]
    kiosk.say("첫 번째 거")
    return first


def test_unlisted_reference_to_current_uses_jev_only(kiosk):
    first = select_first_head_notice(kiosk)
    out = kiosk.say("예전에 본 거 다시 보여줘", followup="current_notice")
    assert kiosk.followup.calls == ["followup"]
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == first["noticeId"]


def test_unlisted_question_on_current_goes_straight_to_rag(kiosk):
    first = select_first_head_notice(kiosk)
    kiosk.rag.results.append(SimpleNamespace(content="RAG 답"))
    out = kiosk.say("이건 진짜 군청 공지야", followup="current_question")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 1  # 파서 + RAG 2회가 아니라 RAG 1회
    assert out["response"] == "RAG 답" and out["current_notice_id"] == first["noticeId"]


def test_other_notice_goes_to_parser_after_jev(kiosk):
    select_first_head_notice(kiosk)
    out = kiosk.say("나 같은 노인이 배울 만한 거 있어?", Q(include_keywords=["노인", "교육"]), followup="other")
    assert kiosk.followup.calls == ["followup"] and kiosk.parser.calls == 1
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT"  # [AI 수정] 261116 분류 없는 검색어 검색 -> 통합 검색


def test_keyword_search_while_viewing_goes_jev_then_parser(kiosk):  # [AI 수정] 261119 공지를 보던 중의 키워드 검색: Jev(다른 공지) -> LLM 1회
    select_first_head_notice(kiosk)
    out = kiosk.say("농기계 지원 소식", Q(include_keywords=["농기계"]), followup="other")
    assert kiosk.followup.calls == ["followup"] and kiosk.parser.calls == 1
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_keywords"] == ["농기계"]


def test_keyword_search_no_result_does_not_reread(kiosk):  # [AI 수정] 261119 LLM 이 뽑은 검색어로 0건이어도 다시 읽지 않는다
    out = kiosk.say("도깨비 잔치 공지 찾아줘", Q(include_keywords=["도깨비"]))
    assert kiosk.parser.calls == 1  # 두 번째로 부르면 StubLLM 이 AssertionError
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_items"] == []

    out = kiosk.say("도깨비 잔치 공지 찾아줘", Q())  # LLM 이 조건이 없다고 읽으면 전체 목록
    assert out["response"].startswith("현재 등록된 마을 소식이에요.")


def test_no_current_notice_skips_jev(kiosk):
    kiosk.say("지원금 관련 소식 보여줘", Q(include_keywords=["지원금"]))
    kiosk.say("그 지원금 알려줘", Q(intent="REFERENCE", include_keywords=["지원금"]))
    assert kiosk.followup.calls == []


# ── 최근에 본 공지 ("저번 공지") [AI 추가] 261011 ──
def view(kiosk, keyword) -> dict:  # 검색 -> 첫 번째 거 (그 공지를 본 상태)
    out = kiosk.say(f"{keyword} 공지 찾아줘", Q(include_keywords=[keyword]))
    if out.get("action") == "SHOW_NOTICE_ANSWER":  # [AI 수정] 261110 1건이면 검색만으로 바로 열린다
        return {"noticeId": out["current_notice_id"]}
    # [AI 수정] 261116 분류 없는 검색어 검색은 통합 검색 -> 목록은 news_items (1건이어도 목록), "첫 번째 거" 로 연다
    found = out["notice_context"]["news_items"][0]["data"] if out.get("action") == "OPEN_NEWS_SEARCH_RESULT" else shown(out)[0]
    kiosk.say("첫 번째 거")
    return found


def test_previous_with_two_viewed_asks_which(kiosk):  # 시나리오 005
    hearing = view(kiosk, "보청기")
    youth = view(kiosk, "청년")
    out = kiosk.say("저번 공지 다시 알려줘")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "ASK_NOTICE_SELECTION"
    assert out["response"].startswith("최근에 보신 소식이 여러 개 있어요.")
    assert [n["noticeId"] for n in shown(out)] == [youth["noticeId"], hearing["noticeId"]]  # 최근 것부터

    out = kiosk.say("2번")
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == hearing["noticeId"]


def test_previous_with_one_viewed_selects_it(kiosk):
    hearing = view(kiosk, "보청기")
    out = kiosk.say("저번 공지 다시 알려줘")
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == hearing["noticeId"]


def test_unlisted_previous_via_jev_asks_which(kiosk):
    view(kiosk, "보청기")
    view(kiosk, "청년")
    out = kiosk.say("이전에 본 소식 보여줘", followup="previous_notice")
    assert kiosk.followup.calls == ["followup"] and kiosk.parser.calls == 0
    assert out["action"] == "ASK_NOTICE_SELECTION"


def test_viewed_survives_new_list(kiosk):
    view(kiosk, "보청기")
    out = kiosk.say("공지 보여줘")
    assert out["notice_context"]["viewed"][0]["noticeId"] == "n_009"


# ── 게시 순서 이동 ("이전 공지", "두 개 전", "앞으로 2칸") [AI 추가] 261011 ──
ORDERED = sorted(NOTICES, key=lambda n: (str(n.get("publishStart") or ""), n["noticeId"]))  # 먼저 올라온 것부터


def select_notice(kiosk, notice_id: str):  # 그 공지를 고른 상태로 만든다
    kiosk.say("공지 보여줘")
    return graph.app.invoke(
        {"user_message": "그거 다시 알려줘", "current_notice_id": notice_id, "response": ""},
        config={"configurable": {"thread_id": kiosk.thread}},
    )


@pytest.mark.parametrize("text, step", [
    ("이전 공지", -1), ("다음 공지 보여줘", 1), ("이 공지 바로 전에 올라온 공지", -1), ("이전 게시 공지", -1),
    ("그 다음 거", 1), ("두 개 전 공지", -2), ("뒤로 세 번", -3), ("앞으로 2칸", 2), ("3개 뒤 공지", 3),
    ("앞에 올라온 공지", -1), ("뒤에 올라온 공지", 1), ("전 공지로 넘어가줘", -1),
])
def test_nav_rules(text, step):
    assert nq.parse_notice_rules(text, current_notice_id="n_009") == Q(intent="REFERENCE", step=step)


@pytest.mark.parametrize("text", ["전에 본 거", "앞에서 말한 금액 다시", "다음 주 공지", "이전에 본 소식"])
def test_nav_rules_do_not_steal(text):  # 방향어가 있어도 이동이 아닌 말
    q = nq.parse_notice_rules(text, current_notice_id="n_009")
    assert q is None or q.step is None


@pytest.mark.parametrize("text, step", [("이전 공지", -1), ("다음 공지", 1), ("두 개 전 공지", -2), ("앞으로 3칸", 3)])
def test_nav_moves_by_publish_order_without_llm(kiosk, text, step):
    i = len(ORDERED) // 2
    select_notice(kiosk, ORDERED[i]["noticeId"])
    out = kiosk.say(text)
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0 and kiosk.followup.calls == []
    assert out["action"] == "SHOW_NOTICE_ANSWER"
    assert out["current_notice_id"] == ORDERED[i + step]["noticeId"]
    assert out["response"].startswith(nt.nav_label(step))


def test_nav_edges(kiosk):
    select_notice(kiosk, ORDERED[0]["noticeId"])
    out = kiosk.say("이전 공지")
    # [AI 수정] 261125 보던 공지가 있으면 화면 이동 없는 action (전: ASK_NOTICE_SELECTION -> C-01)
    assert out["action"] == "NOTICE_NAV_EDGE" and out["response"] == nt.NAV_EDGE_MESSAGES["first"]
    assert out["current_notice_id"] == ORDERED[0]["noticeId"]  # 보던 공지는 그대로

    select_notice(kiosk, ORDERED[-1]["noticeId"])
    out = kiosk.say("다음 공지")
    assert out["action"] == "NOTICE_NAV_EDGE" and out["response"] == nt.NAV_EDGE_MESSAGES["last"]


def test_nav_without_current_notice(kiosk):
    kiosk.say("공지 보여줘")
    out = kiosk.say("다음 공지")
    assert out["action"] == "ASK_NOTICE_SELECTION" and out["response"] == nt.NAV_EDGE_MESSAGES["no_current"]


def test_unlisted_nav_via_jev_with_python_count(kiosk):  # 규칙에 없는 말: 방향은 Jev, 개수는 Python
    i = len(ORDERED) // 2
    select_notice(kiosk, ORDERED[i]["noticeId"])
    out = kiosk.say("이거보다 두 개 먼저 올라온 거", followup="older_notice")
    assert kiosk.followup.calls == ["followup"] and kiosk.parser.calls == 0
    assert out["current_notice_id"] == ORDERED[i - 2]["noticeId"]


# ── 4종: 묶음만 있는 검색 / 지시어 + 명사 / "X 말고 Y" / "공지 번호 이 번" [AI 추가] 261011 ──
@pytest.mark.parametrize("text, expected", [  # [AI 수정] 261119 규칙에 남은 것: 묶음만 있는 목록 "보여줘" / 말로 한 번호
    ("복지 공지 보여줘", Q(category="WELFARE")),
    ("이장님 공지 보여줘", Q(source="VILLAGE_HEAD")),
    ("공지 번호 이 번", Q(intent="REFERENCE", ordinal=2)),
    ("번호 삼 번 공지", Q(intent="REFERENCE", ordinal=3)),
])
def test_four_rules(text, expected):
    assert nq.parse_notice_rules(text, current_notice_id=None) == expected


@pytest.mark.parametrize("text", [  # [AI 수정] 261119 (7cbd9f7) "찾아줘" 요청·지시어 + 명사·"X 말고 Y" 는 LLM 이 읽는다
    "복지 공지 찾아줘", "이장님 공지 찾아줘", "공지 찾아줘",
    "그 지원금 알려줘", "아까 보청기 거", "그 행사",
    "농사 지원 말고 복지 지원", "복지 말고 농업만", "복지말고 농업 공지 보여줘",
])
def test_four_sentences_go_to_llm(text):
    assert nq.parse_notice_rules(text, current_notice_id=None) is None


def test_four_group_search(kiosk):  # 078-1
    # [백엔드 수정] 261029 — 복지는 이제 공지 검색이 아니라 welfare-programs를 보므로(아래
    # test_welfare_browse_uses_welfare_programs_api 참고), 공지 검색이 그대로인 BUS로 바꿔서 본다.
    out = kiosk.say("버스 공지 보여줘")  # 묶음만 있는 목록 요청은 규칙으로
    assert kiosk.parser.calls == 0
    assert out["response"].startswith("버스 시간 조건에 맞는") and all(n["category"] == "버스 시간" for n in shown(out))

    out = kiosk.say("버스 공지 찾아줘", Q(category="BUS"))  # [AI 수정] 261119 "찾아줘" 는 LLM 이 한 번 읽는다
    assert kiosk.parser.calls == 1
    assert out["response"].startswith("버스 시간 조건에 맞는") and all(n["category"] == "버스 시간" for n in shown(out))


# [백엔드 추가] 261029 — 복지는 공지가 아니라 복지 정보 API(/api/welfare-programs, 화면 W-01과 같은 데이터)를 본다.
def test_welfare_browse_uses_welfare_programs_api(kiosk, monkeypatch):
    calls = []

    def fetch_welfare(session_id=None, session_token=None, **kwargs):  # [AI 수정] 261119 fetch_all 도 받는다 (LLM 경로)
        calls.append((session_id, session_token))
        return [{"programId": "wp_1", "title": "보청기 지원", "summary": "청력 지원 사업"}]

    monkeypatch.setattr(nt, "fetch_welfare_programs", fetch_welfare)
    out = kiosk.say("복지 공지 찾아줘", Q(category="WELFARE"))
    assert kiosk.parser.calls == 1  # [AI 수정] 261119 "찾아줘" 는 LLM 이 읽는다 (묶음만 있는 "보여줘" 는 규칙)
    assert calls  # 공지 API가 아니라 복지 정보 API를 불렀다
    assert out["action"] == "OPEN_WELFARE_NOTICE_LIST"
    assert "보청기 지원" in out["response"]


def test_four_reference_keyword_with_current_notice(kiosk):  # [AI 수정] 261119 공지를 보던 중 "그 지원금": Jev(다른 공지) -> LLM 1회
    kiosk.say("지원금 관련 소식 보여줘", Q(include_keywords=["지원금"]))
    kiosk.say("첫 번째 거")
    out = kiosk.say("그 지원금 알려줘", Q(intent="REFERENCE", include_keywords=["지원금"]), followup="other")
    assert kiosk.parser.calls == 1 and kiosk.followup.calls == ["followup"]
    assert out["action"] == "ASK_NOTICE_SELECTION"


def test_four_spoken_number_no_llm(kiosk):  # 077-2
    items = shown(kiosk.say("마을 공지 보여줘"))
    out = kiosk.say("공지 번호 이 번")
    assert kiosk.parser.calls == 0
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == items[1]["noticeId"]


@pytest.mark.parametrize("text", ["이번 주 공지", "한번 보여줘", "그거 신청하고 싶어", "둘 다 신청하면 돼"])
def test_four_rules_do_not_steal(text):
    q = nq.parse_notice_rules(text, current_notice_id=None)
    assert q is None or (q.ordinal is None and not q.include_keywords)


# ── 공지 요청이 아닌 말 ("내가 말 안 했어") — 상태를 그대로 두고 다시 묻는다 [AI 추가] 261011 ──
def test_unclear_keeps_state_and_asks_again(kiosk):
    # [백엔드 수정] 261029 — 복지는 이제 공지 목록이 아니라서(번호로 이어 고르는 걸 지금 지원하지
    # 않음) LOCAL로 바꿔서 같은 패턴(목록 유지·다시 묻기·번호 선택)을 본다. (BUS는 모의 자료가 1건뿐)
    items = shown(kiosk.say("지역소식 보여줘"))  # [AI 수정] 261119 "찾아줘" 는 LLM 으로 가므로 규칙으로 읽히는 "보여줘" 로
    out = kiosk.say("내가 말 안 했어", Q(intent="UNCLEAR"))
    assert kiosk.parser.calls == 1 and kiosk.rag.calls == 0
    assert out["action"] == "NOTICE_UNCLEAR" and out["response"] == nt.NOTICE_UNCLEAR_MESSAGE  # [AI 수정] 261125 화면 이동 없는 action (전: ASK_NOTICE_SELECTION -> C-01)
    assert shown(out) == items  # 보여준 목록은 그대로

    out = kiosk.say("2번")  # 이어서 번호는 그 목록 기준
    assert out["current_notice_id"] == items[1]["noticeId"]


# ── 화면에 띄운 공지 (프론트가 screen·focus_record_id 를 보냄) [AI 추가] 261029 ──
def on_screen(notice: dict, screen: str = "C-02") -> dict:
    return {"screen": screen, "record_id": notice["noticeId"], "version_no": notice["versionNo"]}


@pytest.mark.parametrize("route", ["followup", "village_info"])  # followup: 후속 발화, village_info: 기능 전환 초기화를 거친다
def test_touch_opened_notice_is_read(kiosk, route):  # AI-032: 터치로 연 상세에서 "이거 읽어줘"
    notice = NOTICES[-1]
    out = kiosk.say("이거 읽어줘", route=route, followup="current_notice", screen_context=on_screen(notice))
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == notice["noticeId"]
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0


def test_screen_notice_overrides_voice_selected(kiosk):  # 음성으로 고른 뒤 터치로 다른 공지를 열면 화면 쪽
    select_first_head_notice(kiosk)
    other = NOTICES[-1]
    out = kiosk.say("읽어줘", route="followup", followup="current_notice", screen_context=on_screen(other))
    assert out["current_notice_id"] == other["noticeId"]


def test_followup_outside_any_feature_changes_nothing(kiosk):  # 어느 기능에도 속하지 않은 화면에서 "첫 번째 거" [AI 추가] 261029
    out = kiosk.say("첫 번째 거", route="followup")
    assert out["response"] == "어떤 것을 말씀하시는지 먼저 메뉴를 골라 주세요." and out.get("action") is None
    assert kiosk.chat.calls == 0 and kiosk.parser.calls == 0  # 일상대화 LLM 도, 공지 파서도 부르지 않는다


def test_small_talk_on_notice_screen_stays_small_talk(kiosk):  # 공지 화면이어도 일상 대화는 일상 대화 [AI 추가] 261029
    kiosk.chat.results.append(SimpleNamespace(content="네, 날씨가 좋네요."))
    out = kiosk.say("오늘 날씨 좋네", route="other", screen_context=on_screen(NOTICES[-1]))
    assert kiosk.chat.calls == 1 and out["response"] == "네, 날씨가 좋네요."


@pytest.mark.parametrize("screen_context", [
    None,                                             # 안 보냄
    {"screen": "C-06", "record_id": None, "version_no": None},  # 목록 화면
    {"screen": "E-07", "record_id": "help-1", "version_no": None},  # 다른 기능 화면
    {"screen": "C-02", "record_id": None, "version_no": None},   # 공지 ID 없음
])
def test_notice_on_screen_only_for_notice_detail(screen_context):
    assert ns.notice_on_screen({"screen_context": screen_context}) == {}


def test_notice_on_screen_reads_detail():
    assert ns.notice_on_screen({"screen_context": {"screen": "C-03", "record_id": "n_1", "version_no": 2}}) == {
        "current_notice_id": "n_1", "current_notice_version_no": 2}


# ── 복지 번호 고르기 (복지 API, 화면 W-01 과 같은 마감 임박순) [AI 추가] 261030 ──
@pytest.fixture
def welfare(monkeypatch):  # 복지 API 대신 모의 복지 자료 (fetch_welfare_programs 의 모의 데이터 분기)
    monkeypatch.setattr(ns.settings, "use_mock", True)
    return [p["programId"] for p in deadline_first(ns.fetch_welfare_programs())]  # 화면 순서


def test_welfare_list_in_screen_order(kiosk, welfare):  # 마감이 가까운 순, 마감 없는 사업은 맨 뒤
    out = kiosk.say("복지 공지 보여줘")
    assert [p["programId"] for p in out["notice_context"]["welfare_items"]] == welfare
    assert welfare == ["wp_mock3", "wp_mock1", "wp_mock2"]


def test_welfare_number_after_list(kiosk, welfare):  # 복지 목록 뒤 "1번 자세히"
    kiosk.say("복지 공지 보여줘")
    out = kiosk.say("1번 자세히")
    assert kiosk.parser.calls == 0 and kiosk.rag.calls == 0
    assert out["action"] == "SHOW_WELFARE_ANSWER" and out["current_welfare_program_id"] == welfare[0]
    assert "군청 주민복지과에 신청합니다." in out["response"]  # 상세(신청 방법)까지 읽는다

    out = kiosk.say("두 번째 거")  # 이어서 번호는 같은 복지 목록 기준
    assert out["current_welfare_program_id"] == welfare[1]


def test_welfare_number_without_list(kiosk, welfare):  # 터치로 W-01 을 열어 AI가 목록을 보여준 적이 없다
    out = kiosk.say("복지 공지 첫 번째 거")
    assert kiosk.parser.calls == 0
    assert out["action"] == "SHOW_WELFARE_ANSWER" and out["current_welfare_program_id"] == welfare[0]


def test_welfare_number_out_of_range(kiosk, welfare):
    kiosk.say("복지 공지 보여줘")
    out = kiosk.say("9번")
    assert out["action"] == "WELFARE_NOT_IN_LIST" and out["response"] == nt.WELFARE_NOT_IN_LIST  # [AI 수정] 261116 화면 이동 없는 action


def test_notice_list_after_welfare_list_takes_numbers(kiosk, welfare):  # 복지 목록 뒤에 공지 목록을 보면 번호는 공지 기준
    kiosk.say("복지 공지 보여줘")
    items = shown(kiosk.say("이장님 공지 보여줘"))
    out = kiosk.say("첫 번째 거")
    assert out["action"] == "SHOW_NOTICE_ANSWER" and out["current_notice_id"] == items[0]["noticeId"]


# ── 통합 검색 (FE-F09 (가)안): 지자체 -> 마을이장 -> 복지 한 목록, 화면 번호 = 전체 번호 [AI 추가] 261116 ──
# 모의 자료에서 "어르신": 지자체 공지 15건 · 마을이장 공지 1건 · 복지 3건 -> 19건 (한 쪽 3건, 7쪽)
ELDER = Q(include_keywords=["어르신"])


def news_search(kiosk):  # 공지 메인에서 "어르신 관련 소식 찾아줘" -> (응답, 기대하는 통합 목록 ID)
    found = search_notices(NOTICES, ELDER)
    expected = [n["noticeId"] for src in nt.NEWS_GROUPS[:2] for n in found if n["noticeSource"] == src]
    expected += [p["programId"] for p in deadline_first(ns.fetch_welfare_programs()) if "어르신" in nt.welfare_text(p)]
    return kiosk.say("어르신 관련 소식 찾아줘", ELDER), expected


def c08(out, page):  # 통합 결과 화면(C-08) 그 쪽(0부터)을 보고 있는 화면 정보
    items = out["searched_items"]
    on_page = items[page * 3:page * 3 + 3]
    return {"screen": "C-08", "page": page, "page_count": -(-len(items) // 3),
            "visible_ids": [i["id"] for i in on_page],
            "visible_items": [{"no": page * 3 + k + 1, **i} for k, i in enumerate(on_page)]}


def test_news_search_merges_groups_in_order(kiosk, welfare):
    out, expected = news_search(kiosk)
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out.get("searched_ids") is None  # 통합 결과는 searched_items 로만
    assert out["searched_keywords"] == ["어르신"]
    assert [i["id"] for i in out["searched_items"]] == expected  # 분류 안 순서는 한 분류 검색과 같다
    types = [i["type"] for i in out["searched_items"]]
    assert types == sorted(types, key=nt.NEWS_GROUPS.index) and set(types) == set(nt.NEWS_GROUPS)
    assert "[마을이장 공지]" in out["response"] and "[복지 소식]" in out["response"]  # 화면·자막에는 분류 제목 + 전체 목록
    # 소리로는 첫 문장 + 1쪽(1~3번)만: 1쪽은 모두 지자체 공지
    assert out["speech"][0] == "어르신 조건에 맞는 소식이 모두 19건이에요."
    assert out["speech"][1].startswith("지자체 공지 1번 ") and ", 3번 " in out["speech"][1]
    assert len(out["speech"]) == 3 and out["speech"][-1] == "궁금한 소식을 번호로 말씀해 주세요."


def test_news_search_zero_and_one_result(kiosk):
    out = kiosk.say("우주선 소식 찾아줘", Q(include_keywords=["우주선"]))
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_items"] == []  # 0건은 null 이 아니라 []
    out = kiosk.say("보청기 소식 찾아줘", Q(include_keywords=["보청기"]))  # 공지 1건 -> 바로 열지 않고 목록
    assert out["action"] == "OPEN_NEWS_SEARCH_RESULT" and out["searched_items"] == [{"type": "LOCAL_GOV", "id": "n_009"}]


def test_news_search_number_is_whole_list_number(kiosk, welfare):  # 쪽이 바뀌어도 화면에 적힌 전체 번호로 센다
    out, expected = news_search(kiosk)
    page6 = c08(out, 5)  # 6쪽: 16번(마을이장) · 17번 · 18번(복지)
    picked = kiosk.say("17번", screen_context=page6)
    assert picked["action"] == "SHOW_WELFARE_ANSWER" and picked["current_welfare_program_id"] == expected[16]
    picked = kiosk.say("16번", screen_context=page6)
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == expected[15]
    picked = kiosk.say("두 번째 거", screen_context=page6)  # 6쪽의 두 번째가 아니라 화면의 2번
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == expected[1]
    assert kiosk.rag.calls == 0


def test_news_search_number_follows_screen_when_different(kiosk, welfare):  # 기억한 17번과 화면의 17번이 다르면 화면을 따른다
    out, expected = news_search(kiosk)
    screen = {"screen": "C-08", "page": 5, "page_count": 7, "visible_ids": [expected[0]],
              "visible_items": [{"no": 17, "type": "LOCAL_GOV", "id": expected[0]}]}
    picked = kiosk.say("17번", screen_context=screen)
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == expected[0]


def test_news_search_kept_after_voice_go_back(kiosk, welfare):  # 상세를 열었다 말로 "뒤로 가" -> 같은 통합 목록 기준
    out, expected = news_search(kiosk)
    kiosk.say("17번", screen_context=c08(out, 5))  # 복지 상세(W-02)
    back = kiosk.say("뒤로 가", route="go_back", screen_context={"screen": "W-02"})
    assert back["kiosk_command"] == "GO_BACK"
    picked = kiosk.say("5번", screen_context=c08(out, 5))  # 돌아온 6쪽에서 다른 쪽의 번호
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == expected[4]

    kiosk.say("처음으로", route="go_home")  # 처음으로는 통합 목록도 비운다
    assert "news_items" not in (kiosk.say("뒤로 가", route="go_back")["notice_context"] or {})


def test_group_search_kept_after_voice_go_back(kiosk):  # [AI 추가] 261118 한 분류 공지 검색(C-08)에서 상세를 열었다 말로 "뒤로 가" -> 같은 검색 목록 기준
    query = Q(source="LOCAL_GOV", include_keywords=["어르신"])
    out = kiosk.say("지자체 공지 중 어르신 관련 소식 찾아줘", query)
    searched = out["searched_ids"]
    assert searched == [n["noticeId"] for n in search_notices(NOTICES, query)][:len(searched)] and len(searched) > 4
    assert out.get("searched_items") is None  # 통합 검색이 아니라 한 분류 검색

    def on_c08(page):  # 한 분류 검색 결과 화면(C-08) 그 쪽(0부터). 번호는 쪽마다 1부터
        return {"screen": "C-08", "page": page, "page_count": -(-len(searched) // 3),
                "visible_ids": searched[page * 3:page * 3 + 3]}

    picked = kiosk.say("첫 번째 거", screen_context=on_c08(0))  # 상세(C-02)
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == searched[0]
    back = kiosk.say("뒤로 가", route="go_back", screen_context={"screen": "C-02", "record_id": searched[0]})
    assert back["kiosk_command"] == "GO_BACK"
    assert back["notice_context"]["searched"] and [n["noticeId"] for n in back["notice_context"]["items"]] == searched

    picked = kiosk.say("두 번째 거", screen_context=on_c08(1))  # 돌아온 C-08 2쪽의 두 번째 = 검색 목록 5번째
    assert picked["action"] == "SHOW_NOTICE_ANSWER" and picked["current_notice_id"] == searched[4]
    assert kiosk.rag.calls == 0

    kiosk.say("처음으로", route="go_home")  # 처음으로는 검색 목록도 비운다
    assert "searched" not in (kiosk.say("뒤로 가", route="go_back")["notice_context"] or {})


def test_news_search_number_out_of_list(kiosk, welfare):  # 목록 밖 번호 -> 공용 ITEM_NOT_IN_LIST (화면 이동 없음)
    out, _ = news_search(kiosk)
    picked = kiosk.say("30번", screen_context=c08(out, 0))
    assert picked["action"] == "ITEM_NOT_IN_LIST" and picked["response"] == nt.NOTICE_NOT_IN_LIST


def test_news_search_dropped_after_moving_to_group_screen(kiosk, welfare):  # 지자체 공지 화면(C-06)으로 옮기면 그 화면 기준
    out, expected = news_search(kiosk)
    local = search_notices(NOTICES, Q(source="LOCAL_GOV"))
    picked = kiosk.say("첫 번째 거", screen_context={"screen": "C-06"})
    assert picked["current_notice_id"] == local[0]["noticeId"]
    assert "news_items" not in picked["notice_context"]


def test_news_search_page_turn_reads_same_numbers(kiosk, welfare):  # "다음 쪽" -> 넘긴 쪽 항목을 화면 번호로 읽는다
    out, _ = news_search(kiosk)
    turned = kiosk.say("다음 장으로", route="next_page", screen_context=c08(out, 4))  # 5쪽 -> 6쪽 (16~18번)
    assert turned["kiosk_command"] == "NEXT_PAGE"
    assert turned["speech"][0] == "다음 장으로 갈게요."
    assert turned["speech"][1].startswith("마을이장 공지 16번 ")
    assert turned["speech"][2].startswith("복지 소식 17번 ") and ", 18번 " in turned["speech"][2]
