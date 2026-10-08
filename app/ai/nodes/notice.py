import re
import json
import requests
from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.core.config import settings
from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    NOTICE_CATEGORY_LABELS,  # [AI 추가] 260929
    NOTICE_SOURCE_LABELS,  # [AI 추가] 260929
    fetch_notice_list,
    fetch_notice_detail,
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925
from app.ai.services.list_filter import (  # 목록 검색 공통 도구 [AI 추가] 260929
    compact, describe_date_range, in_date_range, normalize_date_range, today_line, valid_day,
)


class VillageDecision(BaseModel):
    intent: Literal["NOTICE_BROWSE", "NOTICE_QUESTION"]  # 공지 목록, 특정 공지에 대한 질문
    notice_id: Optional[str] = Field(
        default=None,
        description=(
            "현재 제공된 공지 목록 중 사용자가 선택하거나 질문한 공지의 noticeId. "
            "특정 공지가 식별되지 않으면 null"
        ),
    )
    question: Optional[str] = None

village_router_model = model.with_structured_output(VillageDecision)

def source_tag(notice: dict) -> str:  # 예: "[마을이장] " — 출처를 모르면 빈 문자열 [AI 추가] 260929
    label = NOTICE_SOURCE_LABELS.get(notice.get("noticeSource"))
    return f"[{label}] " if label else ""

def build_notice_catalog(notice_list: list[dict]) -> str:
    if not notice_list:
        return "현재 조회된 공지가 없습니다."

    return "\n".join(
        f'{i+1}. {n["noticeId"]}: {source_tag(n)}'  # [AI 수정] 260929 "이장님이 올린 거" 도 고를 수 있게 출처 표시
        f'{n.get("title", "")} - {n.get("summary", "")}'
        for i, n in enumerate(notice_list)
    )

def validate_notice_id(notice_id: Optional[str], notice_list: list[dict]) -> Optional[str]:
    if not notice_id:
        return None

    valid_ids = {
        notice["noticeId"]
        for notice in notice_list
    }

    if notice_id in valid_ids:
        return notice_id

    return None

def resolve_notice_by_order(text: str, notice_list: list[dict]) -> Optional[str]:
    normalized = text.replace(" ", "")

    # 1) 숫자형 표현: "3번", "27번째", "103번 공지"
    match = re.search(r"(\d+)(?:번|번째)", normalized)

    if match:
        order = int(match.group(1))
        index = order - 1

        if 0 <= index < len(notice_list):
            return notice_list[index]["noticeId"]

        return None

    # 2) 자주 쓰는 한글 서수 표현만 보조
    korean_ordinals = {
        "첫번째": 1, "첫째": 1,
        "두번째": 2, "둘째": 2,
        "세번째": 3, "셋째": 3,
        "네번째": 4, "넷째": 4,
    }

    for expression, order in korean_ordinals.items():
        if expression in normalized:
            index = order - 1

            if 0 <= index < len(notice_list):
                return notice_list[index]["noticeId"]

    return None

# [AI 수정] 260929
VILLAGE_ROUTER_SYSTEM = '''
너는 마을정보 전문 에이전트다.

사용자 발화를 아래 의도 중 하나로 분류한다.

NOTICE_BROWSE:
- 마을 소식이나 공지 목록을 보고 싶어 함
- 키워드, 분류, 출처(지자체·이장님), 날짜·기간 조건으로 공지 목록을 추려 보고 싶어 함 (여러 개를 보여 달라는 요청)
- 예: "마을 소식 보여줘", "요즘 뭐 있어?", "복지 관련 공지만 보여줘", "노인 교육 소식 있나?",
      "이번 주에 올라온 공지 보여줘", "9월 10일부터 20일까지 공지", "이장님 공지 보여줘", "군청에서 온 공지만"

NOTICE_QUESTION:
- 현재 공지 목록에서 특정 공지를 선택함
- 특정 공지의 내용을 자세히 보고 싶어 함
- 특정 공지에 대해 질문함 (후속 질문 포함)
- 예: "누가 받을 수 있어?", "언제까지야?", "어디에서 해?", "첫 번째 거", "난방비 지원 보여줘", "얼마고?"

규칙:
- 현재 공지 목록은 사용자 메시지와 함께 별도로 제공된다.
- notice_id는 반드시 제공된 현재 공지 목록 안에 존재하는 ID만 선택한다.
- 특정 공지가 명확하면 반드시 그 공지의 noticeId를 반환한다.
- 특정 공지에 대한 짧은 후속 질문을 하면 해당 공지의 noticeId를 유지한다.
- 사용자가 구체적인 질문을 하면 question에 그 질문을 그대로 넣는다.
- 목록 중 공지 하나를 고르면 NOTICE_QUESTION, 조건에 맞는 공지들을 추려 달라고 하면 NOTICE_BROWSE 다.
'''

# 공지 목록 검색 [AI 추가] 260929
NOTICE_SHOW_LIMIT = 20  # 조건 검색 결과를 한 번에 보여줄 최대 개수
NOTICE_GROUP_SHOW_LIMIT = 5  # 지자체·마을이장·복지처럼 묶음째 물으면 최근 이만큼만 읽어 준다 (음성으로 너무 길지 않게) [AI 추가] 260930

# "복지 관련 공지만", "이번 주에 올라온 거", "9월 10일부터 20일까지" 처럼 조건을 말하면 목록을 추려서 보여준다.
# 날짜는 공지 원문에 적힌 일정(eventDate)이 있으면 그 날짜, 없으면 게시일(publishStart)로 본다.
class NoticeListFilter(BaseModel):
    keywords: list[str] = Field(default_factory=list)  # 제목·요약에 들어가야 하는 말 (모두 들어간 공지만)
    category: Optional[Literal["BUS", "WELFARE", "NOTICE", "LOCAL"]] = None
    # 공지 묶음: 지자체 / 마을이장 / 복지 — 공지 화면(C-01)의 세 묶음과 같다 [AI 수정] 260930
    # 복지(WELFARE)는 올린 곳이 아니라 복지 분류 공지 전체다 (이장님이 올린 복지 공지도 들어간다)
    source: Optional[Literal["LOCAL_GOV", "VILLAGE_HEAD", "WELFARE"]] = None
    date_from: Optional[str] = None  # YYYY-MM-DD (이 날부터)
    date_to: Optional[str] = None  # YYYY-MM-DD (이 날까지)

notice_list_filter_model = model.with_structured_output(NoticeListFilter)

NOTICE_GROUP_LABELS = {**NOTICE_SOURCE_LABELS, "WELFARE": "복지"}  # [AI 추가] 260930

NOTICE_LIST_FILTER_SYSTEM = """
너는 사용자가 마을 공지(마을 소식) 목록을 어떤 조건으로 추려 보고 싶은지 추출한다.

- keywords: 공지 제목·내용에 들어 있어야 하는 핵심 단어. 짧은 명사로 뽑는다.
  "노인 교육 소식 있나?" -> ["노인", "교육"], "난방비 관련 공지만" -> ["난방비"]
- category: 사용자가 분류를 콕 집어 말할 때만 고른다.
  버스·버스 시간 -> BUS, "공지사항만" -> NOTICE, "지역별 소식만" -> LOCAL
  복지는 category 가 아니라 source=WELFARE 다.
  단, "이장님이 올린 복지 공지"처럼 올린 곳(이장님·지자체)과 복지를 함께 말하면 source 는 올린 곳, category=WELFARE 로 쓴다.
  "마을 소식", "소식", "공지", "마을 공지" 는 목록 전체를 부르는 말이지 분류가 아니다. 이때는 null 이다.
  분류로 고른 말은 keywords 에 다시 넣지 않는다.
- source: 공지 묶음(지자체 공지 / 마을이장 공지 / 복지)을 콕 집어 말할 때만 고른다.
  이장님·이장·마을 이장이 올린 공지 -> VILLAGE_HEAD, 군청·면사무소·지자체·기관에서 온 공지 -> LOCAL_GOV,
  복지·복지 정보·복지 혜택·지원금 -> WELFARE
  "지역별 소식" 은 분류(category=LOCAL)이지 이장님 공지가 아니다.
  묶음으로 고른 말은 keywords 에 다시 넣지 않는다.
- date_from, date_to: 날짜 조건. 반드시 YYYY-MM-DD 로 쓴다.
  하루만 말하면 두 값을 같은 날로 쓴다. ("25일에 올라온 거" -> 둘 다 이번 달 25일)
  기간이면 시작일과 끝나는 날을 쓴다. ("10일부터 20일까지", "이번 주", "지난주", "이번 달")
  "최근 일주일" 은 오늘을 포함한 7일이다.
  한쪽만 말하면 그쪽만 쓴다. ("15일 이후" -> date_from 만, "20일까지" -> date_to 만)
  이번 주·지난주는 월요일부터 일요일까지로 본다.

"공지", "소식", "마을 소식", "목록", "보여줘", "관련", "요즘", "최근" 같은 말은 keywords 가 아니다.
사용자가 말하지 않은 조건은 추측하지 말고 비워 둔다.
"""  # [AI 수정] 260929

def extract_notice_list_filter(text: str) -> NoticeListFilter:
    found = notice_list_filter_model.invoke([
        {"role": "system", "content": NOTICE_LIST_FILTER_SYSTEM},
        {"role": "user", "content": f"{today_line()}\n사용자 발화: {text}"},
    ])
    found.date_from, found.date_to = normalize_date_range(found.date_from, found.date_to)
    found.keywords = [k.strip() for k in found.keywords if k and k.strip()]
    if found.category == "WELFARE" and not found.source:  # 복지를 분류로 골라도 복지 묶음으로 본다 [AI 추가] 260930
        found.category, found.source = None, "WELFARE"
    return found

def has_notice_filter(f: NoticeListFilter | None) -> bool:
    return bool(f and (f.keywords or f.category or f.source or f.date_from or f.date_to))  # [AI 수정] 260929


# ── 공지 fast path [AI 추가] 261007 ──────────────────────────
# 뜻이 분명한 짧은 요청은 LLM 없이 규칙으로 처리한다 (공지 안에서 LLM 을 2번 차례로 부르던 지연을 줄이려고).
# 아는 말(공지·보여줘·최근·3개·복지…)을 모두 지웠을 때 남는 말이 없을 때만 규칙으로 처리한다.
# "난방비 공지", "이번 주 공지" 처럼 모르는 말이 남으면 None 을 돌려주고 기존 LLM 이 읽는다.

NOTICE_FAST_KEYS = ("fast_filter", "requested_limit", "latest", "selection_only",)  # notice_context 에 실어 browse_notices_node 로 넘기는 값

def fast_text(text: str) -> str:  # 공백·문장부호를 뺀 발화 ("공지 3개만 보여줘?" -> "공지3개만보여줘")
    return re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")

def _fast_words(*words: str, particle: bool = True) -> re.Pattern:  # 긴 말부터 지우고, 말 뒤에 붙은 조사도 함께 지운다
    alternation = "|".join(sorted(map(re.escape, words), key=len, reverse=True))
    return re.compile(f"(?:{alternation})" + ("(?:은|는|이|가|을|를|도|만|좀|들)?" if particle else ""))

KOREAN_COUNTS = {"한": 1, "두": 2, "세": 3, "네": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10}
NOTICE_COUNT_RE = re.compile(r"(\d{1,2}|다섯|여섯|일곱|여덟|아홉|열|한|두|세|네)(?:개|건|가지)")

# 묶음(출처) 말 -> NoticeListFilter.source. "행정복지센터" 가 "복지" 로 읽히지 않도록 긴 말부터 본다
NOTICE_FAST_SOURCES = {
    "행정복지센터": "LOCAL_GOV", "면사무소": "LOCAL_GOV", "읍사무소": "LOCAL_GOV", "군청": "LOCAL_GOV", "지자체": "LOCAL_GOV",
    "마을이장님": "VILLAGE_HEAD", "마을이장": "VILLAGE_HEAD", "이장님": "VILLAGE_HEAD", "이장": "VILLAGE_HEAD",
    "복지정보": "WELFARE", "복지혜택": "WELFARE", "복지": "WELFARE",
}
NOTICE_FAST_SOURCE_WORD_RE = _fast_words(*NOTICE_FAST_SOURCES, particle=False)
NOTICE_FAST_SOURCE_RE = _fast_words(*NOTICE_FAST_SOURCES)
NOTICE_FAST_LATEST_RE = _fast_words("최근", "최신", "새로올라온", "새로운", "새로", "요즘")
NOTICE_FAST_NOUN_RE = _fast_words("공지사항", "공지", "소식")
NOTICE_FAST_FILLER_RE = _fast_words(  # 목록 요청에서 조건이 아닌 말
    "마을", "목록", "올라온", "전체", "전부", "거", "것", "좀", "만", "에서온", "에서", "올린",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "알려주세요", "알려줘요", "알려줘", "읽어주세요", "읽어줘", "들려줘", "줘",
    "있어요", "있어", "있나요", "있나", "있니", "뭐있어", "뭐",
)

def parse_fast_browse(text: str) -> Optional[dict]:
    t = fast_text(text)
    if "공지" not in t and "소식" not in t:
        return None

    requested_limit = None
    if m := NOTICE_COUNT_RE.search(t):
        n = int(m.group(1)) if m.group(1).isdigit() else KOREAN_COUNTS[m.group(1)]
        if n < 1:
            return None
        requested_limit = min(n, NOTICE_SHOW_LIMIT)
        t = t[:m.start()] + t[m.end():]

    sources = {NOTICE_FAST_SOURCES[w] for w in NOTICE_FAST_SOURCE_WORD_RE.findall(t)}
    if len(sources) > 1:  # "이장님이 올린 복지 공지" 처럼 묶음이 둘이면 LLM 이 source·category 를 나눠 읽는다
        return None
    t = NOTICE_FAST_SOURCE_RE.sub("", t)

    latest = bool(NOTICE_FAST_LATEST_RE.search(t))
    t = NOTICE_FAST_LATEST_RE.sub("", t)
    t = NOTICE_FAST_NOUN_RE.sub("", t)
    t = NOTICE_FAST_FILLER_RE.sub("", t)
    if t:  # 모르는 말이 남았다 -> 조건일 수 있으니 LLM 으로
        return None

    return {
        "intent": "NOTICE_BROWSE",
        "fast_filter": NoticeListFilter(source=sources.pop() if sources else None).model_dump(),
        "requested_limit": requested_limit,
        "latest": latest or requested_limit is not None,  # "공지 3개" 도 최근 3개로 본다
    }

# "첫 번째 거", "둘째 거", "3번 공지" — resolve_notice_by_order 가 읽는 표현만 받는다
NOTICE_FAST_ORDINAL_RE = re.compile(r"\d{1,3}번째|\d{1,3}번|첫번째|첫째|두번째|둘째|세번째|셋째|네번째|넷째")
NOTICE_FAST_ORDINAL_FILLER_RE = _fast_words(
    "그", "공지", "소식", "거", "것", "꺼", "걸", "자세히", "내용", "선택",
    "보여주세요", "보여줘요", "보여줘", "알려주세요", "알려줘요", "알려줘", "읽어주세요", "읽어줘", "볼래", "줘", "요",
)

def parse_fast_ordinal(text: str, shown: list[dict]) -> Optional[str]:
    t = fast_text(text)
    matches = NOTICE_FAST_ORDINAL_RE.findall(t)
    if len(matches) != 1:
        return None
    t = NOTICE_FAST_ORDINAL_FILLER_RE.sub("", t.replace(matches[0], ""))
    if t:
        return None
    return resolve_notice_by_order(text, shown)  # 목록 밖 번호면 None -> LLM

# 보고 있는 공지에 대한 짧은 질문 -> 공지 상세 항목. 문장 전체가 아래 모양일 때만 받는다 (re.fullmatch)
_Q_PREFIX = r"(?:그거|그건|이거|이건|거기|그공지는|그공지|그)?"
_Q_END = (r"(?:야|예요|에요|이야|이에요|이지|지|임|요|해|해요|하나|하나요|하니|하는데|하는거야|하는거예요|"
          r"돼|돼요|되나|되나요|니|냐|나|나요|어|어요|야해|야돼|야하나|야되나|해야해|해야돼|해야하나|"
          r"하면돼|하면돼요|하면되나|하면되나요)?")
NOTICE_FIELD_PATTERNS = [
    ("applicationDeadline", _Q_PREFIX + r"(?:신청|접수|마감)?(?:은|는|이)?언제까지" + _Q_END),
    ("applicationDeadline", _Q_PREFIX + r"(?:신청|접수)?마감(?:일)?(?:은|이)?언제" + _Q_END),
    ("applicationDeadline", _Q_PREFIX + r"언제까지(?:신청|접수)(?:해야|하면|할수있어|할수있나|하면돼)" + _Q_END),  # [AI 추가] 261007
    ("contact", _Q_PREFIX + r"(?:어디로|어디에|어디에다|누구한테|누구에게)(?:문의|연락|전화)" + _Q_END),
    ("contact", _Q_PREFIX + r"(?:문의처|연락처|전화번호|문의|연락)(?:는|은|가|이)?(?:어디|뭐|몇번|어떻게)?" + _Q_END),
    ("howToApply", _Q_PREFIX + r"(?:신청|접수)(?:은|는)?(?:어떻게|방법(?:은|이)?(?:뭐)?)" + _Q_END),
    ("howToApply", _Q_PREFIX + r"어떻게(?:신청|접수)" + _Q_END),
    ("eventPlace", _Q_PREFIX + r"(?:어디서|어디에서|어디)(?:열려|열리나|모여|모이나)?" + _Q_END),
    ("eventPlace", _Q_PREFIX + r"(?:장소|모이는곳|모이는데)(?:는|가|은|이)?(?:어디)?" + _Q_END),
    ("eventDate", _Q_PREFIX + r"(?:언제|며칠|몇시)(?:에)?(?:열려|열리나|모여|모이나)?" + _Q_END),
    ("eventDate", _Q_PREFIX + r"(?:날짜|일정|행사날짜|행사일)(?:는|은|가|이)?(?:언제|뭐|며칠)?" + _Q_END),
    ("targetConditions", _Q_PREFIX + r"누가(?:받아|받나|받을수있어|받을수있나|신청해|신청할수있어|신청할수있나|해당돼|해당되나|대상이야)(?:요|나요)?"),
    ("targetConditions", _Q_PREFIX + r"(?:대상|지원대상|신청대상|참여대상)(?:은|이|자는|자가)?(?:누구|뭐)?" + _Q_END),
    ("preparation", _Q_PREFIX + r"(?:준비물|챙길거|챙길것|가져갈거|가져갈것)(?:은|이|는)?(?:뭐|뭔데|있어|있나)?" + _Q_END),
    ("preparation", _Q_PREFIX + r"(?:뭘|뭐|뭐를|무엇을)(?:준비해|챙겨|가져가)" + _Q_END),
    ("cost", _Q_PREFIX + r"(?:얼마|비용|참가비|가격|돈)(?:은|는|이|가|도)?(?:얼마|들어|드나|내|있어|있나)?" + _Q_END),
]
NOTICE_FIELD_PATTERNS = [(field, re.compile(p)) for field, p in NOTICE_FIELD_PATTERNS]

def match_notice_field_question(text: str) -> Optional[str]:  # [AI 수정] 261007
    t = fast_text(text)

    # --------------------------------------------------
    # 1. 신청 마감
    # --------------------------------------------------
    # "언제까지 신청해야 돼?"
    # "신청 언제까지야?"
    # "접수 언제까지?"
    # "마감 언제야?"
    if "언제까지" in t:
        return "applicationDeadline"

    if "마감" in t and "언제" in t:
        return "applicationDeadline"

    # --------------------------------------------------
    # 2. 신청 방법
    # --------------------------------------------------
    if (
        ("신청" in t or "접수" in t)
        and any(word in t for word in ("어떻게", "방법"))
    ):
        return "howToApply"

    # --------------------------------------------------
    # 3. 장소
    # --------------------------------------------------
    if any(word in t for word in ("어디서", "어디에서", "장소", "모이는곳")):
        return "eventPlace"

    # --------------------------------------------------
    # 4. 대상
    # --------------------------------------------------
    if any(
        word in t
        for word in (
            "누가받아",
            "누가받나",
            "누가신청",
            "받을수있어",
            "받을수있나",
            "신청할수있어",
            "신청할수있나",
            "지원대상",
            "신청대상",
            "참여대상",
            "대상이야",
        )
    ):
        return "targetConditions"

    # --------------------------------------------------
    # 5. 준비물
    # --------------------------------------------------
    if any(
        word in t
        for word in (
            "준비물",
            "뭘준비",
            "뭐준비",
            "뭐를준비",
            "챙길거",
            "챙길것",
            "가져갈거",
            "가져갈것",
        )
    ):
        return "preparation"

    # --------------------------------------------------
    # 6. 비용
    # --------------------------------------------------
    if any(word in t for word in ("얼마", "비용", "참가비", "가격", "돈")):
        return "cost"

    # --------------------------------------------------
    # 7. 문의처
    # --------------------------------------------------
    if any(
        word in t
        for word in (
            "문의처",
            "연락처",
            "전화번호",
            "어디로문의",
            "어디에문의",
            "누구한테문의",
            "누구에게문의",
        )
    ):
        return "contact"

    # --------------------------------------------------
    # 8. 행사 일정
    # "언제 해?", "언제 열려?", "날짜가 언제야?"
    # 단, "언제까지"는 위에서 deadline으로 이미 처리됨
    # --------------------------------------------------
    if any(
        word in t
        for word in (
            "언제해",
            "언제열려",
            "언제열리",
            "언제모여",
            "날짜",
            "일정",
            "행사날짜",
            "행사일",
            "며칠",
        )
    ):
        return "eventDate"

    # --------------------------------------------------
    # 9. 위 규칙에서 못 잡은 변형은 기존 regex 보조
    # --------------------------------------------------
    return next(
        (
            field
            for field, pattern in NOTICE_FIELD_PATTERNS
            if pattern.fullmatch(t)
        ),
        None,
    )

def parse_notice_fast_path(text: str, shown: list[dict], current_notice_id: Optional[str]) -> Optional[dict]:
    if notice_id := parse_fast_ordinal(text, shown):
        return {
            "intent": "NOTICE_QUESTION",
            "notice_id": notice_id,
            "selection_only": True,
        }
    
    if current_notice_id and match_notice_field_question(text):
        return {
            "intent": "NOTICE_QUESTION",
            "notice_id": current_notice_id,
            "selection_only": False,
        }
    
    return parse_fast_browse(text)

def without_fast_meta(notice_context: Optional[dict]) -> dict:  # 지난 턴의 fast path 값이 다음 턴에 남지 않게 한다
    return {k: v for k, v in (notice_context or {}).items() if k not in NOTICE_FAST_KEYS}

def notice_day(notice: dict) -> Optional[str]:  # 공지의 날짜: 원문 일정이 날짜로 읽히면 그 날, 아니면 게시일
    return (
        valid_day(notice.get("eventDate"))
        or valid_day(notice.get("publishStart"))
        or valid_day(notice.get("asOf"))
    )

def matches_notice_filter(notice: dict, f: NoticeListFilter) -> bool:
    if f.category and notice.get("category") not in (f.category, NOTICE_CATEGORY_LABELS[f.category]):
        return False

    if f.source == "WELFARE":  # 복지 묶음은 올린 곳과 관계없이 복지 분류 공지 [AI 추가] 260930
        if notice.get("category") not in ("WELFARE", NOTICE_CATEGORY_LABELS["WELFARE"]):
            return False
    elif f.source and notice.get("noticeSource") != f.source:  # [AI 수정] 260930
        return False

    text = compact(notice.get("title")) + compact(notice.get("summary")) + compact(notice.get("category"))
    if any(compact(keyword) not in text for keyword in f.keywords):
        return False

    return in_date_range(notice_day(notice), f.date_from, f.date_to)

def describe_notice_filter(f: NoticeListFilter) -> str:  # 예: "노인·교육, 복지 혜택, 9월 10일~9월 20일"
    parts = []
    if f.keywords:
        parts.append("·".join(f.keywords))
    if f.category:
        parts.append(NOTICE_CATEGORY_LABELS[f.category])
    if f.source:  # [AI 추가] 260929
        parts.append(f"{NOTICE_GROUP_LABELS[f.source]} 공지")  # [AI 수정] 260930
    if days := describe_date_range(f.date_from, f.date_to):
        parts.append(days)
    return ", ".join(parts)

def shown_notices(state: AppState) -> list[dict]:  # 사용자에게 번호를 붙여 보여준 목록 (조건 검색 결과일 수 있다)
    return (state.get("notice_context") or {}).get("items") or state.get("notice_list", [])


def village_info_agent_node(state: AppState):
    text = state.get("user_message", "")
    current_notice_id = state.get("current_notice_id")

    # 현재 State에 저장된 공지 목록
    notice_list = state.get("notice_list", [])

    # 아직 목록이 없다면 Backend/Mock에서 가져옴
    if not notice_list:
        # # [백엔드 수정] 백엔드 공지 API 는 세션이 필요해서 session_id / session_token 을 함께 전달
        # notice_list = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925 
        try:
            notice_list = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "response": e.message,
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }
        

    # 조건으로 추린 목록을 보여준 뒤라면 번호("2번")와 이름은 그 목록 기준이다 [AI 수정] 260929
    shown = shown_notices(state) or notice_list
    notice_context = without_fast_meta(state.get("notice_context"))  # [AI 추가] 261007

    # 뜻이 분명한 요청은 LLM 을 부르지 않는다 (공지 목록도 LLM 으로 보내지 않는다) [AI 추가] 261007
    fast = parse_notice_fast_path(text, shown, current_notice_id)
    if fast and fast["intent"] == "NOTICE_BROWSE":
        return {
            "notice_list": notice_list,
            "village_intent": "NOTICE_BROWSE",
            "current_notice_id": current_notice_id,
            "question": text,
            "notice_context": {
                **notice_context,
                "fast_filter": fast.get("fast_filter"),
                "requested_limit": fast.get("requested_limit"),
                "latest": fast.get("latest", False),
            },
        }
    if fast:
        return {
            "notice_list": notice_list,
            "village_intent": "NOTICE_QUESTION",
            "current_notice_id": fast["notice_id"],
            "question": text,
            "notice_context": {
                **notice_context,
                "selection_only": fast.get("selection_only", False),
            },
        }

    notice_catalog = build_notice_catalog(shown)

    decision = village_router_model.invoke([
        {
            "role": "system",
            "content": VILLAGE_ROUTER_SYSTEM
        },
        {
            "role": "user",
            "content": f"""
현재 공지 목록:
{notice_catalog}

현재 선택된 공지 ID:
{current_notice_id or "없음"}

사용자 발화:
{text}
"""
        },
    ])

    # 1. LLM이 반환한 ID가 실제 목록에 있는지 확인
    resolved = validate_notice_id(
        decision.notice_id,
        shown + notice_list  # [AI 수정] 260929
    )

    # 2. "첫 번째", "2번" 같은 표현은
    #    실제 현재 목록 index 기준으로 보조 처리
    if not resolved:
        resolved = resolve_notice_by_order(
            text,
            shown  # [AI 수정] 260929
        )

    # 3. 후속 질문이고 새 공지가 지정되지 않았다면
    #    현재 보고 있던 공지를 그대로 유지
    if (
        decision.intent == "NOTICE_QUESTION"
        and not resolved
    ):
        resolved = current_notice_id

    return {
        "notice_list": notice_list,
        "village_intent": decision.intent,
        "current_notice_id": resolved or current_notice_id,
        "question": decision.question or text,
        "notice_context": notice_context,  # fast path 값 없이 [AI 추가] 261007
    }

def route_village_info(state: AppState):
    return state["village_intent"]


# NOTICE_BROWSE : 마을 공지 목록을 보여달라는 요청
def browse_notices_node(state: AppState):
    notices = state.get("notice_list", [])

    if not notices:
        # # [백엔드 수정] 세션 정보 전달 (백엔드 공지 API 인증용)
        # notices = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925
        try:
            notices = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "action": "NOTICE_API_ERROR",
                "response": e.message,
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "action": "NOTICE_API_ERROR",
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "notice_list": [],
            }

    # 검색 조건 (키워드, 분류, 날짜·기간) [AI 추가] 260929
    text = state.get("user_message", "").strip()
    fast_context = state.get("notice_context") or {}
    fast_filter = fast_context.get("fast_filter")
    if fast_filter is not None:  # village_info 가 규칙으로 이미 조건을 읽었으면 LLM 추출을 건너뛴다 [AI 추가] 261007
        list_filter = NoticeListFilter(**fast_filter)
        requested_limit = fast_context.get("requested_limit")
        latest = bool(fast_context.get("latest"))
    else:
        list_filter = extract_notice_list_filter(text)
        requested_limit, latest = None, False
    shown = notices

    if has_notice_filter(list_filter):
        # 최근 20건만이 아니라 게시 중인 공지 전체에서 찾는다
        try:
            all_notices = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token"),
                fetch_all=True,
            )
        except (BackendUserError, requests.RequestException):
            all_notices = notices  # 전체를 못 불러오면 가지고 있는 목록 안에서라도 찾는다

        found = [n for n in all_notices if matches_notice_filter(n, list_filter)]
        found.sort(key=lambda n: str(n.get("publishStart") or ""), reverse=True)  # 최근 게시 순 (모의 데이터는 순서가 섞여 있다) [AI 추가] 260930
        condition = describe_notice_filter(list_filter)

        if not found:
            return {
                "notice_list": notices,
                "action": "OPEN_NOTICE_LIST",
                "notice_context": {"items": []},
                "response": f"{condition} 조건에 맞는 마을 소식이 없어요.\n다른 조건으로 찾아보시겠어요?",
            }

        # 분류(복지 등)나 출처(지자체·이장님)로 물으면 최근 5개만 [AI 수정] 260930
        limit = NOTICE_GROUP_SHOW_LIMIT if list_filter.category or list_filter.source else NOTICE_SHOW_LIMIT
        limit = requested_limit or limit  # "복지 공지 3개" 처럼 개수를 말하면 그 개수 [AI 추가] 261007
        shown = found[:limit]
        if len(found) > len(shown):
            lines = [f"{condition} 조건에 맞는 마을 소식이 {len(found)}개 있어요. 최근 {len(shown)}개를 보여드릴게요."]
        else:
            lines = [f"{condition} 조건에 맞는 마을 소식이에요."]
    elif latest and notices:
        # "최근 공지 3개" — 전체를 다시 불러오지 않고 받아 둔 최근 목록 안에서 최근 게시 순으로 자른다 [AI 추가] 261007
        shown = sorted(notices, key=lambda n: str(n.get("publishStart") or ""), reverse=True)[:requested_limit or NOTICE_SHOW_LIMIT]
        lines = [f"최근 마을 소식 {len(shown)}개를 보여드릴게요." if requested_limit else "최근 마을 소식이에요."]
    else:
        lines = ["현재 등록된 마을 소식이에요."]

    # 묶음(지자체·마을이장·복지)으로 물었으면 줄마다 출처를 붙이지 않는다 — 복지 목록에 [지자체]·[마을이장]이 붙으면
    # 다른 묶음까지 섞어 읽는 것처럼 들린다 [AI 추가] 260930
    grouped = bool(list_filter.source)
    for i, n in enumerate(shown, 1):
        summary = n.get("summary")  # 요약이 없는 공지는 제목만 (None 이 그대로 찍히지 않도록) [AI 수정] 260929
        tag = "" if grouped else source_tag(n)  # [AI 수정] 260930
        lines.append(f'{i}. {tag}{n.get("title", "")}' + (f' — {summary}' if summary else ""))  # [AI 수정] 260929 출처 표시

    lines.append("궁금한 소식을 말씀해 주세요.")

    return {
        "notice_list": notices,
        "action": "OPEN_NOTICE_LIST",
        "notice_context": {"items": shown},  # [AI 수정] 260929 화면에 보여준 목록 (번호 선택 기준)
        "response": "\n".join(lines),
    }


# NOTICE_QUESTION : 특정 공지에 대한 질문
RAG_SYSTEM = '''
너는 농촌 고령자에게 마을 공지를 설명하는 안내 에이전트다.

반드시 아래 [공지 근거]에 있는 정보만 사용한다.
근거에 없는 사실은 추측하거나 일반상식으로 보충하지 않는다.
근거에 없으면 "현재 등록된 마을정보에서는 확인하기 어려워요."라고 답한다.

답변 규칙:
- 먼저 질문에 직접 답한다.
- 짧고 쉬운 한국어를 사용한다.
- 중요한 날짜, 금액, 장소, 대상은 정확히 말한다.
- 불필요하게 장황하게 설명하지 않는다.

중요:
- 현재 선택된 공지는 이미 시스템에서 결정되어 있다.
- 사용자의 표현에 '첫 번째', '두 번째', '3번' 등이 있어도 그것을 새로운 의미로 재해석하지 말고, 현재 선택된 공지에 대한 질문으로 이해하라.
- 반드시 제공된 공지 근거만 사용한다.
- 근거에 없는 내용은 추측하지 않는다.
'''

# [백엔드 수정] session_id / session_token 인자 추가 (백엔드 공지 API 인증용, 기본값 None 이라 기존 호출과 호환)
def ask_notice_question(
    notice_id: str,
    question: str,
    session_id: str | None = None,
    session_token: str | None = None,
    version_no: int | None = None,  # [AI 추가] 260929
    notice: dict | None = None,  # 이미 불러온 공지 상세가 있으면 다시 부르지 않는다 [AI 추가] 261007
) -> dict:  # 모의 데이터 사용
    if notice is None:
        notice = fetch_notice_detail(notice_id, session_id, session_token, version_no)  # [AI 수정] 260929

    if notice is None:
        return {
            "answer": None,
            "error": "NOTICE_NOT_FOUND",
        }

    answer = model.invoke([
        {
            "role": "system",
            "content": RAG_SYSTEM,
        },
        {
            "role": "user",
            "content": (
                f"현재 선택된 공지 ID: {notice_id}\n"
                f"현재 선택된 공지:\n"
                f"{json.dumps(notice, ensure_ascii=False, indent=2)}\n\n"
                f"사용자 질문:\n{question}"
            ),
        },
    ])

    return {
        "noticeId": notice_id,
        "versionNo": notice.get("versionNo"),  # 실제로 불러온 공지의 버전 [AI 추가] 260929
        "question": question,
        "answer": answer.content,
    }

# 공지 상세 항목을 바로 답하기 [AI 추가] 261007
NOTICE_FIELD_LABELS = {
    "applicationDeadline": "신청 마감",
    "eventDate": "일정",
    "eventPlace": "장소",
    "targetConditions": "대상",
    "preparation": "준비물",
    "cost": "비용",
    "howToApply": "신청 방법",
    "contact": "문의",
}
# "별도 일정 확인 필요", "별도 비용 안내 없음" 같은 자리 채움 문구는 답이 아니다 -> RAG LLM 이 원문에서 찾는다
NOTICE_FIELD_PLACEHOLDER_RE = re.compile(r"별도|안내\s*없음|확인\s*필요|확인할\s*수\s*없|해당\s*없음|미정|^없음$|^(?:none|null)$", re.I)
NOTICE_FIELD_ANSWER_MAX_LEN = 250  # 이보다 긴 값은 기사 문장 조각인 경우가 많아서 RAG LLM 이 정리한다  # [AI 수정] 261007

def notice_field_answer(notice: dict, field: str) -> Optional[str]:  # [AI 수정] 261007
    value = notice.get(field)

    # 신청 마감일이 없더라도 신청 방법에
    # "신청 없이", "신청 불필요" 등이 명시되어 있으면
    # LLM 없이 구조화 데이터로 바로 답한다.
    if field == "applicationDeadline" and not value:
        how_to_apply = str(notice.get("howToApply") or "").strip()
        event_date = str(notice.get("eventDate") or "").strip()

        no_application_phrases = (
            "신청 없이",
            "신청 불필요",
            "별도 신청 없음",
            "별도 신청 없이",
        )

        if any(
            phrase in how_to_apply
            for phrase in no_application_phrases
        ):
            parts = ["별도 신청 마감일은 없어요."]

            if how_to_apply:
                parts.append(how_to_apply)

            if event_date:
                parts.append(f"일정은 {event_date}예요.")

            return " ".join(parts)

    if value is None:
        return None

    value = str(value).strip()

    if not value:
        return None

    if NOTICE_FIELD_PLACEHOLDER_RE.search(value):
        return None

    if re.fullmatch(
        r"\d{4}-\d{2}-\d{2}(?:T[\d:.]+)?",
        value,
    ) and (day := valid_day(value)):
        y, m, d = map(int, day.split("-"))
        value = f"{y}년 {m}월 {d}일"

    if len(value) > NOTICE_FIELD_ANSWER_MAX_LEN:
        value = value[:NOTICE_FIELD_ANSWER_MAX_LEN].rstrip() + "..."

    title = notice.get("title")
    answer = f"{NOTICE_FIELD_LABELS[field]}: {value}"

    return f"{title}\n{answer}" if title else answer

def question_notice_node(state: AppState):
    notice_id = state.get("current_notice_id")
    question = state.get("question") or state.get("user_message", "")

    if not notice_id:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "어떤 마을 소식에 대해 물으시는지 먼저 골라 주세요.",
        }

    # 검색으로 찾은 오래된 공지는 최근 목록에 없으므로,
    # 보여준 목록에서 버전을 찾아 넘긴다
    version_no = next(
        (
            n.get("versionNo")
            for n in shown_notices(state) + state.get("notice_list", [])
            if n["noticeId"] == notice_id
        ),
        None,
    )

    notice_context = state.get("notice_context") or {}

    # "첫 번째 거", "2번 공지"처럼
    # 특정 공지를 선택하기만 한 경우
    selection_only = bool(notice_context.get("selection_only"))

    # "언제까지야?", "어디서 해?"처럼
    # 구조화 필드 하나만 물어본 경우
    field = match_notice_field_question(
        state.get("user_message", "")
    )

    try:
        notice = None

        # 단순 공지 선택 또는 구조화 필드 질문이면
        # 먼저 상세 API만 호출한다.
        if selection_only or field:
            notice = fetch_notice_detail(
                notice_id,
                state.get("session_id"),
                state.get("session_token"),
                version_no,
            )

        # --------------------------------------------------
        # 1. "첫 번째 거", "2번 공지"
        #    → LLM 없이 제목 + 쉬운 설명 직접 반환
        # --------------------------------------------------
        if selection_only:
            if notice is None:
                result = {
                    "error": "NOTICE_NOT_FOUND"
                }
            else:
                title = notice.get("title") or ""
                summary = notice.get("easyDescription") or ""

                if title and summary:
                    answer = f"{title}\n{summary}"
                elif title:
                    answer = title
                elif summary:
                    answer = summary
                else:
                    answer = "공지 내용을 확인하기 어려워요."

                result = {
                    "noticeId": notice_id,
                    "versionNo": notice.get("versionNo"),
                    "question": question,
                    "answer": answer,
                }

        # --------------------------------------------------
        # 2. "언제까지야?", "어디서 해?", "누가 받아?"
        #    → 구조화 필드 값이 있으면 LLM 없이 직접 반환
        # --------------------------------------------------
        elif field:
            if notice is None:
                result = {
                    "error": "NOTICE_NOT_FOUND"
                }
            else:
                direct_answer = notice_field_answer(
                    notice,
                    field,
                )

                if direct_answer:
                    result = {
                        "noticeId": notice_id,
                        "versionNo": notice.get("versionNo"),
                        "question": question,
                        "answer": direct_answer,
                    }

                else:
                    # 구조화 필드 값이 없거나 placeholder인 경우에만
                    # 기존 RAG LLM으로 fallback
                    result = ask_notice_question(
                        notice_id,
                        question,
                        state.get("session_id"),
                        state.get("session_token"),
                        version_no,
                        notice,  # 이미 불러온 상세 재사용
                    )

        # --------------------------------------------------
        # 3. 설명/해석이 필요한 일반 질문
        #    → 기존 RAG LLM
        # --------------------------------------------------
        else:
            result = ask_notice_question(
                notice_id,
                question,
                state.get("session_id"),
                state.get("session_token"),
                version_no,
            )

    except BackendUserError as e:
        return {
            "action": "NOTICE_API_ERROR",
            "response": e.message,
        }

    except requests.RequestException:
        return {
            "action": "NOTICE_API_ERROR",
            "response": "공지 내용을 확인하는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
        }

    if result.get("error"):
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "해당 마을 소식을 찾지 못했어요.",
        }

    return {
        "action": "SHOW_NOTICE_ANSWER",
        "response": result["answer"],
        "current_notice_id": notice_id,
        "current_notice_version_no": (
            result.get("versionNo") or version_no
        ),
    }
