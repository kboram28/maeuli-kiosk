"""키오스크 PC에서 웹캠을 맡아, 화면(Chrome)에 미리보기와 얼굴 임베딩을 넘겨주는 프로그램. 즉, 얼굴 인식으로 본인 확인을 할 수 있게 해주는 코드.

화면과는 같은 PC 안에서만(127.0.0.1) 주고받는다:
    ws://127.0.0.1:8765/face             촬영 명령 · 진행 상태 · 임베딩
    http://127.0.0.1:8765/preview.mjpg   미리보기 영상 (좌우 반전 안 함 — 화면에서 CSS로 뒤집는다)

백엔드 API는 부르지 않고 세션 토큰·단말 키도 받지 않는다. 임베딩을 받은 화면이 등록·대조 API를 호출한다.
프레임은 메모리에서만 쓰고 저장하지 않는다.

실행:
    python face/camera_server.py                 # 서버. 사진 속임 방지(라이브니스)는 항상 켜져 있고 끌 수 없다 (처음 한 번 모델 1.4MB 내려받음)
    python face/camera_server.py --show-scores   # 촬영 중 밝기·검출·라이브니스 점수 출력 (기준값 맞출 때)
    python face/camera_server.py --pose-check    # 고개 각도 확인 창 (각도 기준값 맞출 때. f/l/r로 각도 기록, q로 끝내면 통계 출력)
화면 주소(Origin)는 환경변수 FACE_ALLOWED_ORIGINS(쉼표 구분)로 준다. 기본값은 개발 서버(5173)뿐이다.

화면 → 카메라
    {"type":"start","mode":"verify"}                                   로그인: 정면 3초
    {"type":"start","mode":"register","step":"front"|"left"|"right"}   등록: front로 시작하면 처음부터 다시
    {"type":"cancel"}
카메라 → 화면
    {"type":"ready"}                                                   연결 후 모델·카메라 준비가 끝나면
    {"type":"status","code":"NO_FACE|...|HOLDING","progress":0.0~1.0,"step":"front"|"left"|"right"}
    {"type":"step_done","step":...}                                    등록 각 단계 끝
    {"type":"result","mode":"verify"|"register","embedding":[512개]}   등록은 세 단계가 다 끝났을 때 (합친 1개)
    {"type":"error","code":"CAMERA_ERROR"|"BAD_REQUEST"}
"""
import argparse
import asyncio
import collections
import contextlib
import importlib.util
import json
import os
import threading
import time
import traceback

import cv2
import numpy as np
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from insightface.app.common import Face
from starlette.middleware.trustedhost import TrustedHostMiddleware

from face_embedding import MIN_DET_SCORE, MIN_FACE_SIZE, build_app, normalized_mean

# [백엔드 추가] 261222 — 보안 점검 B: 결과(임베딩)에 서명을 붙인다. 서버(app/core/face_proof.py)는 이 서명이 있어야
# 얼굴 로그인·등록을 받는다 — 단말 키만 가진 사람이 사진으로 만든 임베딩을 서버에 바로 보내는 것을 막는다.
# FACE_CAMERA_SECRET 은 서버 .env 와 같은 값. 형식을 바꾸면 서버의 proof_message() 도 같이 바꿔야 한다.
FACE_CAMERA_SECRET = os.environ.get("FACE_CAMERA_SECRET", "")


def face_proof(mode, embedding):
    import hashlib, hmac, secrets as _secrets
    if not FACE_CAMERA_SECRET:
        return None
    ts = int(time.time())
    nonce = _secrets.token_hex(16)
    digest = hashlib.sha256(",".join(f"{float(x):.6f}" for x in embedding).encode()).hexdigest()
    message = f"v1|{mode}|{ts}|{nonce}|{digest}"
    sig = hmac.new(FACE_CAMERA_SECRET.encode(), message.encode(), hashlib.sha256).hexdigest()
    return {"ts": ts, "nonce": nonce, "sig": sig}


HOST = "127.0.0.1"  # 키오스크 PC 밖에서는 접속할 수 없게
PORT = 8765
DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,https://maeuli.kr,https://www.maeuli.kr,https://test.maeuli.kr"  # [백엔드 수정] 261020 — 실서버 도메인 연결 후 기본 허용에 추가(노트북에서 매번 환경변수 안 줘도 되게) / 261114 — 시험서버(test.maeuli.kr) 추가
MODULES = ("detection", "recognition", "landmark_3d_68")  # landmark_3d_68이 고개 각도(face.pose)를 준다
STEPS = ("front", "left", "right")

HOLD_SECONDS = 3.0       # 이만큼 자세를 유지하면 촬영 끝
GRACE_SECONDS = 0.5      # 눈 깜빡임·검출 흔들림처럼 잠깐 놓치는 건 봐준다
MIN_FRAMES = 3           # 3초가 지나도 쓸 수 있는 프레임이 이보다 적으면 더 모은다
MAX_FACE_RATIO = 0.75    # 얼굴 높이가 화면 높이의 이 비율을 넘으면 너무 가까움
SECOND_FACE_RATIO = 0.5  # 두 번째 얼굴이 가장 큰 얼굴의 이 비율 이상이면 여러 명. 뒤에 멀리 지나가는 사람은 무시
MIN_BRIGHTNESS = 30      # 얼굴 영역 평균 밝기(0~255, 보정 전). 이보다 어두우면 보정해도 안 보여서 TOO_DARK
BRIGHTEN_BELOW = 90      # 얼굴 영역이 이보다 어두우면 감마 보정한 프레임으로 각도·라이브니스·임베딩을 뽑는다
BRIGHTEN_TARGET = 120    # 감마 보정 후 얼굴 영역 평균 밝기 목표
DARK_FRAME = 70          # 얼굴을 못 찾았는데 화면 전체가 이보다 어두우면 밝혀서 한 번 더 찾는다
SATURATED = 250          # 얼굴 영역에서 이 밝기 이상인 픽셀은 하얗게 날아간 것으로 본다
MAX_OVEREXPOSED = 0.15   # 날아간 픽셀이 얼굴 영역의 이 비율을 넘으면 TOO_BRIGHT (아직 실측 전 값, --show-scores로 맞출 것)
MAX_DRIFT = 0.25         # 유지하는 동안 얼굴 중심이 얼굴 너비의 이 비율 넘게 움직이면 처음부터
FAIL_SHOW_SECONDS = 1.5  # 유지가 끊기면 이 시간 동안 끊긴 이유 코드를 계속 보내고 나서 다시 센다
MAX_NOT_LIVE_RATIO = 0.10  # 유지 구간의 라이브니스 판정 프레임 중 NOT_LIVE가 이 비율을 넘으면 처음부터 (임시값, --show-scores 요약으로 맞출 것)

# 고개 각도(도). 팀원 4명으로 --pose-check 해 보고 맞출 값이다.
MAX_PITCH = 20           # 위아래로 이보다 많이 들면 LOOKING_UP, 숙이면 LOOKING_DOWN
PITCH_SIGN = 1           # 고개를 들었을 때 pitch가 +로 나온다고 가정 (아직 --pose-check로 확인 전). -로 나오면 -1
MAX_FRONT_YAW = 12       # 정면: 좌우 이 안쪽
MIN_SIDE_YAW = 15        # 왼쪽/오른쪽: 이 이상 돌림
MAX_SIDE_YAW = 40        # 이보다 많이 돌리면 TOO_MUCH_ANGLE
YAW_SIGN = 1             # 본인 기준 왼쪽으로 돌렸을 때 yaw가 +로 나옴 (261013 --pose-check로 확인). -로 나오는 카메라면 -1

PREVIEW_FPS = 15


class Camera:  # 웹캠을 혼자 열어 두고 최신 프레임을 계속 갱신한다. (윈도우는 웹캠을 한 프로그램만 열 수 있다)
    def __init__(self, index):
        self.index = index
        self._cond = threading.Condition()
        self._frame = None
        self._seq = 0
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        while True:
            cap = cv2.VideoCapture(self.index, cv2.CAP_DSHOW)  # CAP_DSHOW opens faster on Windows
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            while cap.isOpened():
                ret, frame = cap.read()
                if not ret:
                    break
                with self._cond:
                    self._frame = frame
                    self._seq += 1
                    self._cond.notify_all()
            cap.release()
            print(f"웹캠(index {self.index})을 열 수 없어요. 2초 뒤 다시 시도합니다.")
            time.sleep(2)  # 웹캠이 빠졌거나 다른 프로그램이 잡고 있으면 잠시 후 다시 연다

    def wait_frame(self, after_seq, timeout=2.0):
        """after_seq보다 새 프레임을 기다려 (seq, frame)을 반환한다. 웹캠이 안 되면 None."""
        with self._cond:
            if not self._cond.wait_for(lambda: self._seq > after_seq, timeout):
                return None
            return self._seq, self._frame

    # [백엔드 추가] 261118 /face 접속마다 "지금" 웹캠이 사는지 확인하려고 추가.
    # 예전엔 wait_frame(0, ...)으로만 확인해서, 서버 켠 뒤 한 번만 성공하면 그 뒤로 웹캠이 끊겨도 계속 ok로 봤다.
    @property
    def current_seq(self):
        with self._cond:
            return self._seq


def _size(face):
    x1, y1, x2, y2 = face.bbox
    return min(x2 - x1, y2 - y1)


def _center(face):
    x1, y1, x2, y2 = face.bbox
    return np.array([(x1 + x2) / 2, (y1 + y2) / 2])


def _exposure(frame, face):
    """얼굴 영역의 (평균 밝기, 하얗게 날아간 픽셀 비율)."""
    x1, y1, x2, y2 = face.bbox
    crop = frame[max(int(y1), 0):int(y2), max(int(x1), 0):int(x2)]
    if not crop.size:
        return 0.0, 0.0
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    return float(gray.mean()), float((gray >= SATURATED).mean())


def _gamma(frame, mean, target):
    """평균 밝기 mean을 target 쯤으로 끌어올리는 감마 보정. 밝은 곳은 덜, 어두운 곳은 더 밝힌다."""
    gamma = np.log(target / 255) / np.log(max(mean, 1.0) / 255)
    lut = (255 * (np.arange(256) / 255) ** gamma).clip(0, 255).astype(np.uint8)
    return cv2.LUT(frame, lut)


def _detect_faces(model, frame):
    bboxes, kpss = model.det_model.detect(frame, max_num=0, metric="default")
    return sorted((Face(bbox=b[:4], kps=k, det_score=b[4]) for b, k in zip(bboxes, kpss)),
                  key=_size, reverse=True)


def detect(model, frame):  # 얼굴 검출
    """얼굴 검출 + 가장 큰 얼굴의 고개 각도(·라이브니스)까지만 한다. (얼굴들, 이후 단계에 쓸 프레임)을 반환한다.

    적당히 어두우면 감마 보정한 프레임을 돌려주고, 각도·라이브니스·임베딩은 모두 그 프레임으로 뽑는다.
    face.brightness·face.overexposed에는 보정 전 값을 남겨서 TOO_DARK·TOO_BRIGHT 판단에 쓴다.
    임베딩(recognition)은 CPU에서 제일 무거워서(한 얼굴 ~140ms) 판단을 통과한 프레임에서만 embed()로 뽑는다.
    """
    faces = _detect_faces(model, frame)
    if not faces:
        mean = float(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).mean())
        if mean >= DARK_FRAME:
            return faces, frame
        bright = _gamma(frame, mean, BRIGHTEN_TARGET)
        faces = _detect_faces(model, bright)  # 어두워서 못 찾은 얼굴. 좌표는 원본과 같다
        if not faces:
            return faces, frame
    for face in faces:
        face.brightness, face.overexposed = _exposure(frame, face)

    main = faces[0]
    if MIN_BRIGHTNESS <= main.brightness < BRIGHTEN_BELOW:
        frame = _gamma(frame, main.brightness, BRIGHTEN_TARGET)
    model.models["landmark_3d_68"].get(frame, main)
    if "liveness" in model.addons:
        model.addons["liveness"].get(frame, main)

    return faces, frame


def embed(model, frame, face):
    model.models["recognition"].get(frame, face)


def check_angle(step, pose):  # 각도 확인
    """요청한 각도가 맞으면 None, 아니면 TOO_MUCH_ANGLE / LOOKING_UP / LOOKING_DOWN / WRONG_ANGLE."""
    pitch, yaw, _roll = pose
    if abs(yaw) > MAX_SIDE_YAW:
        return "TOO_MUCH_ANGLE"  # "고개를 너무 돌리셨어요"
    if abs(pitch) > MAX_PITCH:
        # 상태 코드(지금 고개가 들렸는지/숙여졌는지). 안내 문장("조금 숙여/들어 주세요")은 화면이 정한다
        return "LOOKING_UP" if pitch * PITCH_SIGN > 0 else "LOOKING_DOWN"
    if step == "front":
        return None if abs(yaw) <= MAX_FRONT_YAW else "WRONG_ANGLE"  # "정면을 바라봐 주세요"
    turned_left = yaw * YAW_SIGN
    turned = turned_left if step == "left" else -turned_left

    return None if turned >= MIN_SIDE_YAW else "WRONG_ANGLE"  # "왼쪽/오른쪽으로 고개를 조금 더 돌려주세요"


def judge(frame, faces, step, anchor=None):
    """프레임 한 장 판단. 쓸 수 있으면 (None, 얼굴), 아니면 (화면에 보낼 코드, None).

    anchor는 유지를 시작한 순간의 얼굴 중심으로, 그 뒤로 많이 움직였는지(MOVED) 볼 때 쓴다.
    """
    # 3-1. 얼굴이 한 명만 보이는지
    if not faces:
        return "NO_FACE", None
    faces = sorted(faces, key=_size, reverse=True)
    face = faces[0]
    if len(faces) > 1 and _size(faces[1]) >= SECOND_FACE_RATIO * _size(face):
        return "MULTI_FACE", None
    
    # 3-2. 너무 멀거나 가깝지 않은지
    if _size(face) < MIN_FACE_SIZE:
        return "TOO_FAR", None
    x1, y1, x2, y2 = face.bbox
    if y2 - y1 > MAX_FACE_RATIO * frame.shape[0]:
        return "TOO_CLOSE", None
    
    # 3-3. 보정해도 안 될 만큼 어둡지 않은지 (적당히 어두운 건 detect()에서 밝혀 놓았다)
    if face.brightness < MIN_BRIGHTNESS:
        return "TOO_DARK", None
    if face.overexposed > MAX_OVEREXPOSED:
        return "TOO_BRIGHT", None  # 조명이 너무 강해 얼굴이 하얗게 날아감. 보정으로는 되살릴 수 없다
    
    # 3-4. 요청한 방향을 보고 있는지
    angle = check_angle(step, face.pose)
    if angle:
        return angle, None
    if face.det_score < MIN_DET_SCORE:
        return "OCCLUDED", None  # 각도는 맞는데 검출이 약하면 마스크·손 등으로 가린 경우가 많다
    if face.liveness is None:
        return "NOT_LIVE", None  # 라이브니스 결과가 없으면 사진인지 알 수 없으니 통과시키지 않는다
    if face.liveness["status"] == "input_rejected":
        return "TOO_CLOSE", None  # 얼굴 주변이 화면 밖으로 잘림
    if not face.liveness["is_live"]:
        return "NOT_LIVE", None
    if anchor is not None and np.linalg.norm(_center(face) - anchor) > MAX_DRIFT * (x2 - x1):
        return "MOVED", None
    
    return None, face


class Capture:
    """한 화면 연결의 촬영 상태. 프레임 판단 결과(judge)를 넣으면 화면에 보낼 메시지를 돌려준다."""
    def __init__(self):
        self.mode = None  # None이면 촬영하지 않는 중
        self.step = None
        self.done_steps = {}  # 등록: 끝난 각도별 평균 임베딩
        self.fail_code, self.fail_until = None, 0.0  # 유지가 끊긴 이유와, 그 코드를 언제까지 보낼지
        self.summary = None  # 유지 구간이 끝나거나 끊길 때 남기는 라이브니스 요약 한 줄 (--show-scores로 출력)
        self.timing = None  # [AI 추가] 261105 촬영 시작 → 임베딩 전송 시간 측정 (Capture.timing_line)
        self._reset_hold()

    def start(self, mode, step):
        if mode == "verify" or step == "front":
            self.done_steps = {}
        self.mode, self.step = mode, step
        self.fail_code, self.fail_until = None, 0.0
        self._reset_hold()
        # [AI 추가] 261105 촬영 한 번(로그인 1회 · 등록 각도 1개)의 시간 기록
        self.timing = {"mode": mode, "t0": time.monotonic(), "first_face": None, "hold": None, "restarts": 0,
                       "frames": 0, "detect_ms": [], "embed_ms": []}

    # [AI 추가] 261105
    def timing_stats(self, now):
        """
        촬영 시작 → 임베딩 전송까지 걸린 시간 (ms). verify 결과 메시지에 실어 화면 → api 로그로 넘긴다.
        total = before_hold(자세 잡기 전·끊겨서 다시 센 시간) + hold(3초 유지, 실제 값)
        """
        t = self.timing
        if not t:
            return None
        total = (now - t["t0"]) * 1000
        hold = (t["hold"] or 0.0) * 1000
        avg = lambda xs: round(float(np.mean(xs)), 1) if xs else None
        return {"mode": t["mode"], "step": self.step, "total_ms": round(total, 1), "before_hold_ms": round(total - hold, 1),
                "hold_ms": round(hold, 1),
                "first_face_ms": round(t["first_face"] * 1000, 1) if t["first_face"] is not None else None,
                "restarts": t["restarts"], "frames": t["frames"], "embed_frames": len(t["embed_ms"]),
                "detect_avg_ms": avg(t["detect_ms"]), "embed_avg_ms": avg(t["embed_ms"])}

    # [AI 추가] 261105 
    @staticmethod
    def timing_line(s):
        """[AI 추가] 261105 timing_stats 를 카메라 서버 콘솔에 한 줄로."""
        sec = lambda v: f"{v / 1000:.2f}s" if v is not None else "-"
        ms = lambda v: f"{v:.0f}ms" if v is not None else "-"
        return (f"[face timing] mode={s['mode']} step={s['step']} total={sec(s['total_ms'])} "
                f"before_hold={sec(s['before_hold_ms'])} hold={sec(s['hold_ms'])} first_face={sec(s['first_face_ms'])} "
                f"restarts={s['restarts']} frames={s['frames']} detect_avg={ms(s['detect_avg_ms'])} "
                f"embed_avg={ms(s['embed_avg_ms'])} (embed {s['embed_frames']}장)")

    def cancel(self):
        self.mode = None
        self.done_steps = {}  # 등록 도중 취소하면 앞서 찍은 단계도 버린다

    def _reset_hold(self):
        self.hold_start = None
        self.last_good = None
        self.anchor = None
        self.embeddings = []
        self.live_scores = []  # 유지 구간에서 라이브니스를 판정한 프레임(통과·NOT_LIVE)의 점수
        self.not_live = 0

    def feed(self, code, face, now, live_score=None):
        """code·face는 judge(frame, faces, self.step, self.anchor)의 결과. 통과한 face에는 임베딩이 있어야 한다.

        live_score는 그 프레임의 라이브니스 점수(얼굴이 잘려 판정 못 하면 None).
        프레임 하나는 GRACE_SECONDS 봐주기로 넘어가도, 유지 구간 전체의 NOT_LIVE 비율로 다시 판정한다.
        사진은 통과·NOT_LIVE가 섞여 나와서 프레임 단위로만 보면 3초를 채울 수 있었다.
        """
        if self.mode is None:
            return []
        if now < self.fail_until:
            # 유지가 끊긴 직후. MOVED처럼 원인이 바로 사라지는 코드는 한 번만 보내면 화면에 0.05초만 떠서
            # 사용자가 이유를 못 읽으므로, 잠시 같은 코드를 계속 보내고 그다음에 다시 센다.
            return [self._status(self.fail_code, 0.0)]
        if code is None:
            if self.hold_start is None:
                self.hold_start, self.anchor = now, _center(face)
            self.last_good = now
            self.embeddings.append(face.normed_embedding)
        elif self.hold_start is None:
            return [self._status(code, 0.0)]  # ④ 안내 신호: NO_FACE, TOO_FAR 등 문제 코드
        elif now - self.last_good > GRACE_SECONDS:
            return self._break_hold(code, now)  # ④ 안내 신호: 유지가 끊김 (진행률은 0부터 다시)

        if live_score is not None and code in (None, "NOT_LIVE"):
            self.live_scores.append(live_score)
            self.not_live += code == "NOT_LIVE"
        progress = min(1.0, (now - self.hold_start) / HOLD_SECONDS)
        if progress < 1.0 or len(self.embeddings) < MIN_FRAMES:
            return [self._status("HOLDING", progress)]  # ④ 진행률: 자세 유지 중, 3초 기준 0.0~1.0
        if self.live_scores and self.not_live / len(self.live_scores) > MAX_NOT_LIVE_RATIO:
            return self._break_hold("NOT_LIVE", now)  # 3초는 채웠지만 구간 전체로 보면 사진·화면으로 판단
        if self.timing:  # [AI 추가] 261105 
            self.timing["hold"] = now - self.hold_start  # [AI 추가] 261105 실제 유지 시간 (3초 + 프레임 간격)
        return self._finish_step()

    def _break_hold(self, code, now):
        if self.timing:  # [AI 추가] 261105 
            self.timing["restarts"] += 1  # [AI 추가] 261105 유지가 끊겨 처음부터 다시 센 횟수
        self.summary = self._hold_summary(f"끊김 {code}")
        self._reset_hold()
        self.fail_code, self.fail_until = code, now + FAIL_SHOW_SECONDS
        return [self._status(code, 0.0)]

    def _hold_summary(self, result):
        if not self.live_scores:
            return None
        n = len(self.live_scores)
        return (f"[유지 구간] {result} · 라이브니스 프레임 {n}개 · NOT_LIVE {self.not_live / n:.0%}"
                f" · 평균 {np.mean(self.live_scores):.2f} / 최저 {min(self.live_scores):.2f}")

    def _status(self, code, progress):
        return {"type": "status", "code": code, "progress": round(progress, 2), "step": self.step}

    def _finish_step(self):
        self.summary = self._hold_summary("촬영 끝")
        # 프레임마다 조금씩 다른 임베딩을 평균 내서 흔들림을 줄인다.
        embedding = normalized_mean(self.embeddings)
        mode, step = self.mode, self.step
        self.mode = None
        self._reset_hold()
        if mode == "verify":
            return [{"type": "result", "mode": "verify", "embedding": embedding}]

        self.done_steps[step] = embedding
        messages = [{"type": "step_done", "step": step}]
        if all(s in self.done_steps for s in STEPS):
            # 백엔드는 회원당 임베딩 1개만 저장하므로 세 각도를 여기서 합친다 (face_embedding.capture_registration_embedding과 같은 방식)
            combined = normalized_mean([self.done_steps[s] for s in STEPS])
            messages.append({"type": "result", "mode": "register", "embedding": combined})
            self.done_steps = {}
        return messages


def _score_line(face, code):
    """--show-scores 한 줄: 기준값을 맞출 때 판정이 아슬아슬했는지 보려고 쓴다."""
    live = face.get("liveness")
    live = "-" if live is None else "잘림" if live["live_score"] is None else f"{live['live_score']:.2f}"
    brightened = " (보정)" if MIN_BRIGHTNESS <= face.brightness < BRIGHTEN_BELOW else ""
    return (f"밝기 {face.brightness:5.1f}{brightened} · 과노출 {face.overexposed:4.0%} · 검출 {face.det_score:.2f} · 라이브니스 {live}"
            f" · {code or 'OK'}")


def create_app(camera_index, allowed_origins, show_scores=False):
    camera = Camera(camera_index)
    model_ready = threading.Event()
    holder = {}

    def load_model():
        # 라이브니스 없이는 사진으로도 로그인되므로, 못 불러오면 서버를 끈다
        try:
            holder["model"] = build_app(MODULES, addons=["liveness"])
            if "liveness" not in holder["model"].addons:
                raise RuntimeError("라이브니스 애드온이 없어요 (insightface>=2.0 필요)")
        except Exception:
            traceback.print_exc()
            print("얼굴 모델(라이브니스 포함)을 불러오지 못해 카메라 프로그램을 끕니다.")
            os._exit(1)
        model_ready.set()
        print("얼굴 모델 준비 완료")

    threading.Thread(target=load_model, daemon=True).start()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    # DNS 리바인딩 방지: 127.0.0.1/localhost 이름으로 온 요청만 받는다
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.get("/preview.mjpg")
    async def preview():
        async def frames():
            seq = 0
            while True:
                got = await asyncio.to_thread(camera.wait_frame, seq)
                if got is None:
                    continue
                seq, frame = got
                ok, jpeg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                if ok:
                    yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + jpeg.tobytes() + b"\r\n"
                await asyncio.sleep(1 / PREVIEW_FPS)

        return StreamingResponse(frames(), media_type="multipart/x-mixed-replace; boundary=frame",
                                 headers={"Cache-Control": "no-store"})

    async def analyze(ws, capture):
        """촬영이 끝나거나 취소될 때까지 새 프레임마다 판단해서 화면에 보낸다."""
        seq = 0
        last_print = 0.0
        try:
            while capture.mode is not None:
                # 2. 카메라 영상을 본다: while 루프를 통해 새 프레임이 올 때마다 한 장씩 판단 (실시간)
                got = await asyncio.to_thread(camera.wait_frame, seq)
                if got is None:
                    capture.cancel()
                    await ws.send_json({"type": "error", "code": "CAMERA_ERROR"})
                    return
                seq, frame = got
                t_det = time.perf_counter()  # [AI 추가] 261105 검출·각도·라이브니스 시간
                faces, frame = await asyncio.to_thread(detect, holder["model"], frame)
                detect_ms = (time.perf_counter() - t_det) * 1000  # [AI 추가] 261105 
                code, face = judge(frame, faces, capture.step, capture.anchor)  # 3. 얼굴 상태 판단 (judge 안의 ③-1~4)
                if show_scores and faces and time.monotonic() - last_print >= 0.5:
                    last_print = time.monotonic()
                    print(_score_line(faces[0], code))
                embed_ms = None  # [AI 추가] 261105 
                if code is None:
                    t_emb = time.perf_counter()  # [AI 추가] 261105 임베딩(recognition) 시간
                    await asyncio.to_thread(embed, holder["model"], frame, face)
                    embed_ms = (time.perf_counter() - t_emb) * 1000  # [AI 추가] 261105 
                if capture.mode is None:
                    return
                if capture.timing:  # [AI 추가] 261105
                    t = capture.timing
                    t["frames"] += 1
                    t["detect_ms"].append(detect_ms)
                    if embed_ms is not None:
                        t["embed_ms"].append(embed_ms)
                    if faces and t["first_face"] is None:
                        t["first_face"] = time.monotonic() - t["t0"]

                # 4. 판단 결과를 안내 신호·진행률 메시지로 바꿔(Capture.feed) 화면에 보낸다
                # 안내 신호: Capture.feed(): 문제 코드를 보내고 진행률을 0으로 되돌림
                # 진행률: Capture.feed(): HOLDING과 3초 기준 0.0~1.0
                live = faces[0].liveness if faces else None
                live_score = live["live_score"] if live else None
                for message in capture.feed(code, face, time.monotonic(), live_score):
                    if message["type"] in ("result", "step_done") and capture.timing:  # [AI 추가] 261105 임베딩 전송 직전
                        stats = capture.timing_stats(time.monotonic())
                        if message["type"] == "result":
                            message["timing"] = stats  # 화면이 대조 요청 헤더(X-Face-Timing)로 api 에 넘긴다
                        print(Capture.timing_line(stats), flush=True)
                        capture.timing = None
                    if message["type"] == "result":  # [백엔드 추가] 261222 — 보안 점검 B: 서버가 확인할 서명
                        message["proof"] = face_proof(message["mode"], message["embedding"])
                    await ws.send_json(message)
                if capture.summary:
                    if show_scores:
                        print(capture.summary)
                    capture.summary = None
        except asyncio.CancelledError:
            raise
        except WebSocketDisconnect:
            pass
        except Exception:
            traceback.print_exc()
            capture.cancel()
            with contextlib.suppress(Exception):  # 연결이 이미 끊겼으면 보낼 곳이 없다
                await ws.send_json({"type": "error", "code": "CAMERA_ERROR"})

    @app.websocket("/face")
    async def face(ws: WebSocket):
        # 같은 PC에서 열린 다른 웹페이지가 붙어서 임베딩을 가져가지 못하게, 허용한 화면 주소만 받는다
        if ws.headers.get("origin") not in allowed_origins:
            await ws.close(code=1008)
            return
        await ws.accept()
        await asyncio.to_thread(model_ready.wait)
        # [백엔드 수정] 261118 0이 아니라 접속 시점의 seq부터 기다리게 해서, "한 번이라도 됐으면 영원히 ok"가 아니라
        # 지금 이 순간 웹캠이 실제로 새 프레임을 주는지를 매번 확인한다
        camera_ok = await asyncio.to_thread(camera.wait_frame, camera.current_seq) is not None
        await ws.send_json({"type": "ready"} if camera_ok else {"type": "error", "code": "CAMERA_ERROR"})

        capture = Capture()
        task = None
        try:
            while True:
                try:
                    message = json.loads(await ws.receive_text())
                except ValueError:
                    message = None
                kind = message.get("type") if isinstance(message, dict) else None
                mode = message.get("mode") if kind == "start" else None
                step = "front" if mode == "verify" else message.get("step") if mode == "register" else None

                if kind == "start" and step in STEPS:  # 1. 화면에서 "촬영 시작" 신호를(kind == "start") 받으면 analyze()를 돌린다
                    if task:
                        task.cancel()
                    capture.start(mode, step)
                    task = asyncio.create_task(analyze(ws, capture))
                elif kind == "cancel":
                    if task:
                        task.cancel()
                    capture.cancel()
                else:
                    await ws.send_json({"type": "error", "code": "BAD_REQUEST"})
        except WebSocketDisconnect:
            pass
        finally:
            if task:
                task.cancel()

    return app


# ── 여기부터 끝까지 --pose-check(각도 기준값 확인용) 전용. 키오스크 서버 동작과는 무관 ──

GRAY, GREEN, BLUE, RED, WHITE = (90, 90, 90), (0, 180, 0), (200, 120, 0), (0, 0, 200), (255, 255, 255)


def _draw_gauges(view, pitch, yaw):  # [각도 측정기] 화면 아래 좌우 막대 + 오른쪽 위아래 막대
    """거울 화면 위에 각도 막대를 그린다. 색 구간은 지금 기준값: 초록=정면 OK, 파랑=왼쪽/오른쪽 OK, 빨강=TOO_MUCH_ANGLE."""
    h, w = view.shape[:2]
    # 좌우(yaw) 막대 — 거울 화면이라 본인 왼쪽이 화면 왼쪽. 범위 ±60°
    y0, cx, scale = h - 40, w // 2, (w // 2 - 30) / 60
    x = lambda deg: int(cx - deg * scale)  # deg: 본인 기준 왼쪽으로 돌린 각도
    for lo, hi, color in ((-60, 60, RED), (-MAX_SIDE_YAW, MAX_SIDE_YAW, GRAY),
                          (MIN_SIDE_YAW, MAX_SIDE_YAW, BLUE), (-MAX_SIDE_YAW, -MIN_SIDE_YAW, BLUE),
                          (-MAX_FRONT_YAW, MAX_FRONT_YAW, GREEN)):
        cv2.rectangle(view, (x(lo), y0), (x(hi), y0 + 16), color, -1)
    for deg in (-40, -20, 0, 20, 40):
        cv2.putText(view, f"{abs(deg)}", (x(deg) - 8, y0 + 34), cv2.FONT_HERSHEY_SIMPLEX, 0.4, WHITE, 1)
    cv2.putText(view, "L", (x(60) - 4, y0 - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.6, WHITE, 2)
    cv2.putText(view, "R", (x(-60) - 6, y0 - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.6, WHITE, 2)
    mx = x(float(np.clip(yaw * YAW_SIGN, -60, 60)))
    cv2.line(view, (mx, y0 - 8), (mx, y0 + 24), WHITE, 3)

    # 위아래(pitch) 막대 — 오른쪽 세로. 범위 ±40°
    x0, cy, pscale = w - 30, h // 2, (h // 2 - 70) / 40
    y = lambda deg: int(cy - deg * pscale)
    cv2.rectangle(view, (x0, y(40)), (x0 + 16, y(-40)), GRAY, -1)
    cv2.rectangle(view, (x0, y(MAX_PITCH)), (x0 + 16, y(-MAX_PITCH)), GREEN, -1)
    my = y(float(np.clip(pitch, -40, 40)))
    cv2.line(view, (x0 - 8, my), (x0 + 24, my), WHITE, 3)


def _print_pose_records(records):
    """f/l/r로 기록한 각도 통계. 기준값을 이 분포에 맞춰 고르면 된다."""
    print("\n=== 기록한 각도 (좌우: 본인 기준 왼쪽이 +) ===")
    print(f"지금 기준: 정면 |좌우|<={MAX_FRONT_YAW}, 옆 {MIN_SIDE_YAW}~{MAX_SIDE_YAW}, |위아래|<={MAX_PITCH}")
    for step in STEPS:
        poses = records[step]
        if not poses:
            print(f"{step:5s}: 기록 없음")
            continue
        yaws = [yaw * YAW_SIGN for _pitch, yaw in poses]
        pitches = [pitch for pitch, _yaw in poses]
        passed = sum(check_angle(step, (pitch, yaw, 0)) is None for pitch, yaw in poses)
        print(f"{step:5s}: {len(poses)}개 · 좌우 min {min(yaws):+.0f} / mean {np.mean(yaws):+.0f} / max {max(yaws):+.0f}"
              f" · 위아래 min {min(pitches):+.0f} / max {max(pitches):+.0f} · 지금 기준 통과 {passed}/{len(poses)}")


def pose_check(camera_index):
    """웹캠 창에 고개 각도(숫자·막대)와 각 단계 판정을 띄운다. 기준값(MAX_FRONT_YAW 등)을 맞출 때 쓴다.

    "정면을 봐 주세요 / 왼쪽으로 살짝 / 오른쪽으로 살짝"이라고 했을 때 사람들이 실제로 돌리는 각도를
    f/l/r 키로 기록해 두면, q로 끝낼 때 단계별 통계를 출력한다.
    """
    model = build_app(MODULES)
    cap = cv2.VideoCapture(camera_index, cv2.CAP_DSHOW)
    recent = collections.deque(maxlen=10)  # 한 프레임은 흔들려서 최근 10프레임 평균으로 기록한다
    records = {step: [] for step in STEPS}
    keys = {ord('f'): "front", ord('l'): "left", ord('r'): "right"}
    print("f/l/r: 지금 각도를 정면/왼쪽/오른쪽으로 기록 · q: 끝내고 통계 보기")
    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                raise RuntimeError("Failed to grab frame")
            faces, _ = detect(model, frame)
            view = cv2.flip(frame, 1)  # 화면처럼 거울로 보여 준다 (판단은 원본으로 했음)
            lines = []  # [화면 텍스트] 왼쪽 위에 한 줄씩 찍을 내용
            if faces:
                pitch, yaw, _roll = (float(v) for v in faces[0].pose)
                recent.append((pitch, yaw))

                side = "L" if yaw * YAW_SIGN > 0 else "R"
                updown = "UP" if pitch * PITCH_SIGN > 0 else "DOWN"
                lines.append(f"yaw {abs(yaw):.0f} {side}   pitch {abs(pitch):.0f} {updown}")  # [화면 텍스트] 1줄: 지금 각도 숫자
                brightened = " (gamma)" if MIN_BRIGHTNESS <= faces[0].brightness < BRIGHTEN_BELOW else ""
                lines.append(f"bright {faces[0].brightness:.1f}{brightened}   over {faces[0].overexposed:.0%}")  # [화면 텍스트] 2줄: 보정 전 밝기·과노출  # [AI 추가] 261102
                _draw_gauges(view, pitch, yaw)  # [각도 측정기] 카메라에서 막대로 표시
            else:
                recent.clear()
            # [화면 텍스트] 3~5줄: 단계별 판정 (OK 또는 WRONG_ANGLE 같은 코드)
            lines += [f"{step}: {judge(frame, faces, step)[0] or 'OK'}" for step in STEPS]
            # [화면 텍스트] 마지막 줄: f/l/r로 기록한 개수와 키 안내
            lines.append(f"rec  f:{len(records['front'])} l:{len(records['left'])} r:{len(records['right'])}"
                         "   (f/l/r record, q quit)")
            for i, line in enumerate(lines):  # [화면 텍스트] 실제로 찍는 부분
                cv2.putText(view, line, (10, 30 + 28 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
            cv2.imshow("Pose check", view)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord('q'), 27):
                break
            if key in keys and recent:
                pitch, yaw = np.mean(recent, axis=0)
                records[keys[key]].append((float(pitch), float(yaw)))
                print(f"기록 {keys[key]}: 좌우 {yaw * YAW_SIGN:+.0f} · 위아래 {pitch:+.0f}")
    finally:
        cap.release()
        cv2.destroyAllWindows()
        _print_pose_records(records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--camera", type=int, default=0, help="웹캠 번호")
    parser.add_argument("--port", type=int, default=PORT)
    # 예전 실행 명령이 깨지지 않게 받아만 둔다. 라이브니스는 이 값과 상관없이 항상 켜져 있다
    parser.add_argument("--liveness", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--pose-check", action="store_true")
    parser.add_argument("--show-scores", action="store_true", help="촬영 중 밝기·검출·라이브니스 점수를 0.5초마다 출력")
    args = parser.parse_args()

    if args.pose_check:
        pose_check(args.camera)
    else:
        # uvicorn은 WebSocket 라이브러리가 없어도 그냥 뜨고, /face 연결에 404만 돌려줘서 원인을 알기 어렵다
        if importlib.util.find_spec("websockets") is None and importlib.util.find_spec("wsproto") is None:
            raise SystemExit("WebSocket 라이브러리가 없어요. pip install -r face/requirements.txt 후 다시 켜 주세요.")
        origins = {o.strip() for o in os.environ.get("FACE_ALLOWED_ORIGINS", DEFAULT_ORIGINS).split(",") if o.strip()}
        print(f"ws://{HOST}:{args.port}/face  ·  http://{HOST}:{args.port}/preview.mjpg  ·  허용 화면: {sorted(origins)}")
        if not FACE_CAMERA_SECRET:  # [백엔드 추가] 261222 — 보안 점검 B
            print("경고: FACE_CAMERA_SECRET 이 없어 결과에 서명을 못 붙입니다. 서버가 얼굴 로그인·등록을 거절합니다(PIN 은 됨).")
        uvicorn.run(create_app(args.camera, origins, args.show_scores), host=HOST, port=args.port, log_level="warning")
