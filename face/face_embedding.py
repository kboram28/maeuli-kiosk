"""웹캠으로 얼굴을 찍어 512차원 임베딩을 뽑는 모듈.

webcam_insightface.py와 같은 모델(buffalo_m, detection + recognition)을 쓴다.
반환하는 임베딩은 L2 정규화된 값이라, 백엔드(pgvector)에서는 코사인 거리(<=>)로 비교하면 된다.
"""
import cv2
import numpy as np
from insightface.app import FaceAnalysis

MIN_DET_SCORE = 0.6  # 이보다 낮으면 흐리거나 옆모습인 프레임이라 버림
MIN_FACE_SIZE = 80   # 얼굴 박스의 짧은 변(px). 이보다 작으면 너무 멀리 있는 것

_app = None


def get_app():
    """모델은 처음 쓸 때 한 번만 불러온다."""
    global _app
    if _app is None:
        _app = FaceAnalysis(name='buffalo_m', providers=['CPUExecutionProvider'],
                            allowed_modules=['detection', 'recognition'])
        _app.prepare(ctx_id=-1, det_size=(320, 320))  # 웹캠 얼굴은 가까워서 320이면 충분
    return _app


def extract_embedding(frame):
    """프레임 한 장에서 임베딩을 뽑는다.

    쓸 수 있는 프레임이면 (임베딩, None), 아니면 (None, 화면에 띄울 이유)를 반환한다.
    등록에 다른 사람 얼굴이 섞이면 안 되므로, 얼굴이 정확히 하나일 때만 받는다.
    """
    faces = get_app().get(frame)
    if len(faces) == 0:
        return None, "No face"
    if len(faces) > 1:
        return None, "Only one person, please"
    face = faces[0]
    x1, y1, x2, y2 = face.bbox
    if min(x2 - x1, y2 - y1) < MIN_FACE_SIZE:
        return None, "Move closer"
    if face.det_score < MIN_DET_SCORE:
        return None, "Look at the camera"
    return face.normed_embedding, None


def capture_embedding(num_frames=5, camera_index=0, window="Face capture"):
    """웹캠 미리보기를 띄우고, SPACE를 누르면 좋은 프레임 num_frames장을 모아 평균 임베딩을 반환한다.

    반환값은 길이 512의 list[float] (그대로 JSON으로 보낼 수 있음). q/ESC로 취소하면 None.
    """
    cap = cv2.VideoCapture(camera_index, cv2.CAP_DSHOW)  # CAP_DSHOW opens faster on Windows
    if not cap.isOpened():
        raise RuntimeError(f"Could not open webcam (index {camera_index})")
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

    collected = []
    capturing = False
    status = "Press SPACE to capture, q to cancel"
    try:
        while len(collected) < num_frames:
            ret, frame = cap.read()
            if not ret:
                raise RuntimeError("Failed to grab frame")

            if capturing:
                emb, reason = extract_embedding(frame)
                if emb is None:
                    status = reason
                else:
                    collected.append(emb)
                    status = f"Capturing {len(collected)}/{num_frames}"

            cv2.putText(frame, status, (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
            cv2.imshow(window, frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord('q'), 27):
                return None
            if key == ord(' '):
                capturing = True
    finally:
        cap.release()
        cv2.destroyAllWindows()

    # 프레임마다 조금씩 다른 임베딩을 평균 내서 흔들림을 줄인다.
    return _normalized_mean(collected)


def capture_registration_embedding(camera_index=0):
    """등록용: 정면·왼쪽·오른쪽을 한 번씩 찍어 평균 낸 임베딩 1개를 반환한다. 취소하면 None.

    백엔드는 회원당 임베딩을 1개만 저장하고 다시 등록하면 덮어쓰므로, 세 각도를 여기서 합친다.
    (4명×3장 샘플에서 두 각도 평균으로 등록해도 남은 각도와의 유사도가 최소 0.684로, 정면 1장 등록(0.644)보다 나았다.)
    """
    embeddings = []
    for pose in ("front", "turn slightly left", "turn slightly right"):
        embedding = capture_embedding(camera_index=camera_index, window=f"Face registration - {pose}")
        if embedding is None:
            return None
        embeddings.append(embedding)
    return _normalized_mean(embeddings)


def _normalized_mean(embeddings):
    mean = np.mean(embeddings, axis=0)
    return (mean / np.linalg.norm(mean)).tolist()


if __name__ == "__main__":
    embedding = capture_embedding()
    if embedding is None:
        print("Cancelled")
    else:
        print(f"Got embedding: {len(embedding)} dims, first 5 = {embedding[:5]}")
