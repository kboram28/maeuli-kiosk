"""얼굴 등록·대조 API 클라이언트 (백엔드: develop_v2 app/api/auth.py).

테스트 사용법 (백엔드 서버와, PIN이 설정된 테스트 회원이 있어야 함):
    python face/face_api.py register --birth-date 1950-01-01 --pin 1234   # PIN 확인 → 정면·좌·우 촬영 → 등록
    python face/face_api.py login                                         # 얼굴로 로그인
    python face/face_api.py --via-server login                            # camera_server.py로 찍기 (실제 키오스크 방식)

서버 주소와 단말 키는 환경변수 FACE_API_BASE_URL(기본 http://localhost:8000), KIOSK_KEY 로 준다.
원본 사진은 보내지 않고 512차원 임베딩만 보낸다.
"""
import argparse
import json
import os
import urllib.error
import urllib.request


class ApiError(Exception):
    def __init__(self, status, body):
        super().__init__(f"{status} {body.get('error_code')}: {body.get('message')}")
        self.status = status
        self.body = body


class FaceApiClient:
    def __init__(self, base_url, kiosk_key):
        self.base_url = base_url.rstrip("/")
        self.kiosk_key = kiosk_key

    def _post(self, path, body, token=None):
        headers = {"Content-Type": "application/json", "X-Kiosk-Key": self.kiosk_key}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(self.base_url + path, data=json.dumps(body).encode("utf-8"),
                                         headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as e:
            try:
                error_body = json.loads(e.read())
            except ValueError:
                error_body = {}
            raise ApiError(e.code, error_body) from None

    def start_session(self, trigger="touch"):
        """API-SES-01. (session_id, session_token)을 반환한다."""
        data = self._post("/api/sessions", {"trigger": trigger})
        return data["session_id"], data["session_token"]

    def verify_pin(self, session_id, token, birth_date, pin):
        """API-ACC-03 PIN 본인 확인. 얼굴 등록은 이게 끝난 세션에서만 된다."""
        return self._post(f"/api/sessions/{session_id}/identity/verification",
                          {"birth_date": birth_date, "pin": pin}, token)

    def register_face(self, session_id, token, embedding, consent):
        """얼굴 등록. 이미 등록돼 있으면 덮어쓴다.

        실패: 401 IDENTITY_REQUIRED(PIN 확인 전), 400 CONSENT_REQUIRED(동의 안 함) → ApiError
        """
        data = self._post(f"/api/sessions/{session_id}/identity/face-registration",
                          {"embedding": embedding, "consent": consent}, token)
        return data["registered"]

    def verify_face(self, session_id, token, embedding):
        """얼굴로 로그인. 성공하면 PIN 로그인과 같은 모양의 응답(member 등)을 반환한다.

        일치하는 회원이 없으면(FACE_FAILED) None → 화면을 PIN 입력으로 넘기면 된다.
        세션 만료(SESSION_INVALID)도 401이라, details.fallback_reason으로 구분한다.
        """
        try:
            return self._post(f"/api/sessions/{session_id}/identity/verification/face",
                              {"embedding": embedding}, token)
        except ApiError as e:
            if e.status == 401 and (e.body.get("details") or {}).get("fallback_reason") == "FACE_FAILED":
                return None
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--via-server", action="store_true",
                        help="camera_server.py로 찍기 (실제 키오스크 방식: 3초 유지·각도 확인). 없으면 SPACE 방식")
    sub = parser.add_subparsers(dest="command", required=True)
    register_parser = sub.add_parser("register")
    register_parser.add_argument("--birth-date", required=True, help="YYYY-MM-DD")
    register_parser.add_argument("--pin", required=True)
    sub.add_parser("login")
    args = parser.parse_args()

    if args.via_server:
        from server_client import capture_via_server
        capture_embedding = lambda: capture_via_server("verify")
        capture_registration_embedding = lambda: capture_via_server("register")
    else:
        from face_embedding import capture_embedding, capture_registration_embedding

    kiosk_key = os.environ.get("KIOSK_KEY")
    if not kiosk_key:
        parser.error("환경변수 KIOSK_KEY 에 단말 키를 넣어 주세요")
    client = FaceApiClient(os.environ.get("FACE_API_BASE_URL", "http://localhost:8000"), kiosk_key)

    if args.command == "register":
        session_id, token = client.start_session()
        verified = client.verify_pin(session_id, token, args.birth_date, args.pin)
        print(f"PIN 확인 완료: {verified['member']['display_name']} (얼굴 등록 여부: {verified.get('face_registered')})")
        print("정면 → 왼쪽 → 오른쪽 순서로 촬영합니다." + ("" if args.via_server else " 각 각도에서 SPACE를 누르세요."))
        embedding = capture_registration_embedding()
        if embedding is None:
            print("취소됨")
        else:
            # 테스트 도구라 동의는 true로 보낸다. 실제 키오스크에서는 동의 화면에서 받은 값을 넣어야 한다.
            print("등록 결과:", client.register_face(session_id, token, embedding, consent=True))
    else:
        session_id, token = client.start_session(trigger="face_detected")
        embedding = capture_embedding()
        if embedding is None:
            print("취소됨")
        else:
            result = client.verify_face(session_id, token, embedding)
            if result is None:
                print("일치하는 회원 없음 → PIN 입력으로 넘어가야 함")
            else:
                print(f"로그인 성공: {result['member']['display_name']} ({result['identity_method']})")
