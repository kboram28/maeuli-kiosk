# 사용자가 공지에 대해 한 말을 검색 조건(NoticeSearchQuery)으로 변환(무엇을 찾는지 구조화해서 정리) [AI 추가] 261011
#
# 1) 유한한 문법(번호·개수·출처/분류 묶음·지시어·상세 항목 질문·설명 요청)은 규칙으로 읽는다 -> LLM 0회
# 2) 그 밖의 자유로운 말은 LLM 이 "사용자 발화만" 보고 검색 조건으로 바꾼다 -> LLM 1회
#    (공지 목록은 LLM 에 보내지 않는다. 실제 검색은 notice_search.py 가 Python 으로 한다)
#
# 주의: 자유 검색어("지원금", "보청기", "난방비" ...)를 여기 사전으로 추가하지 않는다. 그런 말은 LLM 이 뽑는다.
import re
from typing import Literal, Optional
from pydantic import BaseModel, Field
from langchain_typesafe import Choice, TypeSafeClassifier  # [AI 추가] 261011

from app.ai.llm import model
from app.ai.services.list_filter import normalize_date_range, today_line
from app.ai.services.korean_number import KOREAN_NUMBER_PATTERN, SINO_DIGITS, normalize_korean_number  # [AI 추가] 261011

NOTICE_SHOW_LIMIT = 20  # 한 번에 보여줄 최대 개수

NoticeField = Literal[
    "applicationDeadline", "eventDate", "eventPlace", "targetConditions",
    "preparation", "cost", "howToApply", "contact",
]


class NoticeSearchQuery(BaseModel):
    # BROWSE: 조건에 맞는 목록 / REFERENCE: 보여준 목록 중 하나를 골라 봄 / QUESTION: 공지 하나에 대해 물음
    # UNCLEAR: 공지 요청이 아님 — 앞 말을 부정·정정하거나 주변 소리가 잘못 들어온 말 ("내가 말 안 했어") [AI 추가] 261011
    intent: Literal["BROWSE", "REFERENCE", "QUESTION", "UNCLEAR"] = "BROWSE"
    include_keywords: list[str] = Field(default_factory=list)  # BROWSE: 검색어 (모두 들어간 공지) / 그 밖: 가리키는 공지를 구별하는 말
    exclude_keywords: list[str] = Field(default_factory=list)  # 들어 있으면 뺄 말 ("농사 말고")
    category: Optional[Literal["BUS", "WELFARE", "NOTICE", "LOCAL"]] = None
    source: Optional[Literal["LOCAL_GOV", "VILLAGE_HEAD"]] = None
    date_from: Optional[str] = None  # YYYY-MM-DD
    date_to: Optional[str] = None
    requested_limit: Optional[int] = None
    sort: Optional[Literal["LATEST"]] = None
    ordinal: Optional[int] = None  # 보여준 목록의 몇 번째 (1부터)
    field: Optional[NoticeField] = None  # 공지 상세 항목 하나만 물을 때
    previous: bool = False  # "저번 공지", "예전에 본 거" — 방금 본 공지인지 그 전에 본 공지인지 분명하지 않음 [AI 추가] 261011
    step: Optional[int] = None  # 게시 순서로 이동: -1 = 바로 전에 올라온 공지, +2 = 두 개 뒤에 올라온 공지 [AI 추가] 261011


# ── 1) 규칙: 유한한 문법만 ─────────────────────────────────

def fast_text(text: str) -> str:  # 공백·문장부호를 뺀 발화 ("공지 3개만 보여줘?" -> "공지3개만보여줘")
    return re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")

def _words(*words: str) -> re.Pattern:  # 긴 말부터 지우고, 말 뒤에 붙은 조사도 함께 지운다
    alternation = "|".join(sorted(map(re.escape, words), key=len, reverse=True))
    return re.compile(f"(?P<w>{alternation})(?:은|는|이|가|을|를|도|만|좀|들|으로|로)?")

# 숫자: 덩어리를 먼저 뽑고 normalize_korean_number 로 정수화한다 (숫자 표현을 사전에 하나씩 넣지 않는다) [AI 수정] 261011
COUNT_RE = re.compile(rf"(?P<n>\d+|{KOREAN_NUMBER_PATTERN})(?:개|건|가지)")  # "3개", "세 건", "스무 개", "백 개"
ORDINAL_RE = re.compile(rf"(?P<n>\d+|첫|{KOREAN_NUMBER_PATTERN})번째|(?P<d>\d+)번(?!째)|(?P<alias>첫|둘|셋|넷)째")  # "첫 번째", "스물한 번째", "백이십 번째", "20번째" / 숫자 + "번" 은 아라비아 숫자만 ("이번 주", "한번" 은 번호가 아니다) / "둘째"
ORDINAL_ALIASES = {"첫": 1, "둘": 2, "셋": 3, "넷": 4}  # 아주 흔한 서수형만

def _ordinal_value(m: re.Match) -> Optional[int]:
    word = m.group("n") or m.group("d") or m.group("alias")
    return ORDINAL_ALIASES.get(word) or normalize_korean_number(word)

# 공지 묶음: 출처 2가지 + 분류 4가지뿐이다 (공지 화면의 묶음). 검색어 사전이 아니다.
NOTICE_GROUP_WORDS = {
    "행정복지센터": ("source", "LOCAL_GOV"), "면사무소": ("source", "LOCAL_GOV"), "읍사무소": ("source", "LOCAL_GOV"),
    "군청": ("source", "LOCAL_GOV"), "지자체": ("source", "LOCAL_GOV"),
    "마을이장님": ("source", "VILLAGE_HEAD"), "마을이장": ("source", "VILLAGE_HEAD"),
    "이장님": ("source", "VILLAGE_HEAD"), "이장": ("source", "VILLAGE_HEAD"),
    "복지혜택": ("category", "WELFARE"), "복지정보": ("category", "WELFARE"), "복지": ("category", "WELFARE"),
    "버스시간": ("category", "BUS"), "버스": ("category", "BUS"),
    "지역별소식": ("category", "LOCAL"), "지역소식": ("category", "LOCAL"),
}
GROUP_RE = _words(*NOTICE_GROUP_WORDS)
LATEST_RE = _words("최근순", "최신순", "최근", "최신", "새로올라온", "새로운", "새로", "요즘")
LIST_FILLER_RE = _words(  # 목록을 부르는 말 (조건이 아니다)
    "공지사항", "공지", "소식", "마을", "목록", "올라온", "전체", "전부", "거", "것", "에서온", "에서", "올린",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "알려주세요", "알려줘요", "알려줘", "읽어주세요", "읽어줘", "들려줘", "줘",
    "있어요", "있어", "있나요", "있나", "있니", "뭐", "좀", "만",
)
SELECT_FILLER_RE = _words(  # 번호·지시어로 고를 때 붙는 말
    "공지", "소식", "거", "것", "꺼", "걸", "자세히", "내용", "선택", "다시",
    "보여주세요", "보여줘요", "보여줘", "알려주세요", "알려줘요", "알려줘", "읽어주세요", "읽어줘", "볼래", "줘", "요",
)
# "그거", "이 공지", "아까 그거", "저번 공지" — 지금 보던 공지를 가리키는 말
# "아까·저번·지난번" 은 그 전에 본 공지일 수도 있다(previous), "방금·그·이" 는 지금 보던 공지 [AI 수정] 261011
DEMONSTRATIVE_RE = re.compile(r"(?:(?P<past>아까|저번|지난번)(?:그|이|저)?|방금(?:그|이|저)?|그|이|저)(?:거|것|꺼|걸|공지|소식)")
# 지시어 없이 "보청기 공지 ..." 처럼 다른 공지를 이름으로 부르면 지금 보던 공지에 대한 질문으로 단정하지 않는다
NAMED_NOTICE_RE = re.compile(r"공지|소식")  # 지시어("그 공지", "저번 공지")를 지운 뒤에 본다 [AI 수정] 261011

# 공지 상세 항목 질문 (위에서부터 먼저 맞는 항목). 지금 보던 공지가 있을 때만 쓴다.
FIELD_CUES = (
    ("applicationDeadline", ("언제까지", "마감", "언제신청", "신청기간", "접수기간")),
    ("howToApply", ("어떻게신청", "신청은어떻게", "신청어떻게", "신청방법", "어떻게접수", "접수는어떻게", "접수방법")),
    ("contact", ("문의", "연락처", "전화번호")),
    ("eventPlace", ("어디서", "어디에서", "장소", "모이는곳", "어디로가", "어디가면", "주소")),  # [AI 수정] 261011 "주소만 다시 말해줘"
    ("targetConditions", ("누가", "대상", "받을수있", "신청할수있")),
    ("preparation", ("준비물", "준비해", "챙겨", "챙길", "가져가", "가져갈", "서류")),
    ("cost", ("얼마", "비용", "참가비", "가격")),
    ("eventDate", ("언제", "날짜", "일정", "며칠", "몇시")),
)
# 원문 뜻을 풀어 달라는 말 -> 지금 보던 공지로 RAG
EXPLAIN_CUES = ("설명", "무슨뜻", "뭔뜻", "무슨말", "뭔말", "뭐라는", "쉽게", "도움이되", "어떤도움", "무슨내용", "뭔내용")


# "온라인 주소", "홈페이지 주소" 는 장소가 아니라 웹 주소다 -> 항목으로 답하지 않고 RAG 가 원문 출처에서 찾는다 [AI 추가] 261011
WEB_ADDRESS_RE = re.compile(r"(?:온라인|인터넷|홈페이지|누리집|사이트|링크|웹)주소")
def match_notice_field(t: str) -> Optional[str]:
    if WEB_ADDRESS_RE.search(t):
        return None
    return next((field for field, cues in FIELD_CUES if any(c in t for c in cues)), None)

# "공지 번호 이 번" — '번호' 와 함께 말하면 한자어 한 글자("이", "삼")도 번호로 읽는다 ("이번 주" 와 헷갈리지 않는다) [AI 추가] 261011
SPOKEN_NUMBER_RE = re.compile(rf"번호(?:는|가|로)?(?P<n>{KOREAN_NUMBER_PATTERN})번(?!째)")
def _parse_ordinal(t: str) -> Optional[NoticeSearchQuery]:
    matches = list(ORDINAL_RE.finditer(t))
    if not matches and (m := SPOKEN_NUMBER_RE.search(t)):
        word = m.group("n")
        ordinal = SINO_DIGITS.get(word) or normalize_korean_number(word)
        rest = SELECT_FILLER_RE.sub("", t[:m.start()] + t[m.end():])
        return NoticeSearchQuery(intent="REFERENCE", ordinal=ordinal) if ordinal and not rest else None
    if len(matches) != 1:
        return None
    m = matches[0]
    if not (ordinal := _ordinal_value(m)):  # 읽을 수 없는 수("십백 번째") 나 0 -> LLM 으로
        return None
    rest = SELECT_FILLER_RE.sub("", t[:m.start()] + t[m.end():])
    if not rest:  # "첫 번째 거"
        return NoticeSearchQuery(intent="REFERENCE", ordinal=ordinal)
    if field := match_notice_field(rest):  # "3번 언제까지야"
        return NoticeSearchQuery(intent="QUESTION", ordinal=ordinal, field=field)
    return _parse_group_ordinal(rest, ordinal)  # [AI 수정] 261029

def _parse_group_ordinal(rest: str, ordinal: int) -> Optional[NoticeSearchQuery]:  # "지자체 공지에서 첫 번째 소식 보여줘" [AI 추가] 261029
    # 있는 사전(묶음 이름·목록 말)만 쓴다. 그 밖의 말이 남으면 LLM 으로
    groups = {NOTICE_GROUP_WORDS[m.group("w")] for m in GROUP_RE.finditer(rest)}
    if len(groups) != 1:
        return None
    kind, value = groups.pop()
    # 화면 목록과 같은 기준으로 셀 수 있는 묶음만: 지자체·이장 공지(C-06·C-07), 복지(W-01, 복지 API) [AI 수정] 261030 복지 추가
    if not (kind == "source" or (kind, value) == ("category", "WELFARE")):
        return None
    if LIST_FILLER_RE.sub("", GROUP_RE.sub("", rest)):
        return None
    return NoticeSearchQuery(intent="REFERENCE", ordinal=ordinal, **{kind: value})

def _parse_current(t: str) -> Optional[NoticeSearchQuery]:  # 지금 보던 공지에 대한 말
    if NAMED_NOTICE_RE.search(DEMONSTRATIVE_RE.sub("", t)):
        return None
    m = DEMONSTRATIVE_RE.search(t)
    previous = bool(m and m.group("past"))
    if m and not SELECT_FILLER_RE.sub("", t[:m.start()] + t[m.end():]):
        return NoticeSearchQuery(intent="REFERENCE", previous=previous)  # "그거 다시 알려줘", "저번 공지 다시"
    if field := match_notice_field(t):  # "언제까지 신청해야 돼?"
        return NoticeSearchQuery(intent="QUESTION", field=field, previous=previous)
    if any(c in t for c in EXPLAIN_CUES):  # "쉽게 설명해줘"
        return NoticeSearchQuery(intent="QUESTION", previous=previous)
    return None

def _parse_list(t: str) -> Optional[NoticeSearchQuery]:  # "공지 보여줘", "최근 3개", "이장님 공지", "복지 공지"
    q = NoticeSearchQuery()
    if m := COUNT_RE.search(t):
        if not (n := normalize_korean_number(m.group("n"))):  # 읽을 수 없는 수나 0 -> LLM 으로
            return None
        q.requested_limit, q.sort = min(n, NOTICE_SHOW_LIMIT), "LATEST"  # "공지 3개" 도 최근 3개로 본다
        t = t[:m.start()] + t[m.end():]

    for m in GROUP_RE.finditer(t):
        kind, value = NOTICE_GROUP_WORDS[m.group("w")]
        if getattr(q, kind) not in (None, value):  # "군청이랑 이장님" 처럼 같은 종류가 둘이면 LLM 으로
            return None
        setattr(q, kind, value)
    t = GROUP_RE.sub("", t)

    if LATEST_RE.search(t):
        q.sort = "LATEST"
    t = LIST_FILLER_RE.sub("", LATEST_RE.sub("", t))
    return None if t else q  # 모르는 말이 남았다 -> 검색어일 수 있으니 아래 키워드 규칙이나 LLM 으로


# ── 단순 키워드 검색: "보청기 관련 공지 찾아줘", "농기계 지원 소식" [AI 추가] 261011 ───── # 키워드 관련 변수가 너무 복잡해서 정리 필요
# 검색어 사전 없이, 검색 표지(공지·소식·관련·찾아·검색) 앞에 놓인 말을 그대로 검색어로 쓴다.
# 기능어(조사, "보여줘", 어느 공지에나 붙는 "지원")만 지운다. 아래처럼 문장으로 봐야 하는 말은 LLM 으로 넘긴다.
#   - 표지 뒤에 모르는 말이 붙음 ("이건 진짜 군청 공지야")
#   - 제외·날짜 조건 ("농사 말고", "이번 주", "10일부터"), 지시어 ("그 보청기 거")
# 찾은 공지가 0건이면 browse_notices 가 LLM 으로 한 번 더 읽는다.
KEYWORD_ANCHOR_RE = re.compile(r"관련|관한|대한|공지|소식|찾아|검색")  # 검색 요청의 표지
KEYWORD_FILLER_RE = _words(  # 지울 기능어
    "관련", "관한", "대한", "정보", "내용", "지원", "찾아주세요", "찾아줘요", "찾아줘", "찾아봐", "찾아", "검색해줘", "검색",
    "해줘", "주세요", "있는지", "있는거",
    "공지사항", "공지", "소식", "마을", "목록", "올라온", "전체", "전부", "거", "것", "에서온", "에서", "올린",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "알려주세요", "알려줘요", "알려줘", "읽어주세요", "읽어줘", "들려줘", "줘",
    "있어요", "있어", "있나요", "있나", "있니", "뭐", "좀", "만",
)
NOT_KEYWORD_RE = re.compile(r"말고|빼고|제외|아닌|부터|까지|이후|이전|이번|지난|저번|오늘|어제|내일|\d+(?:일|월|주|년)")  # LLM으로 넘길 신호
REFERENCE_WORD_RE = re.compile(r"[그이저](?:건|게|거|것)?|아까|방금|예전|전에")  # 지시어
PARTICLE_RE = re.compile(r"(?<=..)(?:에서|으로|이랑|하고|은|는|이|가|을|를|도|만|의|에|로|랑|과|와)$")  # 조사 뗴기
MODIFIER_END_RE = re.compile(r"(?:할|던|될)$")  # 꾸밈말 판별
KEYWORD_MAX = 5  # 제목을 말하며 찾을 때도 있어서 ("노인복지관 2기 교육 수강생 모집")

VERB_END_RE = re.compile(r"(?:어|아|요|야|지|까|니|고|서|면|다|해|래|냐|자)$")  # 동사·형용사로 끝나는 말 ("싶어", "신청하고") [AI 추가] 261011
EXCLUDE_RE = re.compile(r"(?:말고|빼고|제외하고|제외)$")  # "농사 말고" [AI 추가] 261011
REFERENCE_START_RE = re.compile(r"[그이저]|아까|방금|저번|지난번|예전")  # "그 지원금", "아까 보청기 거" [AI 추가] 261011
PAST_WORDS = ("아까", "저번", "지난번", "예전")

def _words_of(text: str) -> list[str]:
    return re.findall(r"[0-9A-Za-z가-힣]+", text or "")

def _read_words(words: list[str], q: NoticeSearchQuery, anchor: Optional[int] = None, groups: bool = True, nouns_only: bool = False) -> Optional[list[str]]:  # [AI 수정] 261011
    """단어마다 개수·정렬·기능어·묶음을 q 에 반영하고, 남은 말을 검색어로 돌려준다. 문장으로 봐야 하면 None.
    anchor: 이 위치(검색 표지)부터는 검색어가 올 수 없다 / groups=False: "복지" 도 글자 그대로 검색어로 (제외 쪽)
    nouns_only: 동사로 끝나는 말이 있으면 문장으로 본다 ("그거 신청하고 싶어")
    """
    keywords = []
    for i, word in enumerate(words):
        if m := COUNT_RE.fullmatch(PARTICLE_RE.sub("", word)):
            if not (n := normalize_korean_number(m.group("n"))):
                return None
            q.requested_limit, q.sort = min(n, NOTICE_SHOW_LIMIT), "LATEST"
            continue
        if LATEST_RE.fullmatch(word):
            q.sort = "LATEST"
            continue
        if KEYWORD_FILLER_RE.fullmatch(word):
            continue
        if anchor is not None and i >= anchor:  # 표지 뒤에 모르는 말 -> 질문일 수 있다
            return None
        word = PARTICLE_RE.sub("", word)
        
        # 지시어, "나" 같은 한 글자, "신청할"·"받던" 같은 꾸밈말 -> 문장으로 본다
        if REFERENCE_WORD_RE.fullmatch(word) or len(word) < 2 or MODIFIER_END_RE.search(word):
            return None
        if groups and (g := GROUP_RE.fullmatch(word)):
            kind, value = NOTICE_GROUP_WORDS[g.group("w")]
            if getattr(q, kind) not in (None, value):
                return None
            setattr(q, kind, value)
            continue
        if KEYWORD_FILLER_RE.fullmatch(word):
            continue
        if nouns_only and VERB_END_RE.search(word):
            return None
        keywords.append(word)

    return keywords if len(keywords) <= KEYWORD_MAX else None

def _parse_keywords(text: str) -> Optional[NoticeSearchQuery]:
    if NOT_KEYWORD_RE.search(fast_text(text)):
        return None
    words = _words_of(text)
    anchor = next((i for i, w in enumerate(words) if KEYWORD_ANCHOR_RE.match(w)), None)
    if anchor is None:  # "온라인 주소 알려줘", "우리 남편도 받을까" -> 검색 요청으로 단정하지 않는다
        return None
    q = NoticeSearchQuery()
    if (keywords := _read_words(words, q, anchor=anchor)) is None:
        return None
    q.include_keywords = list(dict.fromkeys(keywords))
    return q  # 검색어 없이 묶음·정렬만 있어도 목록 요청이다 ("복지 공지 찾아줘") [AI 수정] 261011

def _parse_exclusion(text: str) -> Optional[NoticeSearchQuery]:  # "농사 지원 말고 복지 지원", "복지 말고 농업만" [AI 추가] 261011
    words = _words_of(text)
    cut = [i for i, w in enumerate(words) if EXCLUDE_RE.search(w)]
    if len(cut) != 1:
        return None
    i = cut[0]
    head = EXCLUDE_RE.sub("", words[i])  # "복지말고" 처럼 붙여 쓴 경우
    left, right = words[:i] + ([head] if head else []), words[i + 1:]
    if NOT_KEYWORD_RE.search(fast_text(" ".join(left + right))):  # 날짜 조건 등이 함께 있으면 LLM 으로
        return None
    q = NoticeSearchQuery()
    exclude = _read_words(left, NoticeSearchQuery(), groups=False)  # "복지 말고" 는 '복지' 가 들어간 공지를 뺀다
    include = _read_words(right, q, nouns_only=True)
    if not exclude or include is None or not (include or q.category or q.source):
        return None
    q.exclude_keywords = list(dict.fromkeys(exclude))
    q.include_keywords = [w for w in dict.fromkeys(include) if w not in q.exclude_keywords]
    return q

def _parse_reference_keywords(text: str) -> Optional[NoticeSearchQuery]:  # "그 지원금 알려줘", "아까 보청기 거", "그 행사" [AI 추가] 261011
    words = _words_of(text)
    if len(words) < 2 or not REFERENCE_START_RE.fullmatch(words[0]):
        return None
    if NOT_KEYWORD_RE.search(fast_text(" ".join(words[1:]))):
        return None
    q = NoticeSearchQuery(intent="REFERENCE", previous=words[0] in PAST_WORDS)
    keywords = _read_words(words[1:], NoticeSearchQuery(), groups=False, nouns_only=True)
    if not keywords:  # "그거 신청하고 싶어" 처럼 명사가 아니면 받지 않는다
        return None
    q.include_keywords = list(dict.fromkeys(keywords))
    return q


# ── 게시 순서 이동: "이전 공지", "다음 거", "두 개 전 공지", "뒤로 세 번", "앞으로 2칸" [AI 추가] 261011 ─────
# 방향어와 개수는 닫힌 문법이라 규칙으로 읽는다. 문장 전체가 방향 + 개수 + 아래 말로만 되어 있을 때만 받는다
# ("전에 본 거" 는 '본' 이 남아서 받지 않는다 -> Jev 가 '예전에 본 공지' 로 가른다).
#   이전(먼저 올라온 쪽): 이전·전·직전·그전·앞(에 올라온)·뒤로(가기)   다음(나중에 올라온 쪽): 다음·이후·뒤(에 올라온)·앞으로
NAV_DIRECTIONS = {
    "바로전": -1, "직전": -1, "그전": -1, "이전": -1, "전": -1, "뒤로": -1, "앞": -1,
    "바로다음": 1, "그다음": 1, "다음": 1, "이후": 1, "앞으로": 1, "뒤": 1,
}
NAV_DIRECTION_RE = re.compile("|".join(sorted(NAV_DIRECTIONS, key=len, reverse=True)))
NAV_COUNT_RE = re.compile(rf"(?P<n>\d+|{KOREAN_NUMBER_PATTERN})(?:개|번|칸|건|단계)")
NAV_FILLER_RE = _words(
    "그공지", "이공지", "공지", "소식", "거", "것", "글", "게시된", "게시한", "게시", "올라온", "올린", "에", "의", "으로", "로",
    "이동해줘", "이동", "넘어가줘", "넘어가", "넘겨줘", "가줘", "가", "보여주세요", "보여줘", "알려줘", "읽어줘", "줘", "좀", "그", "이",
)

def nav_count(t: str) -> Optional[int]:  # "두 개", "3번" -> 2, 3 / 없으면 1
    m = NAV_COUNT_RE.search(t)
    return normalize_korean_number(m.group("n")) if m else 1

def _parse_nav(t: str) -> Optional[NoticeSearchQuery]:
    directions = NAV_DIRECTION_RE.findall(t)
    counts = NAV_COUNT_RE.findall(t)
    if len(directions) != 1 or len(counts) > 1:
        return None
    if not (n := nav_count(t)):
        return None
    rest = NAV_FILLER_RE.sub("", NAV_COUNT_RE.sub("", NAV_DIRECTION_RE.sub("", t)))
    if rest:
        return None
    return NoticeSearchQuery(intent="REFERENCE", step=NAV_DIRECTIONS[directions[0]] * n)

# ── 2) Jev: 보던 공지가 있을 때 "그 공지 얘기인가" 만 빠르게 가른다 [AI 추가] 261011 ─────
# "예전에 본 거", "아까 읽어 준 거", "우리 남편도 받을까" 처럼 규칙 목록에 없는 말도 지시어 사전 없이 알아듣는다.
# 다시 보기, 예전 공지, 그 공지에 대한 질문, 이전/다음 공지, 다른 공지 중 하나로 분류
# GPT 파서(1~3초) 대신 Jev(0.2~0.5초). 다른 공지·검색이라고 답할 때만 GPT 파서로 검색 조건을 뽑는다.
notice_followup_classifier = TypeSafeClassifier()
NOTICE_FOLLOWUP_CHOICE = Choice(
    instructions=(
        "농촌 고령자용 키오스크의 마을 공지 기능이다. 사용자는 방금 공지 하나(current_notice_title)를 보고 있었다. "
        "지금 발화가 그 공지에 대한 말인지, 다른 공지나 새 목록을 찾는 말인지 하나만 고른다."
    ),
    criteria={
        "current_notice": (
            "방금 보던 그 공지 자체를 다시 보여 달라거나 읽어 달라는 말. 특정 내용을 콕 집지 않는다. "
            "예: 그거 한 번 더, 방금 그 소식 다시 읽어줘, 이거 다시 보여줘."
        ),
        "previous_notice": (
            "예전에·전에·저번에·이전에 봤던 공지를 다시 보여 달라는 말. 방금 보던 공지인지 그 전에 본 공지인지 분명하지 않다. "
            "예: 예전에 본 거 다시, 전에 그 공지 한 번 더, 이전에 본 소식, 아까 읽어 준 거."
        ),
        "current_question": (
            "보고 있던 그 공지에 대해 묻거나 설명·판단·도움을 부탁하는 말. 공지 제목의 주제를 다시 말해도 같은 공지면 여기다. "
            "'다시'가 붙어도 금액·날짜·주소·대상 같은 특정 내용을 콕 집으면 여기다. "
            "예: 앞에서 말한 금액 다시, 날짜만 다시 말해줘, 우리 남편도 받을까, 이건 진짜 군청 공지야, "
            "원문에 없는 혜택도 알려줘, 온라인 주소 알려줘, 그거 신청하고 싶어."
        ),
        "older_notice": (  # [AI 추가] 261011
            "보고 있던 공지보다 먼저(전에) 게시된 공지로 넘어가자는 말. 이미 본 공지를 다시 보자는 말이 아니다. "
            "예: 이거보다 먼저 올라온 거, 그 전에 게시된 소식, 이전 게시물, 하나 전 걸로 넘겨줘."
        ),
        "newer_notice": (  # [AI 추가] 261011
            "보고 있던 공지보다 나중에(뒤에) 게시된 공지로 넘어가자는 말. "
            "예: 그다음에 올라온 거, 이거 다음 게시물, 그 뒤에 나온 소식, 다음 걸로 넘겨줘."
        ),
        "other": (
            "보고 있던 공지와 다른 공지를 주제·이름으로 부르거나, 조건으로 공지 목록을 새로 찾는 말, 몇 번째 공지를 고르는 말. "
            "예: 노인 교육 찾아줘, 지원금 관련 소식 보여줘, 이번 주에 올라온 거, 다른 거 보여줘."
        ),
    },
)

# [AI 추가] 261112 로그용: 보고있던 공지에 대한 choice 의 한국어 뜻
NOTICE_FOLLOWUP_LABELS = {
    "current_notice": "보던 공지 다시 보기",
    "previous_notice": "예전에 본 공지 다시 보기",
    "current_question": "보던 공지에 대한 질문",
    "older_notice": "보던 공지보다 먼저 올라온 공지",
    "newer_notice": "보던 공지보다 나중에 올라온 공지",
    "other": "다른 공지 찾기 (GPT로 넘어감)",
}

# (follow up) 현재 사용자가 보고있던 공지에 대한 처리: 다시 보기, 전/후 공지 조회, 현 공지 질문. 보던 것이 아니면 None.
def classify_current_followup(text: str, current_title: Optional[str]) -> Optional[NoticeSearchQuery]:
    # 미리 규칙으로 거르지 않는다 ("이건 진짜 군청 공지야" 도 그 공지에 대한 질문이다)
    answer = notice_followup_classifier.invoke({  # 사용자가 보던 공지면 Jev로 처리
        "state": {"user_message": text, "current_notice_title": current_title},
        "questions": {"followup": NOTICE_FOLLOWUP_CHOICE},
    }).choices["followup"]
    print(
        f"[공지] 보고있던 공지에 대한 말인지 판단 (jev) -> {NOTICE_FOLLOWUP_LABELS.get(answer.choice, answer.choice)}",  # [AI 수정] 261112 choice 뜻도 함께
        {"choice": answer.choice, "confidence": answer.confidence}
    )
    if answer.choice == "current_notice":  # 현 공지 다시 보기
        return NoticeSearchQuery(intent="REFERENCE")
    if answer.choice == "previous_notice":  # 예전 공지 보기
        return NoticeSearchQuery(intent="REFERENCE", previous=True)
    if answer.choice == "current_question":  # 현재 공지에 대한 질문
        return NoticeSearchQuery(intent="QUESTION")
    if answer.choice in ("older_notice", "newer_notice"):  # 이전/다음 공지. 방향은 Jev로, 개수("두 개 전")는 규칙 기반으로 판단 [AI 추가] 261011
        n = nav_count(fast_text(text)) or 1
        return NoticeSearchQuery(intent="REFERENCE", step=(-n if answer.choice == "older_notice" else n))
    return None  # 사용자가 보던 공지가 아닌 경우


# 목록을 가리키는 말. 공지를 보던 중에 이 말 없이 "읽어줘", "보여줘" 만 하면 목록인지 보던 공지인지 규칙으로 정하지 않는다 [AI 추가] 261029
LIST_NOUN_RE = re.compile(r"공지|소식|목록|전체|전부")
def _parse_list_unless_bare(t: str, current_notice_id: Optional[str]) -> Optional[NoticeSearchQuery]:  # [AI 추가] 261029
    q = _parse_list(t)
    if current_notice_id and q == NoticeSearchQuery() and not LIST_NOUN_RE.search(t):
        return None  # 보던 공지가 있고 조건·목록 말 없이 동사만 -> Jev 가 보던 공지인지 가른다
    return q

def parse_notice_rules(text: str, current_notice_id: Optional[str]) -> Optional[NoticeSearchQuery]:  # 현재 발화에 예측 가능한 용어가 들어갔을 때 현재 발화의 의도와 검색조건을 해석
    t = fast_text(text)
    return (
        _parse_nav(t)  # [AI 추가] 261011 "2번 뒤로" 가 번호 선택으로 읽히지 않게 먼저 본다
        or _parse_ordinal(t)
        or (_parse_current(t) if current_notice_id else None)
        or _parse_list_unless_bare(t, current_notice_id)  # [AI 수정] 261029
        or _parse_exclusion(text)  # [AI 추가] 261011
        or _parse_reference_keywords(text)  # [AI 추가] 261011
        or _parse_keywords(text)  # [AI 추가] 261011
    )


# ── 3) LLM: 사용자 발화만 보고 검색 조건으로 ───────────────────

NOTICE_QUERY_SYSTEM = """
너는 마을 공지(마을 소식) 기능에서 사용자 발화를 검색 조건으로 바꾼다.
공지 목록은 받지 않는다. 발화에 실제로 나온 말만 보고 채우고, 말하지 않은 조건은 비워 둔다.

intent:
- BROWSE: 조건에 맞는 공지 목록을 보고 싶어 함.
  예: "지원금 관련 소식 보여줘", "보청기 공지 찾아줘", "이번 주에 올라온 공지", "복지 말고 농업만", "최신순으로 보여줘"
  공지 제목을 말하며 찾아 달라는 것("노인복지관 2기 교육 수강생 모집 공지 찾아줘")도 BROWSE 다.
  공지·소식·복지소식·이장님 공지처럼 목록 이름만 말하고 열어·보여·띄워 달라는 말도 BROWSE 다. 어떤 동사를 쓰든 같다.
  예: "공지 열어줘", "복지소식 띄워줘", "이장님 공지 좀 켜봐"
- REFERENCE: 앞에서 보여준 목록 중 하나를 가리켜 내용을 보려 함.
  예: "그 지원금 알려줘", "아까 보청기 거", "그 행사", "두 번째 거 보여줘"
  번호·이름·지시어처럼 공지 하나를 가리키는 말이 있어야 REFERENCE 다. 그런 말 없이 목록 이름만 있으면 BROWSE 다.
- QUESTION: 지금 보고 있는(또는 가리킨) 공지에 대해 묻거나 설명·도움을 부탁함.
  예: "그거 신청하고 싶어", "나도 받을 수 있어?", "쉽게 설명해줘", "보청기 거 언제까지야?", "이건 진짜 군청 공지야?"
- UNCLEAR: 공지를 찾거나 묻는 말이 아님. 방금 처리된 요청을 부정·정정하거나, 주변 소리·혼잣말이 잘못 들어온 말.
  예: "내가 말 안 했어", "그런 말 한 적 없어", "아니 그거 말고", "누가 그랬어?"
  뜻을 짐작해 목록이나 공지로 끼워 맞추지 말고 UNCLEAR 로 둔다.

include_keywords:
- BROWSE 이면 공지 제목·내용에 들어 있어야 하는 핵심 단어. 발화에 나온 말을 짧은 명사로 그대로 쓴다.
  "지원금 관련 소식" -> ["지원금"], "노인 교육 소식" -> ["노인", "교육"], "난방비 지원 공지" -> ["난방비"]
- REFERENCE·QUESTION 이면 가리키는 공지를 구별하는 말. "그 지원금 알려줘" -> ["지원금"]
  "그거", "이거", "이 혜택", "이 공지"처럼 지시어뿐이면 [] 이다.
- 공지·소식·관련·목록·내용·정보·요즘·최근·새로·지원(단독) 처럼 어느 공지에나 붙는 말은 넣지 않는다.
  ("지원" 하나만은 넣지 않지만 "지원금", "보청기 구입비"처럼 구체적인 말은 넣는다)
exclude_keywords: "말고", "빼고", "제외" 앞에 나온 말. "복지 말고 농업만" -> include ["농업"], exclude ["복지"]

category: 사용자가 분류를 직접 말할 때만 고른다. 주제어(지원금·보청기·교육·행사 등)로 분류를 추측하지 않는다.
  복지·복지 혜택 -> WELFARE, 버스·버스 시간 -> BUS, "지역별 소식"·"지역 소식" -> LOCAL, "공지사항만" -> NOTICE
  LOCAL 은 "지역별 소식"·"지역 소식"이라고 말할 때만 고른다. "소식"이라는 말만으로 LOCAL 을 고르지 않는다.
  "농사 지원 말고 복지 지원" -> category WELFARE, exclude ["농사"]
  분류로 고른 말은 include_keywords 에 다시 넣지 않는다.
source: 공지를 올린 곳을 직접 말할 때만 고른다. 말하지 않으면 null.
  이장님·이장·마을 이장 -> VILLAGE_HEAD, 군청·면사무소·읍사무소·행정복지센터·지자체 -> LOCAL_GOV
  올린 곳 뒤에 붙은 "소식"·"공지"는 같은 뜻이다. category 는 null 로 둔다.
  "지자체 소식 보여줘", "지자체공지 열어줘", "군청 소식 좀 보자" -> intent BROWSE, source LOCAL_GOV, category null

date_from, date_to: 날짜 조건. 반드시 YYYY-MM-DD.
  하루만 말하면 두 값을 같은 날로 ("25일에 올라온 거" -> 둘 다 이번 달 25일), 기간이면 시작일·끝나는 날.
  "최근 일주일"은 오늘을 포함한 7일, 이번 주·지난주는 월요일부터 일요일까지.
  한쪽만 말하면 그쪽만 ("15일 이후" -> date_from, "20일까지" -> date_to).
requested_limit: "3개", "다섯 건"처럼 개수를 말하면 그 수.
sort: "최신순", "최근 순", "새로 올라온" -> LATEST
ordinal: "두 번째 거", "3번" 처럼 보여준 목록의 번호를 말하면 그 번호.
  출처와 번호를 함께 말하면 그 출처 목록의 번호를 고르는 것이다 -> REFERENCE, source, ordinal
  "지자체 공지에서 첫 번째 소식 좀 보여달라고" -> intent REFERENCE, source LOCAL_GOV, ordinal 1
  "복지 소식 두 번째 거 자세히 알려줄래" -> intent REFERENCE, category WELFARE, ordinal 2
previous: "저번 공지", "예전에 본 거"처럼 전에 봤던 공지를 가리키면 true. "그거", "이거"처럼 지금 보는 공지면 false.
step: 지금 공지 기준 게시 순서로 이동할 때만. 먼저 올라온 쪽은 음수, 나중에 올라온 쪽은 양수. "이전 공지" -> -1, "두 개 뒤" -> 2
field: QUESTION 에서 아래 항목 하나만 물을 때만 고른다. 뜻 설명·해석·자격 판단·부탁이면 null.
  applicationDeadline(신청 마감), eventDate(행사 날짜·일정), eventPlace(장소), targetConditions(대상),
  preparation(준비물·서류), cost(비용·금액), howToApply(신청 방법), contact(문의처)
"""  # [AI 수정] 261029, 261101 목록 이름 + 열어·띄워 같은 동사는 BROWSE, 공지 하나를 가리키는 말이 있어야 REFERENCE  [AI 수정] 261107 "지자체 소식" = source LOCAL_GOV (category LOCAL 아님)

notice_query_model = model.with_structured_output(NoticeSearchQuery)

def _clean_words(words: list[str]) -> list[str]:
    return list(dict.fromkeys(w.strip() for w in words if w and w.strip()))

def parse_notice_query(text: str) -> NoticeSearchQuery:  # 현재 발화에 예측 가능한 용어가 들어가지 않으면 LLM 1회 호출해서 현재 발화에서 의도와 검색조건을 구조화 및 해석
    q = notice_query_model.invoke([
        {"role": "system", "content": NOTICE_QUERY_SYSTEM},
        {"role": "user", "content": f"{today_line()}\n사용자 발화: {text}"},
    ])
    q.date_from, q.date_to = normalize_date_range(q.date_from, q.date_to)
    q.exclude_keywords = _clean_words(q.exclude_keywords)
    q.include_keywords = [w for w in _clean_words(q.include_keywords) if w not in q.exclude_keywords]
    if q.requested_limit is not None:
        q.requested_limit = min(q.requested_limit, NOTICE_SHOW_LIMIT) if q.requested_limit > 0 else None
    if q.ordinal is not None and q.ordinal < 1:
        q.ordinal = None
    return q
