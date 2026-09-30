# -*- coding: utf-8 -*-
"""시연 전에 자주 나오는 고정 문구를 미리 합성해서 TTS 캐시(Redis)를 채워 둔다.

같은 문장·속도는 캐시에서 즉시 나오므로(실측 0.03초, 새로 합성하면 약 5~8초),
시연 시작 전에 한 번 돌려두면 이 문구들이 나올 때는 기다림이 거의 없다.

실행: python scripts/warm_tts_cache.py [--base http://211.233.192.254/api]
(기본은 로컬 http://localhost:8000/api. 시연 전 클라우드에도 한 번 더 --base로 돌려야 한다)
"""
import argparse
import time

import requests

KIOSK_KEY = "dev-kiosk-key"

# 화면·상황에 관계없이 자주 나오는 고정 문구들.
# 새 고정 문구가 생기면 여기에 한 줄만 추가하면 된다.
PHRASES = [
    # 대화 종료
    "종료하시겠어요?",
    "네, 계속 이용하시면 돼요.",
    "네, 알겠어요. 다음에 또 말씀해 주세요.",
    # 오류·안내
    "잠시 문제가 생겼어요. 조금 뒤 다시 말씀해 주세요.",
    "화면을 누르면 시작돼요.",
    # 본인 확인 안내 (여러 기능에서 공통으로 씀)
    "주문은 본인 확인을 하신 뒤에 할 수 있어요.",
    "주문 내역은 본인 확인을 하신 뒤에 볼 수 있어요.",
    "주문 취소는 본인 확인을 하신 뒤에 할 수 있어요.",
    "품앗이 지원은 본인 확인을 하신 뒤에 할 수 있어요. 목록은 볼 수 있어요.",
    "품앗이 모집은 본인 확인을 하신 뒤에 할 수 있어요.",
    "품앗이 지원 취소는 본인 확인을 하신 뒤에 할 수 있어요.",
    # 장터
    "현재 주문 가능한 상품이 없어요.",
    "현재 장바구니에 담긴 상품이 없어요.",
    "찾으시는 상품을 말씀해 주세요.",
    "어떤 상품을 주문하시겠어요?",
    "현재 예정된 이동장터 방문 일정이 없어요.",
    "아직 장터에 주문하신 내역이 없어요.",
    "취소할 물건을 확인할 수 없어요.",
    "알겠어요. 주문은 그대로 둘게요.",
    # 품앗이
    "현재 지원 가능한 품앗이가 없습니다.",
    "지금 취소할 수 있는 품앗이 지원이 없어요.",
    "이미 이 품앗이에 지원하셨어요.",
    "알겠어요. 품앗이 지원은 그대로 둘게요.",
    "취소할 품앗이를 확인할 수 없어요.",
    "품앗이는 언제 진행하실 건가요?",
    # 공지
    "해당 마을 소식을 찾지 못했어요.",
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://localhost:8000/api")
    args = parser.parse_args()

    ok, fail = 0, 0
    t0 = time.perf_counter()
    for text in PHRASES:
        last_error = None
        for attempt in range(2):  # 첫 시도가 타임아웃 등으로 실패하면 한 번 더 시도
            try:
                r = requests.post(f"{args.base}/tts", json={"text": text, "speed": 1.0},
                                   headers={"X-Kiosk-Key": KIOSK_KEY}, timeout=45)
                r.raise_for_status()
                ok += 1
                print(f"[OK] {text}")
                last_error = None
                break
            except Exception as e:
                last_error = e
        if last_error is not None:
            fail += 1
            print(f"[FAIL] {text} -> {last_error}")
    elapsed = time.perf_counter() - t0
    print(f"\n완료: {ok}개 성공, {fail}개 실패, 총 {elapsed:.1f}초")


if __name__ == "__main__":
    main()
