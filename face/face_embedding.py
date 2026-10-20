"""웹캠으로 얼굴을 찍어 512차원 임베딩을 뽑는 모듈.

webcam_insightface.py와 같은 모델(buffalo_m, detection + recognition)을 쓴다.
반환하는 임베딩은 L2 정규화된 값이라, 백엔드(pgvector)에서는 코사인 거리(<=>)로 비교하면 된다.
"""
import shutil
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from insightface.app import FaceAnalysis

MIN_DET_SCORE = 0.6  # 이보다 낮으면 흐리거나 옆모습인 프레임이라 버림
MIN_FACE_SIZE = 80   # 얼굴 박스의 짧은 변(px). 이보다 작으면 너무 멀리 있는 것

_app = None


# [백엔드 추가] 261020 — insightface가 buffalo_m 모델을 처음 내려받을 때, 압축을 풀면서
# ~/.insightface/models/buffalo_m/buffalo_m/*.onnx 처럼 한 겹 더 중첩된 폴더에 풀어놓는
# 경우가 있다(라이브러리 쪽 알려진 동작). 이러면 "detection" 모델을 못 찾아 바로 죽는데,
# 사람이 매번 수동으로 옮겨야 해서 팀원마다 똑같이 걸린다 — 그래서 자동으로 고친다.
def _fix_nested_model_dir(name: str = "buffalo_m") -> None:
    root = Path.home() / ".insightface" / "models" / name
    nested = root / name
    if nested.is_dir():
        for f in nested.iterdir():
            shutil.move(str(f), str(root / f.name))
        nested.rmdir()


# [AI 추가] 261013
def build_app(allowed_modules=('detection', 'recognition'), **kwargs):
    """모델을 불러온다. camera_server.py는 고개 각도(landmark_3d_68)·라이브니스까지 더해서 쓴다."""
    # onnxruntime 기본값(코어 수만큼 스레드 + 대기 중 스핀)은 같은 프로세스에서 웹캠을 읽는 동안 CPU를 서로 다퉈서
    # 오히려 크게 느려진다 (22코어 PC에서 임베딩 880ms → 스레드 4개·스핀 끔 109ms).
    if 'sess_options' not in kwargs:
        kwargs['sess_options'] = ort.SessionOptions()
        kwargs['sess_options'].intra_op_num_threads = 4
        kwargs['sess_options'].add_session_config_entry('session.intra_op.allow_spinning', '0')
    _fix_nested_model_dir()  # [백엔드 추가] 261020 — 이전에 한 번이라도 걸렸던 적 있으면 여기서 바로 풀림
    try:
        app = FaceAnalysis(name='buffalo_m', providers=['CPUExecutionProvider'],
                           allowed_modules=list(allowed_modules), **kwargs)
    except AssertionError:
        # [백엔드 추가] 261020 — 처음 내려받는 PC는 압축이 풀리고 나서야 중첩 여부를 알 수 있어서,
        # 여기서 한 번 더 고치고 재시도한다(매번 사람이 손으로 옮기지 않아도 되게).
        _fix_nested_model_dir()
        app = FaceAnalysis(name='buffalo_m', providers=['CPUExecutionProvider'],
                           allowed_modules=list(allowed_modules), **kwargs)
    app.prepare(ctx_id=-1, det_size=(320, 320))  # 웹캠 얼굴은 가까워서 320이면 충분
    return app


def get_app():
    """모델은 처음 쓸 때 한 번만 불러온다."""
    global _app
    if _app is None:
        _app = build_app()  # [AI 추가] 261013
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
    return normalized_mean(collected)  # [AI 추가] 261013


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
    return normalized_mean(embeddings)  # [AI 추가] 261013


def normalized_mean(embeddings):
    mean = np.mean(embeddings, axis=0)
    return (mean / np.linalg.norm(mean)).tolist()


if __name__ == "__main__":
    embedding = capture_embedding()
    if embedding is None:
        print("Cancelled")
    else:
        print(f"Got embedding: {len(embedding)} dims, first 5 = {embedding[:5]}")
