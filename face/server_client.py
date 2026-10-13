"""camera_server.py에 화면(프론트) 대신 붙어서 임베딩 하나를 받아 오는 테스트용 클라이언트.

실제 키오스크와 같은 방식(3초 유지·등록 3단계)으로 뽑은 임베딩이 필요할 때 쓴다.
collect_samples.py / face_api.py 의 --via-server 가 이걸 부른다. camera_server.py가 먼저 떠 있어야 한다.
"""
import asyncio
import json

import websockets

SERVER_URL = "ws://127.0.0.1:8765/face"
ORIGIN = "http://localhost:5173"  # camera_server.py가 기본으로 허용하는 화면 주소

STEP_GUIDE = {"front": "정면을 봐 주세요", "left": "왼쪽으로 고개를 살짝 돌려 주세요",
              "right": "오른쪽으로 고개를 살짝 돌려 주세요"}


async def _capture(mode, url, origin):
    async with websockets.connect(url, origin=origin, max_size=None) as ws:
        message = json.loads(await ws.recv())
        if message["type"] != "ready":
            raise RuntimeError(f"카메라 프로그램이 준비되지 않았어요: {message}")

        steps = ("front",) if mode == "verify" else ("front", "left", "right")
        for step in steps:
            print(f"\n[{step}] {STEP_GUIDE[step]} — 3초 동안 그대로")
            start = {"type": "start", "mode": mode}
            if mode == "register":
                start["step"] = step
            await ws.send(json.dumps(start))

            last_code = None
            while True:
                message = json.loads(await ws.recv())
                if message["type"] == "status":
                    if message["code"] == "HOLDING":
                        bar = "#" * int(message["progress"] * 20)
                        print(f"\r  HOLDING [{bar:<20}] {message['progress']:.0%}   ", end="", flush=True)
                    elif message["code"] != last_code:
                        print(f"\r  {message['code']:<40}", end="", flush=True)
                    last_code = message["code"]
                elif message["type"] == "step_done" and message["step"] != "right":
                    break  # 다음 각도로. 등록 마지막 단계는 step_done 뒤에 result가 이어서 온다
                elif message["type"] == "result":
                    print("\n  촬영 끝")
                    return message["embedding"]
                elif message["type"] == "error":
                    raise RuntimeError(f"카메라 프로그램 오류: {message['code']}")


def capture_via_server(mode, url=SERVER_URL, origin=ORIGIN):
    """mode: "verify"(로그인, 정면 3초) 또는 "register"(정면·왼쪽·오른쪽 합친 1개). 512개 숫자 list를 반환한다.

    Ctrl+C로 취소하면 None. (연결이 끊기면 카메라 프로그램이 촬영을 알아서 멈춘다)
    """
    try:
        return asyncio.run(_capture(mode, url, origin))
    except KeyboardInterrupt:
        return None
    except OSError as e:
        raise RuntimeError(f"카메라 프로그램({url})에 연결할 수 없어요. python face/camera_server.py 를 먼저 켜 주세요.") from e


if __name__ == "__main__":
    embedding = capture_via_server("verify")
    print("Cancelled" if embedding is None else f"Got embedding: {len(embedding)} dims, first 5 = {embedding[:5]}")
