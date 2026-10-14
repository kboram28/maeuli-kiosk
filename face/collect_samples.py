"""백엔드 매칭 임계값을 맞추기 위한 얼굴 임베딩 샘플 수집.

사용법:
    python face/collect_samples.py --name jiwon --count 3   # 한 사람 샘플 3개 찍기 (SPACE로 5장 평균)
    python face/collect_samples.py --report                 # 모은 샘플끼리 유사도 보기

    # 실제 키오스크와 같은 방식(camera_server.py가 떠 있어야 함). 결과는 face_samples_server.json에 따로 쌓인다
    python face/collect_samples.py --via-server --name jiwon --mode register --count 1   # 등록: 정면·왼쪽·오른쪽
    python face/collect_samples.py --via-server --name jiwon --mode verify --count 3     # 로그인: 정면 3초
    python face/collect_samples.py --via-server --report                                # 등록 vs 로그인 비교 포함

결과는 face/samples/ 에 쌓인다. 얼굴 생체정보이므로 git에 올리지 말 것.
"""
import argparse
import itertools
import json
from datetime import datetime
from pathlib import Path

import numpy as np

SAMPLES_PATH = Path(__file__).parent / "samples" / "face_samples.json"
SERVER_SAMPLES_PATH = Path(__file__).parent / "samples" / "face_samples_server.json"  # 예전(SPACE) 방식과 섞지 않는다
BACKEND_MAX_DISTANCE = 0.55  # 백엔드 identity.face_match_max_distance (app/core/app_config.py). 코사인 거리 = 1 - 유사도


def load_samples(path):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {"model": "buffalo_m", "normalized": True, "samples": []}


def save_samples(data, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def collect(name, count, via_server, mode):
    # report만 볼 때는 모델·연결을 안 불러오도록 여기서 import
    if via_server:
        from server_client import capture_via_server
        capture = lambda: capture_via_server(mode)
        path = SERVER_SAMPLES_PATH
    else:
        from face_embedding import capture_embedding
        capture = capture_embedding
        path = SAMPLES_PATH

    data = load_samples(path)
    for i in range(count):
        if via_server:
            input(f"\n[{name}] {mode} {i + 1}/{count}: 카메라 앞에 서서 Enter (매번 한 발 물러났다가 다시 서 주세요)")
        else:
            print(f"[{name}] sample {i + 1}/{count}: 카메라를 보고 SPACE를 누르세요 (매번 각도·표정을 조금씩 바꿔 주세요)")
        embedding = capture()
        if embedding is None:
            print("취소됨")
            break
        sample = {"name": name, "captured_at": datetime.now().isoformat(timespec="seconds"), "embedding": embedding}
        if via_server:
            sample["mode"] = mode
        data["samples"].append(sample)
        save_samples(data, path)
    print(f"저장 위치: {path} (총 {len(data['samples'])}개)")


def _print_stats(label, values):
    if values:
        print(f"{label}: {len(values)}쌍, min {min(values):.3f} / mean {np.mean(values):.3f} / max {max(values):.3f}")
    else:
        print(f"{label}: 쌍 없음")


def report(path):
    """같은 사람끼리 / 다른 사람끼리 코사인 유사도 분포를 보여 준다."""
    samples = load_samples(path)["samples"]
    if len(samples) < 2:
        print("샘플이 2개 이상 필요해요")
        return

    same, diff = [], []
    for a, b in itertools.combinations(samples, 2):
        similarity = float(np.dot(a["embedding"], b["embedding"]))  # 둘 다 정규화돼 있어 내적 = 코사인 유사도
        (same if a["name"] == b["name"] else diff).append(similarity)

    print("[모든 샘플 쌍]")
    _print_stats("같은 사람", same)
    _print_stats("다른 사람", diff)
    if same and diff:
        print(f"→ 임계값은 {max(diff):.3f} 초과 ~ {min(same):.3f} 이하 사이에서 고르면 이 샘플들은 모두 맞게 판정돼요")

    # 실제 서비스에서 비교하는 건 "DB에 저장된 등록 임베딩 vs 지금 찍은 로그인 임베딩"이다
    registers = [s for s in samples if s.get("mode") == "register"]
    verifies = [s for s in samples if s.get("mode") == "verify"]
    if not (registers and verifies):
        return
    same, diff = [], []
    for r, v in itertools.product(registers, verifies):
        similarity = float(np.dot(r["embedding"], v["embedding"]))
        (same if r["name"] == v["name"] else diff).append(similarity)

    min_similarity = 1 - BACKEND_MAX_DISTANCE
    print("\n[등록 vs 로그인 — 실제 판정과 같은 조합]")
    _print_stats("같은 사람", same)
    _print_stats("다른 사람", diff)
    print(f"백엔드 기준(거리 {BACKEND_MAX_DISTANCE} 이하 = 유사도 {min_similarity:.2f} 이상이면 같은 사람)으로 보면:")
    print(f"  같은 사람인데 실패(→ PIN으로 넘어감):        {sum(s < min_similarity for s in same)}/{len(same)}")
    print(f"  다른 사람인데 통과(→ 남의 계정으로 로그인됨): {sum(s >= min_similarity for s in diff)}/{len(diff)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", help="샘플 주인 이름 (같은 사람은 같은 이름)")
    parser.add_argument("--count", type=int, default=3)
    parser.add_argument("--report", action="store_true")
    parser.add_argument("--via-server", action="store_true",
                        help="camera_server.py로 찍기 (실제 키오스크 방식). 샘플 파일도 face_samples_server.json을 쓴다")
    parser.add_argument("--mode", choices=("verify", "register"), default="verify",
                        help="--via-server일 때: verify=로그인(정면 3초), register=등록(정면·왼쪽·오른쪽)")
    args = parser.parse_args()

    if args.report:
        report(SERVER_SAMPLES_PATH if args.via_server else SAMPLES_PATH)
    elif args.name:
        collect(args.name, args.count, args.via_server, args.mode)
    else:
        parser.error("--name 또는 --report 를 지정하세요")
