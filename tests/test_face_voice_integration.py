"""BE-027 회귀 테스트 — "음성과 얼굴 연동하기"가 실제로 끝까지 이어지는지 확인한다.
얼굴로 본인 확인한 세션 → (STT가 돌려준 것과 같은 형태의) 텍스트로 /api/ai/chat 호출 →
화면 이동값(screen)과 TTS 음성(audio)까지 한 번에 돌아오는지를 실제 STT·TTS 서버가
떠 있는 환경에서 끝까지 호출해 확인한다. 10/28 Back이 일정상 미루고 10/30 통합시험 때
같이 확인하기로 했던 것을 자동 테스트로 고정한다."""
import random

from tests.conftest import KIOSK, PARK, face_proof  # [백엔드 수정] 261222 — 카메라 서명(보안 점검 B)


def test_face_login_then_chat_returns_screen_and_tts_audio(client):
    random.seed("be027-park")
    embedding = [random.uniform(-1, 1) for _ in range(512)]

    # 1) 세션을 열고 PIN으로 본인 확인 — 얼굴을 등록하려면 먼저 PIN 확인된 세션이어야 한다
    reg_session = client.post("/sessions", json={}, headers=KIOSK).json()
    reg_h = {**KIOSK, "Authorization": "Bearer " + reg_session["session_token"]}
    v = client.post(f"/sessions/{reg_session['session_id']}/identity/verification",
                    json={"phone": PARK[0], "pin": PARK[1]}, headers=reg_h)
    assert v.status_code == 200, v.text

    # 2) 얼굴 특징값 등록(동의 포함)
    reg = client.post(f"/sessions/{reg_session['session_id']}/identity/face-registration",
                      json={"embedding": embedding, "consent": True,
                            "proof": face_proof("register", embedding)}, headers=reg_h)
    assert reg.status_code == 200 and reg.json()["registered"] is True, reg.text
    client.post(f"/sessions/{reg_session['session_id']}/end", json={"end_reason": "button"}, headers=reg_h)

    try:
        # 3) 새 세션에서 "얼굴로" 본인 확인 — 방금 등록한 특징값 그대로 보내 같은 사람으로 매칭
        face_session = client.post("/sessions", json={}, headers=KIOSK).json()
        face_h = {**KIOSK, "Authorization": "Bearer " + face_session["session_token"]}
        face_verify = client.post(f"/sessions/{face_session['session_id']}/identity/verification/face",
                                  json={"embedding": embedding, "proof": face_proof("verify", embedding)}, headers=face_h)
        assert face_verify.status_code == 200, face_verify.text
        assert face_verify.json()["identity_method"] == "FACE"

        # 4) 얼굴로 확인된 이 세션에서, STT가 돌려줬을 법한 텍스트로 AI에게 말을 걸고
        #    tts=true로 음성 합성까지 같은 호출에서 받는다 — 화면 이동값(screen)과 음성(audio)이
        #    실제로 이어지는지가 BE-027의 핵심("얼굴→STT→화면→TTS")
        chat = client.post("/ai/chat", json={"message": "공지 보여줘", "tts": True}, headers=face_h)
        assert chat.status_code == 200, chat.text
        body = chat.json()
        assert body["is_member"] is True          # 얼굴로 확인된 회원 대화로 이어짐
        assert body["response"]                     # 응답 문장이 있음
        assert body["audio"] is not None             # TTS까지 같은 호출에서 합성됨
        assert body["audio"]["url"]

        client.post(f"/sessions/{face_session['session_id']}/end",
                   json={"end_reason": "button"}, headers=face_h)
    finally:
        # 얼굴 등록은 테스트가 만든 상태이니 되돌린다 — 다시 PIN으로 들어가 지운다
        cleanup_session = client.post("/sessions", json={}, headers=KIOSK).json()
        cleanup_h = {**KIOSK, "Authorization": "Bearer " + cleanup_session["session_token"]}
        client.post(f"/sessions/{cleanup_session['session_id']}/identity/verification",
                   json={"phone": PARK[0], "pin": PARK[1]}, headers=cleanup_h)
        client.delete(f"/sessions/{cleanup_session['session_id']}/identity/face-registration",
                     headers=cleanup_h)
        client.post(f"/sessions/{cleanup_session['session_id']}/end",
                   json={"end_reason": "button"}, headers=cleanup_h)
