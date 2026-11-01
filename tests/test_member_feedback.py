"""이용 후기 분기 — 긍정·부정·중립·혼합 평가를 말한 대로 받는지. [AI 추가] 261031

서버·DB 없이 실제 LangGraph 를 돌린다. Jev·GPT·후기 API 는 가짜로 바꾼다:
  docker compose exec api python -m pytest tests/test_member_feedback.py

분류값은 테스트가 정하므로 여기서는 분기·발화 보존·저장·완료 안내만 검증한다.
실제 분류기가 "편했어요"를 positive 로 고르는지는 실제 환경 재시험에서 따로 확인한다.
"""
import uuid
from types import SimpleNamespace

import pytest

from app.ai import graph
from app.ai.nodes import member_request as mr
from app.ai.nodes import supervisor as sv
from app.ai.services.backend_client import BackendUserError

MEMBER = "member-1"
PROBLEM_QUESTION = "사람이 안 왔는지"  # 말하지 않은 문제를 전제하는 옛 질문
NEUTRAL_QUESTION = "어떤 점이 좋거나 불편하셨나요?"
NEGATIVE_QUESTION = "어떤 점이 불편하셨나요?"
POSITIVE_QUESTION = "어떤 점이 좋으셨나요?"
DETAIL_QUESTION = "어떤 일이 있었는지 자세히"
BACKEND_DONE = "이장님께 전해 드릴게요. 마을에서 함께 살펴볼게요."


class StubJev:
    """TypeSafeClassifier 대신. 한 요청의 여러 질문에 답한다. 답이 없는 질문은 부르면 안 된다는 뜻이다."""
    def __init__(self, **answers):
        self.answers = answers
        self.calls: list[str] = []
        self.states: list[dict] = []

    def invoke(self, request):
        choices = {}
        self.states.append(request["state"])
        for tag in request["questions"]:
            self.calls.append(tag)
            if tag not in self.answers:
                raise AssertionError(f"Jev '{tag}' 를 부르면 안 된다")
            choices[tag] = SimpleNamespace(choice=self.answers[tag], confidence=1.0, probabilities={})
        return SimpleNamespace(choices=choices)


class StubSummary:
    """요약 GPT 대신. results 를 차례로 돌려주고, 없으면 부르면 안 된다는 뜻이다."""
    def __init__(self):
        self.results: list = []
        self.humans: list[str] = []

    def invoke(self, messages):
        self.humans.append(messages[-1].content)
        if not self.results:
            raise AssertionError("요약 GPT 를 부르면 안 된다")
        return self.results.pop(0)


def summary(text, category="other", sentiment=None, status="OK"):
    return mr.FeedbackSummary(
        status=status, service_type="help", category=category, summary_text=text, sentiment=sentiment,
    )


@pytest.fixture
def kiosk(monkeypatch):
    s = SimpleNamespace(
        jev=StubJev(),
        summary=StubSummary(),
        sent=[],
        fail_on=None,
        thread=f"feedback-{uuid.uuid4().hex[:8]}",
    )

    def fake_send(feedback, mode):
        s.sent.append((mode, dict(feedback)))
        if s.fail_on == mode:
            raise BackendUserError("지금은 전하지 못했어요. 조금 뒤 다시 말씀해 주세요.")
        if mode == "preview":
            return {"confirm": {"sentences": ["이 내용으로 전달할까요?"]}}
        return {"sentences": [BACKEND_DONE]}

    monkeypatch.setattr(sv, "supervisor_classifier", StubJev(route="member_request"))
    monkeypatch.setattr(mr, "member_request_classifier", s.jev)
    monkeypatch.setattr(mr, "feedback_summary_model", s.summary)
    monkeypatch.setattr(mr, "send_member_feedback", fake_send)
    monkeypatch.setattr(mr, "fetch_feedback_help_candidates", lambda member_id: [])

    def say(text, member=MEMBER, **answers):
        s.jev.answers = answers
        s.jev.calls.clear()
        s.jev.states.clear()
        return graph.app.invoke(
            {"input_mode": "TEXT", "user_message": text, "member_id": member, "session_token": "token", "response": ""},
            config={"configurable": {"thread_id": s.thread}},
        )

    def start(text, sentiment, category, service_type="help"):  # 첫 발화: 후기 의도·서비스·평가·문제 종류를 한 턴에 분류
        return say(text, route="FEEDBACK", service_type=service_type, sentiment=sentiment, category=category)

    s.say, s.start = say, start
    s.modes = lambda: [mode for mode, _ in s.sent]
    return s


# A. 재시험 시나리오
@pytest.mark.parametrize("text", ["품앗이 신청이 편했어요.", "품앗이신청이편했어요."])
def test_positive_goes_to_summary_without_problem_question(kiosk, text):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    out = kiosk.start(text, "positive", "UNKNOWN")
    assert PROBLEM_QUESTION not in out["response"]
    assert out["action"] == "feedback_confirm"
    assert out["feedback_state"]["category"] == "other"
    assert out["feedback_state"]["details"] == [text]
    assert "품앗이 신청이 편했어요." in out["response"]
    assert kiosk.modes() == ["preview"]


def test_general_negative_asks_what_was_inconvenient(kiosk):
    out = kiosk.start("품앗이 신청이 불편했어요.", "negative", "UNKNOWN")
    assert NEGATIVE_QUESTION in out["response"]
    assert PROBLEM_QUESTION not in out["response"]
    assert out["action"] == "FEEDBACK_DETAIL"
    assert out["feedback_state"]["category"] == "other"
    assert out["feedback_state"]["details"] == ["품앗이 신청이 불편했어요."]


def test_negative_detail_is_summarized_with_first_message(kiosk):
    kiosk.start("품앗이 신청이 불편했어요.", "negative", "UNKNOWN")
    kiosk.summary.results = [summary("품앗이 신청 화면의 글씨가 작아 불편했어요.", sentiment="negative")]
    out = kiosk.say("글씨가 너무 작았어요.")
    assert out["action"] == "feedback_confirm"
    assert "품앗이 신청이 불편했어요." in kiosk.summary.humans[-1]
    assert "글씨가 너무 작았어요." in kiosk.summary.humans[-1]


def test_problem_report_keeps_detail_question(kiosk):
    out = kiosk.start("도와주기로 한 사람이 안 왔어요.", "negative", "no_show")
    assert DETAIL_QUESTION in out["response"]
    assert out["feedback_state"]["category"] == "no_show"
    assert out["feedback_state"]["details"] == ["도와주기로 한 사람이 안 왔어요."]


def test_mixed_keeps_problem_category_and_both_sides(kiosk):
    out = kiosk.start("신청은 편했는데 사람이 늦게 왔어요.", "mixed", "late")
    assert DETAIL_QUESTION in out["response"]
    assert out["feedback_state"]["category"] == "late"

    kiosk.summary.results = [summary("신청은 편했지만 어제 사람이 늦게 왔어요.", category="late", sentiment="mixed")]
    out = kiosk.say("어제 한 시간 늦었어요.")
    assert "신청은 편했는데 사람이 늦게 왔어요." in kiosk.summary.humans[-1]
    assert out["feedback_state"]["category"] == "late"
    assert kiosk.sent[-1][1]["summary_text"] == "신청은 편했지만 어제 사람이 늦게 왔어요."


def test_vague_request_asks_neutral_question_and_saves_nothing(kiosk):
    out = kiosk.start("품앗이 이용 후기 남길래요.", "UNKNOWN", "UNKNOWN")
    assert NEUTRAL_QUESTION in out["response"]
    assert PROBLEM_QUESTION not in out["response"]
    assert out["action"] == "FEEDBACK_CATEGORY"
    assert out["feedback_state"]["details"] == []  # 내용이 없는 말은 후기 내용으로 저장하지 않는다
    assert kiosk.sent == []


def test_non_member_is_told_to_verify_and_nothing_is_sent(kiosk):
    out = kiosk.say("품앗이 신청이 편했어요.", member=None, route="FEEDBACK")
    assert out["action"] == "FEEDBACK_MEMBER_ONLY"
    assert "본인 확인" in out["response"]
    assert kiosk.jev.calls == ["route"]
    assert kiosk.sent == []


# B. 발화 보존과 추가 질문
def test_first_message_survives_service_question(kiosk):
    out = kiosk.say("사람이 안 왔어요.", route="FEEDBACK", service_type="UNKNOWN")
    assert out["action"] == "FEEDBACK_SERVICE"

    out = kiosk.say("품앗이요.", service_type="help", sentiment="negative", category="no_show")
    assert kiosk.jev.states[-1]["user_message"] == "사람이 안 왔어요. 품앗이요."  # 앞말까지 합쳐 분류한다
    assert out["feedback_state"]["details"] == ["사람이 안 왔어요.", "품앗이요."]  # 답 자체가 내용일 수 있어 함께 남긴다
    assert out["feedback_state"]["category"] == "no_show"


def test_contentless_first_message_is_not_kept_after_service_question(kiosk):
    kiosk.say("보고할 게 있어요.", route="FEEDBACK", service_type="UNKNOWN")
    out = kiosk.say("품앗이요.", service_type="help", sentiment="UNKNOWN", category="UNKNOWN")
    assert NEUTRAL_QUESTION in out["response"]
    assert out["feedback_state"]["details"] == []


def test_answer_to_neutral_question_is_classified_again(kiosk):
    kiosk.start("품앗이 이용 후기 남길래요.", "UNKNOWN", "UNKNOWN")
    kiosk.summary.results = [summary("품앗이 신청이 쉬웠어요.", sentiment="positive")]
    out = kiosk.say("신청이 쉬웠어요.", sentiment="positive", category="UNKNOWN")
    assert out["action"] == "feedback_confirm"
    assert out["feedback_state"]["details"] == ["신청이 쉬웠어요."]


def test_still_unknown_after_neutral_question_does_not_assume_problem(kiosk):
    kiosk.start("품앗이 이용 후기 남길래요.", "UNKNOWN", "UNKNOWN")
    out = kiosk.say("글쎄요.", sentiment="UNKNOWN", category="UNKNOWN")
    assert out["action"] == "FEEDBACK_DETAIL"
    assert PROBLEM_QUESTION not in out["response"]
    assert DETAIL_QUESTION not in out["response"]
    assert out["feedback_state"]["details"] == []


@pytest.mark.parametrize("sentiment, question", [
    ("positive", POSITIVE_QUESTION),
    ("neutral", NEUTRAL_QUESTION),
])
def test_unclear_summary_asks_question_matching_sentiment(kiosk, sentiment, question):
    kiosk.summary.results = [summary("", status="UNCLEAR")]
    out = kiosk.start("좋았어요." if sentiment == "positive" else "그저 그랬어요.", sentiment, "UNKNOWN")
    assert question in out["response"]
    assert out["action"] == "FEEDBACK_DETAIL"
    assert kiosk.sent == []


def test_suggestion_without_sentiment_gets_detail_question(kiosk):
    out = kiosk.start("이런 게 있으면 좋겠어요.", "UNKNOWN", "other")
    assert DETAIL_QUESTION in out["response"]
    assert NEUTRAL_QUESTION not in out["response"]
    assert out["feedback_state"]["details"] == ["이런 게 있으면 좋겠어요."]


def test_negative_with_other_category_asks_what_was_inconvenient(kiosk):
    out = kiosk.start("품앗이 신청이 불편했어요.", "negative", "other")
    assert NEGATIVE_QUESTION in out["response"]


@pytest.mark.parametrize("sentiment", ["positive", "neutral"])
def test_problem_category_is_not_saved_for_non_negative_summary(kiosk, sentiment):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", category="no_show", sentiment=sentiment)]
    out = kiosk.start("품앗이 신청이 편했어요.", sentiment, "UNKNOWN")
    assert out["feedback_state"]["category"] == "other"
    assert kiosk.sent[-1][1]["category"] == "other"


def test_correction_can_change_sentiment(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")

    kiosk.summary.results = [summary("품앗이 신청이 불편했어요.", sentiment="negative")]
    out = kiosk.say("편한 게 아니라 불편했어요.", feedback_confirm="correct")
    assert out["feedback_state"]["sentiment"] == "negative"

    out = kiosk.say("맞아요.", feedback_confirm="confirm")
    assert out["action"] == "FEEDBACK_COMPLETED"
    assert out["response"] == BACKEND_DONE


# C. 저장과 완료 안내
def test_nothing_is_saved_before_confirmation(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    assert "submit" not in kiosk.modes()


def test_confirm_submits_once_with_summary(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    out = kiosk.say("맞아요.", feedback_confirm="confirm")

    assert kiosk.modes() == ["preview", "submit"]
    saved = kiosk.sent[-1][1]
    assert saved["confirmed"] is True
    assert saved["service_type"] == "help"
    assert saved["category"] == "other"
    assert saved["summary_text"] == "품앗이 신청이 편했어요."
    assert out["action"] == "FEEDBACK_COMPLETED"


def test_positive_completion_does_not_promise_to_look_into_it(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    out = kiosk.say("맞아요.", feedback_confirm="confirm")
    assert "살펴볼게요" not in out["response"]
    assert "전해 드릴게요" in out["response"]


def test_negative_completion_keeps_backend_sentence(kiosk):
    kiosk.start("도와주기로 한 사람이 안 왔어요.", "negative", "no_show")
    kiosk.summary.results = [summary("어제 도와주기로 한 사람이 안 왔어요.", category="no_show", sentiment="negative")]
    kiosk.say("어제요.")
    out = kiosk.say("맞아요.", feedback_confirm="confirm")
    assert out["response"] == BACKEND_DONE


def test_reject_saves_nothing(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    out = kiosk.say("됐어요.", feedback_confirm="reject")
    assert out["action"] == "FEEDBACK_CANCELLED"
    assert "submit" not in kiosk.modes()


@pytest.mark.parametrize("fail_on", ["preview", "submit"])
def test_backend_failure_is_not_reported_as_done(kiosk, fail_on):
    kiosk.fail_on = fail_on
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    out = kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    if fail_on == "submit":
        out = kiosk.say("맞아요.", feedback_confirm="confirm")
    assert out["action"] == "FEEDBACK_FAILED"
    assert "전해 드릴게요" not in out["response"]
    assert "지금은 전하지 못했어요" in out["response"]


# D. 기존 동작 유지
def test_correct_summarizes_again(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    kiosk.summary.results = [summary("품앗이 신청과 일정 확인이 편했어요.", sentiment="positive")]
    out = kiosk.say("일정 확인도 편했어요.", feedback_confirm="correct")
    assert out["action"] == "feedback_confirm"
    assert "일정 확인" in out["response"]
    assert kiosk.modes() == ["preview", "preview"]


def test_wrong_asks_what_is_different(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    out = kiosk.say("아니요.", feedback_confirm="wrong")
    assert out["action"] == "FEEDBACK_DETAIL"
    assert "다른지" in out["response"]


def test_hold_repeats_summary(kiosk):
    kiosk.summary.results = [summary("품앗이 신청이 편했어요.", sentiment="positive")]
    first = kiosk.start("품앗이 신청이 편했어요.", "positive", "UNKNOWN")
    out = kiosk.say("뭐라고요?", feedback_confirm="hold")
    assert out["action"] == "feedback_confirm"
    assert out["response"] == first["response"]


def test_stop_during_category_saves_nothing(kiosk):
    out = kiosk.start("됐어요, 그만할래요.", "UNKNOWN", "STOP")
    assert out["action"] == "FEEDBACK_CANCELLED"
    assert kiosk.sent == []
