"""공지·복지 저장(SAVE)·저장 취소(UNSAVE) — AI 의도 인식 + 백엔드 연결(save_news) 확인.
[백엔드 추가] 261125 — 모델팀이 만든 SAVE·UNSAVE 분기에 백엔드 API 호출을 연결하면서
두 가지를 추가로 고쳤다 (둘 다 없으면 이 기능이 전혀 동작하지 않았음):
  1) NoticeSearchQuery.intent Literal에 "SAVE"·"UNSAVE"가 없어서, notice_query_model이
     with_structured_output으로 이 타입에 그대로 매여 LLM이 그 값을 낼 수 없었다.
  2) 공지·복지를 보는 중("viewing_id" 있음)이면 LLM 전에 Jev(classify_current_followup)가
     먼저 가르는데, 거기 criteria에 저장·저장취소가 없어서 "저장해줘"가 current_question으로
     잘못 분류됐다(실제 사용자가 겪은 버그: "공지에서는 확인하기 어려워요"로 답함).

그래프 전체(graph.app.invoke)는 member_id를 state에 넣는 경로가 없어 이 분기를 끝까지
타지 못한다 — question_notice_node·classify_current_followup을 직접 불러 확인한다.
"""
from types import SimpleNamespace

import pytest
import requests

from app.ai.nodes import notice as nt
from app.ai.nodes import notice_query as nq
from app.ai.nodes.notice_query import NoticeSearchQuery, classify_current_followup
from app.ai.services.backend_client import BackendUserError


class StubJev:
    def __init__(self, choice):
        self.choice = choice

    def invoke(self, request):
        return SimpleNamespace(choices={
            "followup": SimpleNamespace(choice=self.choice, confidence=1.0, probabilities={})
        })


def test_jev_recognizes_save_and_unsave_while_viewing(monkeypatch):
    # [백엔드 수정] 261125 — choice 이름을 모델팀이 독자적으로 고친 save_current·unsave_current로
    # 맞췄다(처음엔 백엔드가 save_news·unsave_news로 먼저 고쳤는데, 모델팀 것과 겹쳐서 하나로 정리함).
    monkeypatch.setattr(nq, "notice_followup_classifier", StubJev("save_current"))
    assert classify_current_followup("저장해줘", "어떤 공지") == NoticeSearchQuery(intent="SAVE")

    monkeypatch.setattr(nq, "notice_followup_classifier", StubJev("unsave_current"))
    assert classify_current_followup("저장 취소해줘", "어떤 공지") == NoticeSearchQuery(intent="UNSAVE")


def _state(save_target=None, member_id="member-1"):
    return {
        "notice_context": {"query": {"intent": "SAVE"}, "save_target": save_target},
        "member_id": member_id, "session_id": "s1", "session_token": "t1",
    }


def test_save_with_no_target_asks_to_open_one_first(monkeypatch):
    calls = []
    monkeypatch.setattr(nt, "save_news", lambda *a, **k: calls.append((a, k)))
    out = nt.question_notice_node(_state(save_target=None))
    assert out["action"] == "SAVE_NEWS_NO_TARGET"
    assert calls == []


def test_save_without_member_asks_identity(monkeypatch):
    calls = []
    monkeypatch.setattr(nt, "save_news", lambda *a, **k: calls.append((a, k)))
    out = nt.question_notice_node(_state(save_target={"type": "NOTICE", "id": "n1"}, member_id=None))
    assert out["action"] == "OPEN_IDENTITY"
    assert calls == []


def test_save_calls_backend_with_correct_args(monkeypatch):
    calls = []
    monkeypatch.setattr(nt, "save_news", lambda *a, **k: calls.append((a, k)))
    out = nt.question_notice_node(_state(save_target={"type": "WELFARE", "id": "p1"}))
    assert out["action"] == "SAVE_NEWS"
    assert calls == [(("WELFARE", "p1", "s1", "t1"), {"unsave": False})]


def test_unsave_calls_backend_with_unsave_true(monkeypatch):
    calls = []
    monkeypatch.setattr(nt, "save_news", lambda *a, **k: calls.append((a, k)))
    state = _state(save_target={"type": "NOTICE", "id": "n1"})
    state["notice_context"]["query"]["intent"] = "UNSAVE"
    out = nt.question_notice_node(state)
    assert out["action"] == "UNSAVE_NEWS"
    assert calls == [(("NOTICE", "n1", "s1", "t1"), {"unsave": True})]


def test_save_backend_user_error_becomes_response_message(monkeypatch):
    def boom(*a, **k):
        raise BackendUserError("찾는 소식이 없어요.", "RESOURCE_NOT_FOUND")
    monkeypatch.setattr(nt, "save_news", boom)
    out = nt.question_notice_node(_state(save_target={"type": "NOTICE", "id": "gone"}))
    assert out["action"] == "NOTICE_API_ERROR" and out["response"] == "찾는 소식이 없어요."


def test_save_network_error_gives_generic_retry_message(monkeypatch):
    def boom(*a, **k):
        raise requests.ConnectionError("boom")
    monkeypatch.setattr(nt, "save_news", boom)
    out = nt.question_notice_node(_state(save_target={"type": "NOTICE", "id": "n1"}))
    assert out["action"] == "NOTICE_API_ERROR" and "다시 시도" in out["response"]
