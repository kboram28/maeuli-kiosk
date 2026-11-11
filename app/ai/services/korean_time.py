import re
from typing import Optional

# [AI 추가] 261111 FE 261111 요청 ②
# # 모집 시간: 시작·끝 시각 # #
# 오전·오후·종일 버튼이 없어져(11/09) 모집은 말한 시각으로 정한다. 아래 REQUEST_TIME_SLOT_RE 는 목록 검색(「오전에 하는 거」)에만 쓴다.
# [AI 수정] 261111 말에서 시각을 찾는 일은 GPT(PumasiRequestInfo)가 하고, 여기서는 계산만 한다.
# 서버(POST /help-requests)는 아직 time_slot 만 받아서, 시작·끝 시각이 다 있으면 time_slot 을 계산해 함께 둔다 (Front recruitTime.js 와 같은 규칙).
REQUEST_TIME_SLOTS = {"하루종일": "ALL_DAY", "종일": "ALL_DAY", "오전": "MORNING", "아침": "MORNING", "오후": "AFTERNOON"}
REQUEST_TIME_SLOT_RE = re.compile("|".join(sorted(REQUEST_TIME_SLOTS, key=len, reverse=True)))

def clock_minutes(value) -> Optional[int]:  # "9:30" · "09:30" -> 570. 알 수 없으면 None
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::\d{2})?", str(value or "").strip())
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return int(m.group(1)) * 60 + int(m.group(2))

def clock_text(minutes: int) -> str:  # 570 -> "09:30"
    return f"{minutes // 60 % 24:02d}:{minutes % 60:02d}"

def _clock(period: Optional[str], h: int, minute: int = 0, start: Optional[str] = None) -> Optional[str]:  # [AI 수정] 261111 정규식 결과 대신 GPT 가 나눈 값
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