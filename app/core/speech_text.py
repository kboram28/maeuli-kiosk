"""화면에 보여주는 문장을 음성 합성(TTS)에 넘기기 좋은 "읽기용 문장"으로 바꾸는 도구. [AI 추가] 260930

MeloTTS 한국어 전처리는 숫자를 제대로 읽지 못한다.
  - 쉼표마다 문장을 끊어서 "13,470원" 이 "13," / "470원" 으로 갈라진다 ("7,000원" 은 "칠, 원" 이 된다).
  - 숫자 바로 뒤에 년·월·일·개처럼 단위로 알아보는 말이 붙어 있을 때만 제대로 읽고,
    나머지("2026-10-05", "2팩", "3판")는 한 자리씩 읽는다.
그래서 합성 서버에 보내기 전에 숫자를 모두 한글로 풀어 쓴다. 화면 자막은 원래 문장을 그대로 쓴다.
"""
import re

_DIGIT_NAMES = "영일이삼사오육칠팔구"
_PHONE_DIGIT_NAMES = "공일이삼사오육칠팔구"  # 전화번호의 0 은 "공"
_SMALL_UNITS = ["", "십", "백", "천"]
_BIG_UNITS = ["", "만", "억", "조"]

_NATIVE_ONES = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"]
_NATIVE_TENS = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"]

_MONTH_NAMES = {6: "유월", 10: "시월"}

# "한, 두, 세" 로 세는 단위. 긴 말이 먼저 맞도록 길이 순으로 둔다.
# "개월"·"개입"·"시간 아닌 시"처럼 뒤에 다른 말이 붙어 뜻이 달라지는 경우는 아래 정규식에서 뺀다.
_NATIVE_COUNTERS = sorted([
    "개", "팩", "판", "묶음", "포대", "포기", "포", "병", "봉지", "봉", "박스", "상자", "통", "캔",
    "마리", "용기", "롤", "장", "잔", "그릇", "송이", "단", "모", "줄", "켤레", "벌", "권", "곳",
    "가지", "명", "분", "사람", "살", "시간", "달", "군데",
], key=len, reverse=True)

# 숫자 뒤에 붙은 영문 단위
_ENGLISH_UNITS = [
    ("kg", "킬로그램"), ("mg", "밀리그램"), ("g", "그램"),
    ("ml", "밀리리터"), ("l", "리터"),
    ("km", "킬로미터"), ("cm", "센티미터"), ("mm", "밀리미터"), ("m", "미터"),
]


def read_sino(number: int) -> str:
    """13470 -> "만삼천사백칠십" (일, 이, 삼 ... 으로 읽기)"""
    if number == 0:
        return "영"

    parts = []
    group_index = 0
    while number > 0:
        number, group = divmod(number, 10000)
        if group:
            text = ""
            for position in range(3, -1, -1):
                digit = group // (10 ** position) % 10
                if digit == 0:
                    continue
                # "일십", "일백", "일천" 이 아니라 "십", "백", "천"
                text += ("" if digit == 1 and position > 0 else _DIGIT_NAMES[digit]) + _SMALL_UNITS[position]
            # "일만" 이 아니라 "만"
            if group == 1 and group_index == 1:
                text = ""
            parts.append(text + _BIG_UNITS[group_index])
        group_index += 1

    return "".join(reversed(parts))


def read_native(number: int) -> str:
    """2 -> "두", 12 -> "열두", 20 -> "스무" (단위 앞에서 한, 두, 세 ... 로 읽기). 100 이상은 일, 이, 삼 으로 읽는다."""
    if number <= 0 or number >= 100:
        return read_sino(number)
    if number == 20:
        return "스무"
    return _NATIVE_TENS[number // 10] + _NATIVE_ONES[number % 10]


def _read_digits(digits: str, names: str = _DIGIT_NAMES) -> str:
    return "".join(names[int(d)] for d in digits)


def _read_number(digits: str) -> str:
    # "007" 처럼 0 으로 시작하면 값이 아니라 번호이므로 한 자리씩 읽는다
    if len(digits) > 1 and digits.startswith("0"):
        return _read_digits(digits)
    return read_sino(int(digits))


def to_speech_text(text: str) -> str:
    """화면용 문장 -> 읽기용 문장. 숫자는 남기지 않고 모두 한글로 바꾼다."""
    if not text:
        return text

    # 1. 천 단위 쉼표 없애기: "13,470원" -> "13470원"
    text = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", text)

    # 2. 전화번호: "010-1234-5678" -> "공일공, 일이삼사, 오육칠팔"
    text = re.sub(
        r"(?<!\d)(0\d{1,2})-(\d{3,4})-(\d{4})(?!\d)",
        lambda m: ", ".join(_read_digits(g, _PHONE_DIGIT_NAMES) for g in m.groups()),
        text,
    )

    # 3. 날짜: "2026-10-05", "2026.10.05", "2026/10/05" -> "2026년 10월 5일"
    text = re.sub(
        r"(?<!\d)(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)",
        lambda m: f"{int(m[1])}년 {int(m[2])}월 {int(m[3])}일",
        text,
    )

    # 4. 시각: "14:30" -> "14시 30분", "9:00" -> "9시"
    text = re.sub(
        r"(?<!\d)(\d{1,2}):(\d{2})(?!\d)",
        lambda m: f"{int(m[1])}시" + (f" {int(m[2])}분" if int(m[2]) else ""),
        text,
    )

    # 5. 목록 기호와 괄호: 줄 앞의 "- " 는 빼고, "1. " 은 "일번, ", "(요청 접수)" 는 ", 요청 접수", 말 사이의 " - " 와 " / " 는 쉼표
    text = re.sub(r"(?m)^\s*[-•·]\s+", "", text)
    text = re.sub(r"(?m)^\s*(\d+)\.\s+", lambda m: f"{read_sino(int(m[1]))}번, ", text)
    text = re.sub(r"\s*[(\[]\s*", ", ", text)
    text = re.sub(r"\s*[)\]]", "", text)
    text = re.sub(r"\s+[-/·]\s+", ", ", text)

    # 6. 영문 단위와 기호: "1.8L" -> "1.8리터", "50%" -> "50퍼센트"
    for unit, name in _ENGLISH_UNITS:
        text = re.sub(rf"(?i)(?<=\d){unit}(?![a-z])", name, text)
    text = re.sub(r"(?<=\d)\s*%", "퍼센트", text)

    # 7. 소수: "1.8" -> "일점팔"
    text = re.sub(
        r"(?<!\d)(\d+)\.(\d+)(?!\d)",
        lambda m: f"{read_sino(int(m[1]))}점{_read_digits(m[2])}",
        text,
    )

    # 8. 달 이름: "6월" -> "유월", "10월" -> "시월"
    text = re.sub(
        r"(?<!\d)(\d{1,2})월",
        lambda m: _MONTH_NAMES.get(int(m[1]), read_sino(int(m[1])) + "월"),
        text,
    )

    # 9. 시각의 시: "2시" -> "두 시" (12 까지만. "14시" 는 "십사 시")
    text = re.sub(
        r"(?<!\d)(\d{1,2})시(?!간)",
        lambda m: (read_native(int(m[1])) if 1 <= int(m[1]) <= 12 else read_sino(int(m[1]))) + " 시",
        text,
    )

    # 10. 세는 단위: "2팩" -> "두 팩", "1묶음" -> "한 묶음", "3명" -> "세 명"
    def _count(m):
        number, counter = int(m[1]), m[2]
        # "30분" 은 시간의 분이라 "삼십 분" 으로 읽는다 (사람을 세는 "두 분" 과 구분할 수 없어 큰 수만 본다)
        if counter == "분" and number > 9:
            return f"{read_sino(number)} 분"
        return f"{read_native(number)} {counter}"

    counters = "|".join(_NATIVE_COUNTERS)
    text = re.sub(rf"(?<!\d)(\d+)\s?({counters})(?![월입])", _count, text)

    # 11. 남은 숫자는 모두 일, 이, 삼 으로: "13470원" -> "만삼천사백칠십원", "5일" -> "오일"
    text = re.sub(r"\d+", lambda m: _read_number(m[0]), text)

    # 12. 줄바꿈은 끊어 읽도록 마침표로 바꾼다
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    lines = [line if line[-1] in ".!?," else line + "." for line in lines]
    text = " ".join(lines)

    # 기호를 빼면서 생긴 겹친 쉼표·공백 정리
    text = re.sub(r"\s*,(\s*,)+", ",", text)
    text = re.sub(r"\s+([,.!?])", r"\1", text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    return text.strip(" ,")
