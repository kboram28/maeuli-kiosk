"""백엔드 매칭 임계값을 맞추기 위한 얼굴 임베딩 샘플 수집.

사용법:
    python face/collect_samples.py --name jiwon --count 3   # 한 사람 샘플 3개 찍기
    python face/collect_samples.py --report                 # 모은 샘플끼리 유사도 보기

결과는 face/samples/face_samples.json 에 쌓인다. 얼굴 생체정보이므로 git에 올리지 말 것.
"""
import argparse
import itertools
import json
from datetime import datetime
from pathlib import Path

import numpy as np

SAMPLES_PATH = Path(__file__).parent / "samples" / "face_samples.json"


def load_samples():
    if SAMPLES_PATH.exists():
        return json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))
    return {"model": "buffalo_m", "normalized": True, "samples": []}


def save_samples(data):
    SAMPLES_PATH.parent.mkdir(parents=True, exist_ok=True)
    SAMPLES_PATH.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def collect(name, count):
    from face_embedding import capture_embedding  # report만 볼 때는 모델을 안 불러오도록

    data = load_samples()
    for i in range(count):
        print(f"[{name}] sample {i + 1}/{count}: 카메라를 보고 SPACE를 누르세요 (매번 각도·표정을 조금씩 바꿔 주세요)")
        embedding = capture_embedding()
        if embedding is None:
            print("취소됨")
            break
        data["samples"].append({"name": name,
                                "captured_at": datetime.now().isoformat(timespec="seconds"),
                                "embedding": embedding})
        save_samples(data)
    print(f"저장 위치: {SAMPLES_PATH} (총 {len(data['samples'])}개)")


def report():
    """같은 사람끼리 / 다른 사람끼리 코사인 유사도 분포를 보여 준다."""
    samples = load_samples()["samples"]
    if len(samples) < 2:
        print("샘플이 2개 이상 필요해요")
        return

    same, diff = [], []
    for a, b in itertools.combinations(samples, 2):
        similarity = float(np.dot(a["embedding"], b["embedding"]))  # 둘 다 정규화돼 있어 내적 = 코사인 유사도
        (same if a["name"] == b["name"] else diff).append(similarity)

    for label, values in (("같은 사람", same), ("다른 사람", diff)):
        if values:
            print(f"{label}: {len(values)}쌍, min {min(values):.3f} / mean {np.mean(values):.3f} / max {max(values):.3f}")
        else:
            print(f"{label}: 쌍 없음")
    if same and diff:
        print(f"→ 임계값은 {max(diff):.3f} 초과 ~ {min(same):.3f} 이하 사이에서 고르면 이 샘플들은 모두 맞게 판정돼요")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", help="샘플 주인 이름 (같은 사람은 같은 이름)")
    parser.add_argument("--count", type=int, default=3)
    parser.add_argument("--report", action="store_true")
    args = parser.parse_args()

    if args.report:
        report()
    elif args.name:
        collect(args.name, args.count)
    else:
        parser.error("--name 또는 --report 를 지정하세요")
