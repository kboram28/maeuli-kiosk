import re
from typing import Optional

# [AI 추가] 261111 FE 261111 요청 ②
# # 모집 시간: 시작·끝 시각 # #
# 오전·오후·종일 버튼이 없어져(11/09) 모집은 말한 시각으로 정한다. 아래 REQUEST_TIME_SLOT_RE 는 목록 검색(「오전에 하는 거」)에만 쓴다.
# [AI 수정] 261112 틀에 맞는 답(「A부터 B까지」)만 rule-based 방식(CLOCK_RE)으로 읽고, 판단이 필요한 말은 LLM(PumasiRequestInfo)이 나눈다. 계산은 convert_to_24hour.
# 서버(POST /help-requests)는 아직 time_slot 만 받아서, 시작·끝 시각이 다 있으면 time_slot 을 계산해 함께 둔다 (Front recruitTime.js 와 같은 규칙).
REQUEST_TIME_SLOTS = {"하루종일": "ALL_DAY", "종일": "ALL_DAY", "오전": "MORNING", "아침": "MORNING", "오후": "AFTERNOON"}
REQUEST_TIME_SLOT_RE = re.compile("|".join(sorted(REQUEST_TIME_SLOTS, key=len, reverse=True)))

# [AI 추가] 261112 시각 「오전 10시」「열한 시 반」「열 시쯤」. 키워드 확인 창의 시간 칩과 /ai/chat 시간 단계가 같이 쓴다
CLOCK_HOUR_WORDS = ("열두", "열한", "열", "아홉", "여덟", "일곱", "여섯", "다섯", "네", "세", "두", "한")
CLOCK_RE = re.compile(
    r"(?:(?P<p>새벽|아침|오전|낮|점심|오후|저녁|밤)\s*|(?<=부터)|(?<=에서)|(?<=-)|(?<![가-힣\d]))"  # 시간대가 없으면 앞말에 붙은 숫자가 아니어야 한다 (「부터5시」는 된다)
    rf"(?P<h>\d{{1,2}}|{'|'.join(CLOCK_HOUR_WORDS)})\s*시(?!\s*간)"  # 「한 시간」은 시각이 아니다
    r"(?:\s*(?P<half>반)|\s*(?P<m>\d{1,2})\s*분)?"
    r"(?:\s*(?:쯤|경|정도))?"  # [AI 추가] 261112 "열 시쯤"은 10시로 본다
)
CLOCK_HOURS = {w: i for i, w in enumerate(reversed(CLOCK_HOUR_WORDS), start=1)}  # [AI 추가] 261112 한 -> 1 ... 열두 -> 12
def match_to_24hour(m: re.Match, start: Optional[str] = None) -> Optional[str]:  # [AI 추가] 261112 CLOCK_RE 한 개 -> "HH:MM"
    raw = m.group("h")
    hour = int(raw) if raw.isdigit() else CLOCK_HOURS[raw]
    minute = 30 if m.group("half") else int(m.group("m") or 0)
    return convert_to_24hour(m.group("p"), hour, minute, start)

TIME_START_MARKS = ("부터", "에서", "-")
TIME_MARK_RE = re.compile(r"부터|에서|까지|-")
def take_time_answer(t: str, end_expected: bool = False, start_time: Optional[str] = None):  # [AI 추가] 261112
    # 시간을 물었을 때 사용자가 "A부터 B까지" 처럼 정해진 형식으로 말했는지 확인하고, 그렇게했으면 여기에서 시작과 끝 시각을 추출하는 함수
    # 그렇지 않으면 None 취급 -> LLM에게 분석을 맡김
    """시간을 물었을 때 틀에 맞는 답 -> ({"start_time"?, "end_time"?}, 시각을 지운 나머지). 아니면 None (LLM 이 나눈다).
    「A부터 B까지」 「A부터」 「B까지」 「A」(시작을 묻는 중이면 시작, 끝을 묻는 중이면 끝).
    시각이 셋 이상이거나, 두 시각 사이에 다른 말이 있거나, 「A까지 B부터」처럼 순서가 다르면 None."""
    matches = list(CLOCK_RE.finditer(t))
    if not 1 <= len(matches) <= 2:
        return None
    marks = [TIME_MARK_RE.match(t, m.end()) for m in matches]
    if len(matches) == 2:
        a, b = matches
        if not marks[0] or marks[0].group() not in TIME_START_MARKS or marks[0].end() != b.start():
            return None
        if marks[1] and marks[1].group() != "까지":
            return None
        start = match_to_24hour(a)
        values = {"start_time": start, "end_time": match_to_24hour(b, start)}
    else:
        mark = marks[0].group() if marks[0] else None
        if mark == "까지" or (mark is None and end_expected):
            values = {"end_time": match_to_24hour(matches[0], start_time)}
        else:
            values = {"start_time": match_to_24hour(matches[0])}
    if None in values.values():
        return None
    rest = t
    for m, mark in reversed(list(zip(matches, marks))):
        rest = rest[:m.start()] + rest[(mark.end() if mark else m.end()):]
    return values, rest

def clock_minutes(value) -> Optional[int]:  # "9:30" · "09:30" -> 570. 알 수 없으면 None
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::\d{2})?", str(value or "").strip())
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return int(m.group(1)) * 60 + int(m.group(2))

def clock_text(minutes: int) -> str:  # 570 -> "09:30"
    return f"{minutes // 60 % 24:02d}:{minutes % 60:02d}"

def convert_to_24hour(period: Optional[str], h: int, minute: int = 0, start: Optional[str] = None) -> Optional[str]:  # [AI 수정] 261111 정규식 결과 대신 GPT 가 나눈 값
    """말한 시간대·시·분 -> "HH:MM". start 가 있으면(끝 시각) 오전·오후를 안 말했을 때 시작보다 늦은 쪽으로 본다."""
    if not (0 <= minute <= 59 and 0 <= h <= 24):
        return None
    if period:
        if not 1 <= h <= 12:
            return None
        if period in ("새벽", "아침", "오전"):
            hour = h % 12  # 오전 12시 -> 0시
        elif period in ("낮", "점심"):
            hour = h if h >= 11 else h + 12  # 낮 12시 -> 12시, 낮 2시 -> 14시
        elif period == "밤":
            hour = 0 if h == 12 else (h if h <= 4 else h + 12)  # 밤 12시 -> 0시, 밤 1시 -> 1시, 밤 10시 -> 22시
        else:  # 오후·저녁
            hour = h if h == 12 else h + 12
    elif h > 12:  # 「14시」
        hour = h % 24
    elif start and (s := clock_minutes(start)) is not None:  # 끝 시각: 시작보다 늦은 쪽 (오후 2시부터 5시 -> 17시)
        later = [x for x in (h % 12, h % 12 + 12) if x * 60 + minute > s]
        hour = later[0] if later else h % 12  # 늦은 쪽이 없으면 다음 날 (밤 10시부터 2시 -> 2시)
    else:  # 오전·오후를 안 말한 시작 시각: 1~6시는 오후로 본다 (새벽 일은 「새벽」이라고 말한다)
        hour = h + 12 if 1 <= h <= 6 else h % 24
    return clock_text(hour * 60 + minute)

# [AI 추가] 261112 읽는 글자: Front recruitTime.js clockText·rangeText 와 같다 (키워드 확인 창의 시간 칩·확인 음성)
def clock_words(value) -> str:  # "10:00" -> "오전 10시", "12:00" -> "낮 12시", "00:00" -> "밤 12시", "19:30" -> "오후 7시 30분"
    minutes = clock_minutes(value)
    if minutes is None:
        return ""
    hour, minute = divmod(minutes, 60)
    part = "낮" if hour == 12 else "밤" if hour == 0 else ("오전" if hour < 12 else "오후")
    hour12 = 12 if hour == 0 else hour - 12 if hour > 12 else hour
    return f"{part} {hour12}시" + (f" {minute}분" if minute else "")

def time_range_words(start, end) -> str:  # "오전 10시 ~ 오전 11시", 자정을 넘기면 "오후 10시 ~ 다음 날 오전 2시"
    a, b = clock_minutes(start), clock_minutes(end)
    if a is None or b is None:
        return ""
    next_day = b < a and b != 0  # 끝이 딱 자정이면 그날 「밤 12시」로 끝난다
    return f"{clock_words(start)} ~ {'다음 날 ' if next_day else ''}{clock_words(end)}"

NIGHT_START_MINUTES = 18 * 60  # 다음 날로 넘기는 일은 저녁 6시 이후에 시작할 때만 (Front isValidRange)
def valid_time_range(start: str, end: str) -> bool:  # 같으면 안 되고, 다음 날로 넘기면 저녁 6시 이후 시작 (Front isValidRange)
    a, b = clock_minutes(start), clock_minutes(end)
    return a is not None and b is not None and a != b and (b > a or a >= NIGHT_START_MINUTES)

TIME_SLOT_LABELS = {"MORNING": "오전", "AFTERNOON": "오후", "ALL_DAY": "종일"}
def time_slot_for_range(start: str, end: str) -> dict:  # 서버용 time_slot (Front slotForRange 와 같은 규칙)
    a, b = clock_minutes(start), clock_minutes(end)
    if b < a:  # 다음 날로 넘기는 밤 일: 서버에 「저녁」 값이 생기기 전까지 오후로
        code = "AFTERNOON" if a >= 12 * 60 else "ALL_DAY"
    elif b <= 12 * 60:
        code = "MORNING"
    elif a >= 12 * 60:
        code = "AFTERNOON"
    else:
        code = "ALL_DAY"
    return {"code": code, "label": TIME_SLOT_LABELS[code]}