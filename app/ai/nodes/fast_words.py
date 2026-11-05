import re
from typing import Optional


# ── fast path [AI 추가] 261008 ──────────────────────────
# 품앗이·장터가 함께 쓰도록 pumasi.py 에서 옮김) [AI 수정] 261016
# 뜻이 분명한 짧은 말은 GPT 없이 규칙으로 처리한다 (공지 fast path 와 같은 방식).
# 아는 말(품앗이·보여줘·지원할래·첫 번째·거…)을 모두 지웠을 때 남는 말이 없을 때만 규칙으로 처리하고,
# 모르는 말이 남으면 조건·대상일 수 있으므로 기존 GPT 판단으로 넘긴다.
def fast_text(text: str) -> str:  # 공백·문장부호를 뺀 발화 ("첫 번째 거 할게!" -> "첫번째거할게")
    return re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")

def _fast_words(*words: str) -> re.Pattern:  # 긴 말부터 지우고, 말 뒤에 붙은 조사도 함께 지운다
    alternation = "|".join(sorted(map(re.escape, set(words)), key=len, reverse=True))
    return re.compile(f"(?:{alternation})(?:은|는|이|가|을|를|도|만|좀|들|에|로|으로)?")

def normalize_ordinal_text(text: str) -> str:
    """
    번호/서수 선택 발화의 STT 오인식·오타를 보정한다.
    예:
    - 첫 번쨰거 -> 첫번째거
    - 첫번재거 -> 첫번째거
    - 두번재 -> 두번째
    """
    t = fast_text(text)

    replacements = {
        "쨰": "째",
        "번재": "번째",
        "번쨰": "번째",
    }
    
    for wrong, correct in replacements.items():
        t = t.replace(wrong, correct)

    return t

# 목록에서 번호로 고르기 ("1번", "첫 번째 거 할게", "두 번째 걸로", "마지막 거")
ORDINAL_WORDS = {
    "첫번째": 1, "첫째": 1, "첫번": 1, "두번째": 2, "둘째": 2, "세번째": 3, "셋째": 3, "네번째": 4, "넷째": 4,
    # 음성 인식이 숫자를 한글로 적는 경우 ("일 번"). "이번"은 '이번 주'와 헷갈려서 넣지 않는다 [AI 추가] 261008
    "일번": 1, "삼번": 3, "사번": 4, "오번": 5,
    "다섯번째": 5, "다섯째": 5, "여섯번째": 6, "일곱번째": 7, "여덟번째": 8, "아홉번째": 9, "열번째": 10,
    "마지막": -1, "맨끝": -1, "맨마지막": -1,
}
ORDINAL_RE = re.compile(
    r"(\d{1,2})번째|(\d{1,2})번|" + "|".join(sorted(ORDINAL_WORDS, key=len, reverse=True))
)

def parse_order(text: str, filler_re: re.Pattern) -> Optional[int]:  # [AI 수정] 261105
    """발화가 번호 하나 + 아는 말로만 되어 있으면 그 번호(1부터, 마지막은 -1). 아니면 None."""
    t = normalize_ordinal_text(text)
    matches = list(ORDINAL_RE.finditer(t))
    if len(matches) != 1:
        return None

    m = matches[0]
    if filler_re.sub("", t[:m.start()] + t[m.end():]):  # 번호 말고 모르는 말이 남았다 -> GPT 로
        return None

    number = m.group(1) or m.group(2)
    return int(number) if number else ORDINAL_WORDS[m.group(0)]

def _fast_alternation(words) -> str:  # 긴 말부터 맞춘다
    return "|".join(sorted(map(re.escape, words), key=len, reverse=True))

def pick_by_order(order: int, items: list[dict]) -> Optional[dict]:
    if order == -1:
        return items[-1] if items else None
    return items[order - 1] if 1 <= order <= len(items) else None

def is_plain_request(text: str, filler_re: re.Pattern) -> bool:  # 아는 말만으로 된 발화 (조건·대상이 없다)
    return not filler_re.sub("", fast_text(text))


SELECT_COMMON_WORDS = (
    "거", "것", "꺼", "걸", "그", "이거", "그거", "요", "품앗이", "선택", "선택할게", "골라", "고를게",
    "해줘", "해주세요", "해", "줘", "주세요", "응", "네", "그래", "좋아",
    # 번호 바로 뒤에 붙는 말과 말버릇 ("1번이요", "첫 번째로", "저는 첫 번째 거요", "그럼 2번") [AI 추가] 261008
    "이요", "이에요", "예요", "에요", "이야", "야", "로", "으로", "저는", "저", "나는", "난", "그럼", "그러면",
    "그냥", "음", "어", "예", "할게요", "할게", "할래요", "할래", "해볼게", "해볼래", "하고싶어요", "하고싶어",
)

# 취소를 그만두는 말 ("됐어", "그냥 둘래", "취소 안 할래") [AI 추가] 261008
CANCEL_STOP_RE = re.compile(
    r"됐어|됐다|됐습니다|됐고|그냥둘래|그냥둬|그냥놔|그대로둘래|그대로둬|냅둘래|냅둬|놔둘래|놔둬|"
    r"안취소|취소안|취소하지말|취소하지않|취소말|그만둘래|관둘래"
)