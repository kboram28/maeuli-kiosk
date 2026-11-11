import re
from datetime import datetime, timedelta
from typing import Optional

from app.core.time import now_kst

REQUEST_RELATIVE_DAYS = {"그제": -2, "어제": -1, "오늘": 0, "내일": 1, "모레": 2, "글피": 3}
WEEKDAY_INDEX = {d: i for i, d in enumerate("월화수목금토일")}
REQUEST_DATE_RE = re.compile(
    r"(?P<iy>\d{4})[-./](?P<im>\d{1,2})[-./](?P<id>\d{1,2})"
    r"|(?:(?P<y>\d{4})년)?(?P<m>\d{1,2})월(?P<d>\d{1,2})일"
    r"|(?P<sm>\d{1,2})/(?P<sd>\d{1,2})"
    r"|(?P<rel>" + "|".join(REQUEST_RELATIVE_DAYS) + r")"
    r"|(?P<week>이번주|다음주|담주)?(?P<wd>[월화수목금토일])요일"
)

# [AI 추가] 261104 「7일」처럼 일만 말한 날짜 (모집할 때만 쓴다. 목록 고르기(find_list_filter)는 지난 날짜를 찾을 수도 있어 쓰지 않는다)
# 「11월 7일」의 7일은 위 REQUEST_DATE_RE 가 맡으므로 앞에 숫자·월·/ 이 붙으면 아니다.
# 마감일(「17일까지」)·기간(「2일 동안」「3일간」)·상대 날짜(「3일 뒤」)는 작업 날짜가 아니므로 받지 않는다.
REQUEST_DAY_ONLY_RE = re.compile(r"(?<![\d월/.\-])(?P<od>\d{1,2})일(?!까지|동안|간|째|이내|안에|전|뒤|후|마다|만에)")

def infer_year(month: int, day: int, today) -> Optional[datetime]:
    """연도 없이 말한 날짜. 한 달 넘게 지난 날짜면 내년으로 본다 (12월에 '1월 5일'). 없는 날짜면 None."""
    for year in (today.year, today.year + 1):
        try:
            candidate = datetime(year, month, day).date()
        except ValueError:
            return None
        if (today - candidate).days <= 31:
            return candidate
    return candidate

def day_only_date(day: int, today) -> tuple[Optional[datetime], str]:  # [AI 추가] 261104
    """「7일」처럼 일만 말한 날짜: 다가오는 그 날. (날짜 또는 None(없는 날짜), 안내 문장용 말 「11월 7일」)
    - 오늘이 그 날이면 오늘로 본다 -> check_request_values 가 「오늘은 모집할 수 없어요」로 안내한다 (말없이 다음 달로 넘기지 않는다)
    - 이번 달에 이미 지났으면 다음 달
    - 그 달에 없는 날이면 None -> 「11월 31일은 없는 날짜예요」 (있는 다음 달로 넘기지 않는다)"""
    year, month = today.year, today.month
    if day < today.day:
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    said = f"{month}월 {day}일"
    try:
        return datetime(year, month, day).date(), said
    except ValueError:
        return None, said

def _resolve_request_date(m: re.Match, today) -> tuple[Optional[datetime], str]:  # 날짜 표현 하나 -> (날짜 또는 None(없는 날짜), 안내 문장용 말)
    if m.re is REQUEST_DAY_ONLY_RE:  # [AI 추가] 261104
        return day_only_date(int(m.group("od")), today)
    try:
        if m.group("iy"):
            day = datetime(int(m.group("iy")), int(m.group("im")), int(m.group("id"))).date()
        elif m.group("m"):
            day = (datetime(int(m.group("y")), int(m.group("m")), int(m.group("d"))).date() if m.group("y")
                   else infer_year(int(m.group("m")), int(m.group("d")), today))
        elif m.group("sm"):
            day = infer_year(int(m.group("sm")), int(m.group("sd")), today)
        elif m.group("rel"):
            day = today + timedelta(days=REQUEST_RELATIVE_DAYS[m.group("rel")])
        else:  # 요일: '이번 주/다음 주'는 월요일부터 일요일까지, 그냥 '화요일'은 오늘 뒤 가장 가까운 그 요일
            index = WEEKDAY_INDEX[m.group("wd")]
            if m.group("week"):
                monday = today - timedelta(days=today.weekday()) + timedelta(days=0 if m.group("week") == "이번주" else 7)
                day = monday + timedelta(days=index)
            else:
                day = today + timedelta(days=(index - today.weekday() - 1) % 7 + 1)
    except ValueError:
        day = None
    said = f"{m.group('m')}월 {m.group('d')}일" if m.group("m") else m.group(0)  # 안내 문장용 ("2월 30일")
    return day, said

def _is_plain_weekday(m: re.Match) -> bool:  # 「수요일」만 (「다음 주 수요일」은 그 자체로 날짜라 아니다)
    return m.re is REQUEST_DATE_RE and bool(m.group("wd")) and not m.group("week")

def find_request_date(t: str, day_only: bool = False) -> Optional[dict]:  # [AI 추가] 261104 take_request_date 에서 나눔
    """t 에 날짜가 딱 하나 있으면 {"day": 날짜 또는 None(없는 날짜), "said": 안내 문장용 말, "rest": 날짜를 지운 나머지,
    "weekday": 날짜와 함께 말한 요일(0=월) 또는 None, "day_only": 「7일」 꼴이면 True}. 없거나 여럿이면 None.
    - day_only=True 면 「7일」처럼 일만 말한 날짜도 날짜로 센다 (모집할 때만)
    - 날짜와 요일을 같이 말하면(「11월 7일 토요일」「7일 수요일」) 요일이 달라도 날짜를 기준으로 한다.
      요일이 다른지는 02 확인 단계(/api/ai/keywords, request_date_check)가 미리 묻는다."""
    matches = list(REQUEST_DATE_RE.finditer(t))
    if day_only:
        matches += list(REQUEST_DAY_ONLY_RE.finditer(t))
    weekdays = [m for m in matches if _is_plain_weekday(m)]
    dates = [m for m in matches if not _is_plain_weekday(m)]
    if len(dates) == 1 and len(weekdays) == 1:  # 날짜 + 요일
        m, used = dates[0], [dates[0], weekdays[0]]
        weekday = WEEKDAY_INDEX[weekdays[0].group("wd")]
    elif len(matches) == 1:
        m, used, weekday = matches[0], matches, None
    else:
        return None

    rest = t
    for u in sorted(used, key=lambda u: u.start(), reverse=True):
        rest = rest[:u.start()] + rest[u.end():]
    day, said = _resolve_request_date(m, now_kst().date())
    return {"day": day, "said": said, "rest": rest, "weekday": weekday, "day_only": m.re is REQUEST_DAY_ONLY_RE}

def take_request_date(t: str, day_only: bool = False):  # [AI 수정] 261104
    """t 에 날짜가 딱 하나 있으면 (날짜 또는 None(없는 날짜), 그 날짜를 지운 나머지, 원래 표현). 없거나 여럿이면 None.
    day_only=True 면 「7일」처럼 일만 말한 날짜도 날짜로 센다 (모집할 때만)"""
    found = find_request_date(t, day_only)
    return None if found is None else (found["day"], found["rest"], found["said"])