# 한국어 수사 -> 정수 [AI 추가] 261011
# "스무", "서른두", "이십삼", "백이십삼", "천" 처럼 수를 이루는 낱말(형태소)을 이어 붙인 말을 숫자로 바꾼다.
# 아래 표는 수 체계를 이루는 기본 낱말 전부다 (고유어 1~9·10 단위 낱말, 한자어 1~9·십·백·천).
# "스물한", "백이십" 같은 조합은 표에 넣지 않고 규칙으로 계산한다. 읽을 수 없으면 None (억지로 만들지 않는다).
import re
from typing import Optional

KOREAN_COUNT_UNITS = {"한": 1, "하나": 1, "두": 2, "둘": 2, "세": 3, "셋": 3, "석": 3, "네": 4, "넷": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9}
KOREAN_COUNT_TENS = {"열": 10, "스무": 20, "스물": 20}

NATIVE_UNITS = {"하나": 1, "한": 1, "둘": 2, "두": 2, "셋": 3, "세": 3, "넷": 4, "네": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9}
NATIVE_TENS = {"열": 10, "스물": 20, "스무": 20, "서른": 30, "마흔": 40, "쉰": 50, "예순": 60, "일흔": 70, "여든": 80, "아흔": 90}
SINO_DIGITS = {"일": 1, "이": 2, "삼": 3, "사": 4, "오": 5, "육": 6, "칠": 7, "팔": 8, "구": 9}
SINO_UNITS = {"십": 10, "백": 100, "천": 1000}

_MORPHEMES = sorted({**NATIVE_UNITS, **NATIVE_TENS, **SINO_DIGITS, **SINO_UNITS}, key=len, reverse=True)
# 수사로 읽힐 수 있는 덩어리 (정규식에서 "번째", "개" 앞에 붙여 쓴다). 실제로 수가 되는지는 normalize 가 판단한다
KOREAN_NUMBER_PATTERN = f"(?:{'|'.join(_MORPHEMES)})+"

REQUEST_HEADCOUNT_RE = re.compile(  # [AI 추가] 261104 
    r"(?P<n>\d{1,3})(?P<u1>명|사람|분)?"
    r"|(?P<k>(?:열|스무|스물)?(?:" + "|".join(sorted(KOREAN_COUNT_UNITS, key=len, reverse=True)) + r")|열|스무|스물)"
    r"(?P<u2>명|사람|분)?"
)

def _tokenize(text: str) -> Optional[list[str]]:  # 긴 낱말부터 ("일흔" 을 "일"+"흔" 으로 자르지 않게)
    tokens, i = [], 0
    while i < len(text):
        word = next((w for w in _MORPHEMES if text.startswith(w, i)), None)
        if word is None:
            return None
        tokens.append(word)
        i += len(word)
    return tokens

def normalize_korean_number(text: str) -> Optional[int]:
    """'3' -> 3, '스물한' -> 21, '이십삼' -> 23, '백이십삼' -> 123, '천' -> 1000, '백스물한' -> 121.

    한자어 한 글자('이', '사' ...)만 있으면 조사·다른 낱말과 헷갈리므로("이건", "사건") 수로 보지 않는다.
    """
    if text.isdigit():
        return int(text)
    tokens = _tokenize(text)
    if not tokens:
        return None

    # 1) 한자어 단위 부분: [일~구]? 천, [일~구]? 백, [일~구]? 십 — 단위는 큰 것부터 한 번씩만
    total, i, last_unit = 0, 0, 10_000
    while i < len(tokens):
        coef, j = 1, i
        if tokens[j] in SINO_DIGITS and j + 1 < len(tokens) and tokens[j + 1] in SINO_UNITS:
            coef, j = SINO_DIGITS[tokens[j]], j + 1
        unit = SINO_UNITS.get(tokens[j])
        if unit is None:
            break
        if unit >= last_unit:  # "십백", "백백"
            return None
        total, last_unit, i = total + coef * unit, unit, j + 1

    rest = tokens[i:]
    if not rest:
        return total
    # 2) 끝자리: 한자어 한 자리("이십삼"의 "삼") — 앞에 단위가 있을 때만
    if len(rest) == 1 and rest[0] in SINO_DIGITS:
        return total + SINO_DIGITS[rest[0]] if total else None
    # 3) 고유어 100 미만: [열~아흔]? [하나~아홉]? — 십 단위 뒤에는 올 수 없다 ("이십스물")
    if last_unit == 10:
        return None
    tens = NATIVE_TENS.get(rest[0], 0)
    rest = rest[1:] if tens else rest
    units = NATIVE_UNITS.get(rest[0], 0) if rest else 0
    rest = rest[1:] if units else rest
    if rest or not (tens or units):  # "두한", "스물서른"
        return None
    return total + tens + units
