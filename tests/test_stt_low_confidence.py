"""AI-T-016 낮은 신뢰도 STT 처리 (app/api/stt.py)

빈 음성은 422 로 다시 말해 달라고 하고, 신뢰도가 낮아도 글자가 있으면 422 로 버리지 않고
문장·confidence·확인 필요 상태(low_confidence)를 돌려준다.
STT 서버·DB·기록 파일은 가짜로 바꿔 끼워, 로그인이나 실제 DB 없이 엔드포인트 함수만 돌린다.
  docker compose exec api python -m pytest tests/test_stt_low_confidence.py
"""
import asyncio
import io
import uuid

import pytest
from starlette.datastructures import UploadFile

from app.api import stt
from app.core.errors import AppError

SESSION = {"session_id": str(uuid.uuid4())}


class FakeResponse:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


class FakeDb:
    def __init__(self):
        self.added = []
        self.commits = 0

    def add(self, row):
        self.added.append(row)

    async def commit(self):
        self.commits += 1


@pytest.fixture
def run(monkeypatch):
    """STT 서버가 body 를 돌려준다고 치고 /api/stt 를 부른다. (결과 또는 오류, 가짜 DB, 기록 파일 줄) 을 돌려준다."""
    turns = []
    monkeypatch.setattr(stt, "write_turn", lambda kind, **fields: turns.append(fields))
    monkeypatch.setattr(stt, "log_stt", lambda *args, **kwargs: None)

    def _run(body):
        monkeypatch.setattr(stt.requests, "post", lambda *args, **kwargs: FakeResponse(body))
        db = FakeDb()
        audio = UploadFile(io.BytesIO(b"fake-audio"), filename="mic.webm")
        try:
            result = asyncio.run(stt.create_transcript(audio=audio, state=SESSION, db=db))
        except AppError as error:
            result = error
        return result, db, turns

    return _run


def test_empty_speech_still_asks_again(run):
    result, db, turns = run({"text": "  ", "confidence": None})
    assert isinstance(result, AppError)
    assert result.status_code == 422 and result.error_code == "SPEECH_RECOGNITION_FAILED"
    assert db.added == []  # 빈 음성은 인식 기록도 남기지 않는다 (예전과 같음)
    assert turns[-1]["error"] == "인식된 말이 없음"


def test_low_confidence_returns_sentence_for_confirmation(run):
    # 실제 사례: 맞게 적혔지만 "품앗이" 구간 때문에 0.11 로 거절되던 문장
    result, db, turns = run({"text": "품앗이 신청이 편했어요.", "confidence": 0.108, "duration_sec": 3.48})
    assert not isinstance(result, AppError)
    assert result.text == "품앗이 신청이 편했어요."
    assert result.confidence == 0.108
    assert result.low_confidence is True
    # 인식 기록·DB 행·응답이 같은 id 로 이어진다
    assert len(db.added) == 1 and db.commits == 1
    assert str(db.added[0].stt_transcript_id) == result.stt_transcript_id
    assert turns[-1]["stt_transcript_id"] == result.stt_transcript_id
    assert turns[-1]["low_confidence"] is True and "error" not in turns[-1]


def test_high_confidence_is_unchanged_but_carries_id(run):
    result, db, turns = run({"text": "품앗이 모집할래", "confidence": 0.81})
    assert result.low_confidence is False
    assert result.stt_transcript_id == str(db.added[0].stt_transcript_id)
    assert turns[-1]["low_confidence"] is False


def test_threshold_boundary_is_not_low(run):
    result, _, _ = run({"text": "생수 한 묶음 주문해줘.", "confidence": stt._LOW_CONFIDENCE_THRESHOLD})
    assert result.low_confidence is False  # 기준값(0.5) 자체는 바꾸지 않았고, 0.5 는 낮은 신뢰도가 아니다


def test_missing_confidence_is_treated_as_low(run):
    # [백엔드 수정] 261111 — Front 지적: 신뢰도 정보가 아예 없으면(조각이 전부 null 등)
    # "낮음"이 아니라 그냥 통과했었는데, 정보 없음을 고신뢰로 오인하지 않게 확인창을 거치게 한다.
    result, _, _ = run({"text": "네", "confidence": None})
    assert result.low_confidence is True and result.confidence is None


def test_db_no_longer_stores_recognized_text(run):
    """PM 확정(BE-053/BE-G5-02, 261201) — 응답(result.text)은 그대로 실제 인식 문장을 돌려주지만
    (기능 유지), DB에 넣는 행의 text는 고정 표시로 바뀌어 원문이 새로 저장되지 않는다."""
    result, db, turns = run({"text": "품앗이 신청이 편했어요.", "confidence": 0.9, "duration_sec": 2.1})
    assert result.text == "품앗이 신청이 편했어요."  # 화면에 돌려주는 값(= 다음 chat 의 message)은 그대로
    assert db.added[0].text == stt._STT_TEXT_NOT_STORED  # DB 행에는 원문이 들어가지 않는다
    assert "품앗이" not in db.added[0].text
    # 처리 시각(created_at은 ORM 기본값이라 여기선 비교 대상 아님)·신뢰도·기록 연결은 그대로 유지
    assert db.added[0].confidence == 0.9
    assert db.added[0].duration_sec == 2.1
    assert str(db.added[0].stt_transcript_id) == result.stt_transcript_id
    assert turns[-1]["text"] == "품앗이 신청이 편했어요."  # 대화 기록 파일 쪽은 이번 변경 범위 아님(AI_TURN_LOG 플래그로 이미 제어됨)
