# 키워드 확인 창 — STT 글자에서 요청을 이루는 말을 역할별로 뽑는다 [AI 추가] 261028
#
# [맞아요] 확인 창(프론트)이 "AI 가 이렇게 알아들었어요" 를 노란색으로 보여 주기 위한 것이다.
# LLM, Jev 없이 규칙으로만 뽑는다(1초 안 목표). /ai/chat 의 판단과는 따로 가므로 결과가 다를 수 있다.
# [AI 수정] 261119 장터 상품인지 품앗이 일인지 말만으로 헷갈리면(홈에서 「감자 캐는 거 갈게」) 짐작하지 않는다 -> 「감자를 어떻게 할까요?」. 나누는 것은 supervisor
#
# 뽑는 말 (type):
#   domain          공지·장터·품앗이 같은 기능 영역        value: NOTICE / MARKET / PUMASI
#   notice_category 공지 출처·분류 (이장님, 복지, 버스)     value: VILLAGE_HEAD / WELFARE / BUS ...
#   entity          장터 상품 (계란, 라면)
#   quantity        수량·단위 (한 판, 1봉지)                value: "1판"
#   date_range      날짜·기간 (이번 주, 내일, 25일, 월요일)
#   time            시간대 (오전, 오후, 하루 종일), 시각 (오전 10시)   value: 시각이면 "HH:MM" [AI 수정] 261112
#   place           장소 (마을회관, 공동창고)
# 위치(start, end)는 원문 text 기준이다: text[start:end] == word. 말 뒤의 조사("공지가" 의 "가")는 넣지 않는다.
import re
from typing import Optional

from app.ai.nodes.fast_words import fast_text
from app.ai.nodes.market import MARKET_CART_WORD_RE, MARKET_UNITS, is_market_reorder  # [AI 수정] 261104 is_market_reorder 추가
from app.ai.nodes.notice_query import EXPLAIN_CUES, FIELD_CUES, NOTICE_GROUP_WORDS
from app.ai.nodes import pumasi  # [AI 추가] 261105 칩의 「7일」 -> 「11월 7일」
from app.ai.nodes.pumasi import request_date_check  # [AI 추가] 261104 02 확인 단계의 날짜 확인
from app.ai.services.korean_number import KOREAN_NUMBER_PATTERN, normalize_korean_number
from app.ai.services.korean_time import CLOCK_RE, match_to_24hour, clock_words, time_range_words  # [AI 추가] 261112 시간 칩
from app.core.text_parse import josa  # [AI 추가] 261105 확인 음성의 조사


# # 사전 # #
# 띄어쓰기는 빼고 적는다. "마을이장님" 은 "마을 이장님" 에도 맞는다 (_spaced_words).
DOMAIN_WORDS = {
    "공지사항": "NOTICE", "공지": "NOTICE", "소식": "NOTICE",
    "이동장터": "MARKET", "장터": "MARKET", "장보기": "MARKET", "장바구니": "MARKET",
    "품앗이": "PUMASI", "일손": "PUMASI",
}
NOTICE_CATEGORY_WORDS = {word: code for word, (_, code) in NOTICE_GROUP_WORDS.items()}  # 공지 화면의 출처·분류 묶음 그대로
# 시연용 장터 상품 (app/ai/mocks/MOCK_MARKET_PRODUCT_LIST.json) + 사람들이 줄여 부르는 이름.
# "물", "김" 처럼 한 글자 이름은 다른 말 속에 너무 자주 들어 있어("물건", "김영수") 넣지 않는다.
PRODUCT_WORDS = (
    "감자", "계란", "달걀", "돼지고기", "두루마리휴지", "휴지", "두부", "믹스커피", "커피", "생고등어", "고등어",
    "생수", "식용유", "신라면", "라면", "쌀", "액체세탁세제", "세탁세제", "세제", "양파", "우유", "조미김",
    "주방세제", "진간장", "간장", "참치캔", "참치", "치약", "포장김치", "김치",
)
# 시연용 장소 (모의 품앗이 목록의 장소)
PLACE_WORDS = ("마을회관", "공동창고", "경로당", "보건소", "고추밭", "감자밭", "화단")
DATE_WORDS = (
    "이번주", "다음주", "담주", "지난주", "저번주", "이번달", "다음달", "지난달", "저번달", "주말",
    "오늘", "내일", "모레", "글피", "어제", "그제", "최근", "최신", "요즘",
)
TIME_WORDS = ("하루종일", "종일", "오전", "오후", "아침", "점심", "저녁")

def _spaced(word: str) -> str:  # 띄어쓰기에 상관없이 원문에서 바로 찾기: "이번주" -> "이\s*번\s*주" (STT 가 띄어 써도, 붙여 써도 맞게)
    return r"\s*".join(map(re.escape, word.replace(" ", "")))

def _spaced_words(words) -> re.Pattern:  # 긴 말부터 ("공지사항" 을 "공지" 로 자르지 않게)
    return re.compile("|".join(_spaced(w) for w in sorted(set(words), key=len, reverse=True)))

DOMAIN_RE = _spaced_words(DOMAIN_WORDS)
NOTICE_CATEGORY_RE = _spaced_words(NOTICE_CATEGORY_WORDS)
PRODUCT_RE = _spaced_words(PRODUCT_WORDS)
PLACE_RE = _spaced_words(PLACE_WORDS)
TIME_RE = _spaced_words(TIME_WORDS)

DATE_RE = re.compile(
    r"(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일"           # 10월 25일, 2026년 10월 25일
    r"|\d{1,2}\s*월|\d{1,2}\s*일"                                # 10월, 25일
    r"|(?:(?:이번|다음|담|지난|저번)\s*주\s*)?[월화수목금토일]\s*요일"  # 월요일, 이번 주 금요일
    r"|" + _spaced_words(DATE_WORDS).pattern
)
# 수량: 숫자 덩어리 + 단위 ("한 판", "1봉지", "이십 키로"). 숫자인지는 normalize_korean_number 가 판단한다
UNIT_ALTERNATION = "|".join(map(re.escape, sorted({*MARKET_UNITS, "명", "사람"}, key=len, reverse=True)))  # 명·사람: 품앗이 인원
QUANTITY_RE = re.compile(rf"(?P<n>\d+|{KOREAN_NUMBER_PATTERN})\s*(?P<u>{UNIT_ALTERNATION})")
BARE_COUNT_RE = re.compile(r"(?<![가-힣\d])(?P<n>\d+|하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(?=더|만)")  # [AI 추가] 261105 장터에서 단위 없이 말한 개수 (「하나 더」 「하나만 할래」). 장터일 때만 쓴다 (품앗이 「둘만 와도 돼」는 사람 수)

# [AI 추가] 261106 품앗이 할 일 — Front 할 일 고르기 버튼 6개(HelpRecruitScreen.jsx TASKS·TASK_HINTS)에 맞춘다. 모집할 때만 쓴다
# 버튼 이름 그대로 말하면 heard, 힌트·다른 말(「제초」「수확」)이면 버튼 이름으로 바꿔 guessed
TASK_WORDS = {
    "심기": r"심기|심어|심을|심는|모종|파종|씨\s*뿌리",
    "밭 갈기": r"밭\s*갈|로터리|두둑",
    "풀 뽑기": r"풀\s*뽑|풀\s*매|제초|김\s*매|잡초",
    "거두기": r"거두|수확|캐기|캐는|캘|따기|따는",
    "나르기": r"나르|날라|옮기|옮겨|운반",
    "고치기": r"고치|고쳐|수리|보수",
}
TASK_RE = re.compile("|".join(f"(?P<t{i}>{p})" for i, p in enumerate(TASK_WORDS.values())))

# [AI 추가] 261106 신청내역(D-06) 후보 팝업의 번호 (「2번」 「두 번째」 「첫 번째」). D-06 에서만 쓴다 (다른 곳의 「두 번」은 횟수)
NUMBER_RE = re.compile(r"(?<![가-힣\d])(?P<n>\d+|첫|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*번(?:\s*째)?(?![지호])")


# # 뽑기 # #
def _found(type_: str, m: re.Match, value: Optional[str] = None, start: Optional[int] = None) -> dict:
    start = m.start() if start is None else start
    return {"word": m.string[start:m.end()], "type": type_, "value": value, "start": start, "end": m.end()}

def _quantity(m: re.Match) -> Optional[dict]:  # 수량이 앞말을 먹는 경우
    # 숫자 덩어리가 앞말까지 먹었으면("오이두 개" -> "오이두") 뒤에서부터 수로 읽히는 만큼만 쓴다 ("두")
    n = m.group("n")
    for i in range(len(n)):
        count = normalize_korean_number(n[i:])
        if count:
            return _found("quantity", m, f"{count}{m.group('u')}", start=m.start("n") + i)
    return None

def _spoken_times(text: str) -> list[dict]:  # [AI 추가] 261112 시각 -> {"type": "time", "value": "HH:MM"}. 두 번째 시각은 첫 시각보다 늦은 쪽
    found, start = [], None
    for m in CLOCK_RE.finditer(text):
        if value := match_to_24hour(m, start):  # [AI 수정] 261112 /ai/chat 과 같은 계산
            found.append(_found("time", m, value))
            start = start or value
    return found

def _candidates(text: str) -> list[dict]:
    found = []
    found += [_found("domain", m, DOMAIN_WORDS[fast_text(m.group())]) for m in DOMAIN_RE.finditer(text)]
    found += [_found("notice_category", m, NOTICE_CATEGORY_WORDS[fast_text(m.group())]) for m in NOTICE_CATEGORY_RE.finditer(text)]
    found += [_found("entity", m) for m in PRODUCT_RE.finditer(text)]
    found += [_found("place", m) for m in PLACE_RE.finditer(text)]
    found += [_found("date_range", m) for m in DATE_RE.finditer(text)]
    found += [_found("time", m) for m in TIME_RE.finditer(text)]
    found += _spoken_times(text)  # [AI 추가] 261112
    found += [q for q in map(_quantity, QUANTITY_RE.finditer(text)) if q]
    return found

def _no_overlap(found: list[dict]) -> list[dict]:  # 겹치는 말 정리
    # 겹치면 먼저 시작하는 말, 같이 시작하면 긴 말 ("감자밭" 장소 > "감자" 상품, "이번 주 금요일" > "이번 주")
    kept, last_end = [], 0
    for k in sorted(found, key=lambda k: (k["start"], -(k["end"] - k["start"]))):
        if k["start"] >= last_end:
            kept.append(k)
            last_end = k["end"]
    return kept


# # intent # #
# 그래프가 쓰는 intent 이름을 그대로 쓴다 (village_intent / market_intent / pumasi_intent).
# 공백을 뺀 발화에 쓴다.
NOTICE_QUESTION_RE = re.compile("|".join(map(re.escape, [cue for _, cues in FIELD_CUES for cue in cues] + list(EXPLAIN_CUES))))  # 공지 상세 항목·뜻을 묻는 말 (notice_query.py 의 FIELD_CUES·EXPLAIN_CUES 그대로)

MARKET_CANCEL_RE = re.compile(r"취소|안살|안사")
MARKET_HISTORY_RE = re.compile(r"주문내역|주문한|뭐주문|시킨거|시켰")
MARKET_VISIT_RE = re.compile(r"언제와|언제오|언제들어|방문|오는날|몇시에와")

PUMASI_RESULT_REPORT_RE = re.compile(r"결과|보고|누가왔|누구왔|다끝났")  # 모집한 품앗이가 끝난 뒤 결과를 알리는 말 (pumasi.py 의 PUMASI_RESULT_REPORT 예시)
PUMASI_CANCEL_RE = re.compile(r"취소")
PUMASI_REQUEST_RE = re.compile(r"모집|구해|구할|구하고|도와줄사람|와줄사람|요청|등록")
PUMASI_APPLIED_RE = re.compile(r"지원한|지원내역|신청한")
PUMASI_APPLY_RE = re.compile(r"지원|참여|도와줄게|도울게|갈게|할래|하고싶")
PUMASI_APPLY_TASK_RE = re.compile(PUMASI_APPLY_RE.pattern + r"|할게")  # [AI 추가] 261119 할 일과 함께 말한 지원 (「고추 따는 거 내가 할게」)


def _ambiguous_domain(t: str, keywords: list[dict], screen: Optional[str]) -> bool:  # [AI 추가] 261119 장터인지 품앗이인지 말로 정해지지 않음
    # 할 일 말(캐는·따는·심는·제초)이 있는데 화면도 「품앗이」 「장터」 같은 말도 없으면 -> 짐작하지 않는다 (작물 이름만으로 장터로 보지 않는다)
    if (screen or "").startswith(("D-", "E-")):  # 장터·품앗이 화면이면 화면이 정한다 (is_market)
        return False
    if any(k["type"] in ("domain", "notice_category") for k in keywords):  # 「품앗이」 「장터」 「공지」를 말함
        return False
    return bool(TASK_RE.search(t))

def _domain(keywords: list[dict]) -> Optional[str]:
    for k in keywords:  # 먼저 말한 기능 영역
        if k["type"] == "domain":
            return k["value"]
    types = {k["type"] for k in keywords}
    if "notice_category" in types:
        return "NOTICE"
    if "entity" in types:  # 상품만 말해도 장터 ("계란 한 판 살래")
        return "MARKET"
    return None

def _intent(text: str, keywords: list[dict], screen: Optional[str] = None) -> Optional[str]:  # 의도 정하기
    t = fast_text(text)
    domain = _domain(keywords)
    if domain in (None, "MARKET") and (screen or "").startswith("E-") and not any(k["type"] == "domain" for k in keywords):
        domain = "PUMASI"  # [AI 추가] 261119 품앗이 화면의 「감자 캐는 거」는 상품 「감자」가 아니다 (is_market 과 같은 기준)
    elif _ambiguous_domain(t, keywords, screen):  # [AI 추가] 261119 [맞아요] 뒤 supervisor 가 나눈다
        return None
    
    if domain == "NOTICE":
        if NOTICE_QUESTION_RE.search(t):
            return "NOTICE_QUESTION"
        return "NOTICE_BROWSE"

    if domain == "MARKET":
        if is_market_reorder(t):  # [AI 추가] 261104 「지난번에 주문한 거 또 줘」가 주문 내역(주문한)으로 빠지지 않게 먼저 본다
            return "MARKET_REORDER"
        if MARKET_CANCEL_RE.search(t):
            return "MARKET_CANCEL"
        if MARKET_HISTORY_RE.search(t):
            return "MARKET_HISTORY"
        if MARKET_CART_WORD_RE.search(t):
            return "MARKET_CART"
        if MARKET_VISIT_RE.search(t):
            return "MARKET_VISIT"
        return "MARKET_PURCHASE"
    
    if domain == "PUMASI":
        if PUMASI_RESULT_REPORT_RE.search(t):  # "모집한 품앗이 결과 보고할래" 는 모집(REQUEST)이 아니다
            return "PUMASI_RESULT_REPORT"
        if PUMASI_CANCEL_RE.search(t):
            return "PUMASI_CANCEL"
        if PUMASI_REQUEST_RE.search(t):
            return "PUMASI_REQUEST"
        if PUMASI_APPLIED_RE.search(t):
            return "PUMASI_LIST"
        if (PUMASI_APPLY_TASK_RE if TASK_RE.search(t) else PUMASI_APPLY_RE).search(t):  # [AI 수정] 261119 할 일과 함께면 「할게」도 지원
            return "PUMASI_APPLY"
        return "PUMASI_LIST"
    
    return None

def is_market(intent: Optional[str], screen: Optional[str]) -> bool:  # [AI 추가] 261105 장터 화면이거나, 품앗이 화면이 아닌 곳에서 한 장터 말
    # 품앗이 화면의 「감자 캐는 거」는 상품 「감자」가 아니다
    return (screen or "").startswith("D-") or ((intent or "").startswith("MARKET") and not (screen or "").startswith("E-"))

def _bare_counts(text: str) -> list[dict]:  # 「하나 더」 -> {"type": "quantity", "value": "1개"}
    found = []
    for m in BARE_COUNT_RE.finditer(text):
        count = normalize_korean_number(m.group("n"))
        if count:
            found.append(_found("quantity", m, f"{count}개"))
    return found

def _tasks(text: str) -> list[dict]:  # [AI 추가] 261106 「제초」 -> {"type": "task", "value": "풀 뽑기"}
    labels = list(TASK_WORDS)
    found = []
    for m in TASK_RE.finditer(text):
        label = labels[int(m.lastgroup[1:])]
        found.append(_found("task", m, label))
    return found

# [AI 추가] 261119 품앗이 지원의 할 일 칩: 앞에 말한 작물을 붙이고, 거두기는 말한 동작으로 (「감자 캐는」 -> 「감자 캐기」)
HARVEST_WORDS = (("캐", "캐기"), ("캘", "캐기"), ("따", "따기"), ("수확", "수확"), ("거두", "거두기"))
NOT_CROP_WORDS = {"내가", "제가", "나", "저", "나도", "저도", "우리", "같이", "함께", "그", "이", "저거", "이거", "그거", "거", "것", "좀", "오늘", "내일"}
WORD_BEFORE_RE = re.compile(r"([가-힣]+)\s?$")

def _crop_before(text: str, start: int, crops: dict) -> Optional[tuple[str, int]]:  # 할 일 바로 앞(띄어쓰기 하나까지)에 말한 작물 -> (작물, 시작)
    gap = text[:start].rstrip()
    if start - len(gap) > 1:
        return None
    if (crop := crops.get(len(gap))):  # 상품 목록에 있는 작물 (「감자」)
        return crop["word"], crop["start"]
    m = WORD_BEFORE_RE.search(gap)  # 상품 목록에 없는 작물 (「고추」). 「고추를」 -> 「고추」
    if not m:
        return None
    word = re.sub(r"(?<=..)[을를]$", "", m.group(1))
    return (word, m.start(1)) if word not in NOT_CROP_WORDS else None

def _apply_tasks(text: str, keywords: list[dict]) -> list[dict]:
    labels = list(TASK_WORDS)
    crops = {k["end"]: k for k in keywords if k["type"] == "entity"}
    found = []
    for m in TASK_RE.finditer(text):
        label = labels[int(m.lastgroup[1:])]
        if label == "거두기":
            label = next((noun for head, noun in HARVEST_WORDS if m.group().startswith(head)), label)
        start = m.start()
        if label != "풀 뽑기" and (crop := _crop_before(text, start, crops)):  # 풀 뽑기는 앞말을 붙이지 않는다 (「마을회관 풀 뽑기」)
            label, start = f"{crop[0]} {label}", crop[1]
        found.append(_found("task", m, label, start=start))
    return found

def apply_task_name(text: str) -> Optional[str]:  # [AI 추가] 261120 지원하려는 할 일 이름 (「감자 캐는 품앗이 지원할래」 -> 「감자 캐기」). 없으면 None
    """키워드 창의 지원 할 일 칩과 같은 이름을 쓴다 (pumasi.py 가 「지금은 감자 캐기 모집이 없어요」에 쓴다)."""
    tasks = _apply_tasks(text or "", _no_overlap(_candidates(text or "")))
    return tasks[0]["value"] if tasks else None

def _numbers(text: str) -> list[dict]:  # [AI 추가] 261106 「두 번째」 -> {"type": "number", "value": "2번"}
    found = []
    for m in NUMBER_RE.finditer(text):
        n = m.group("n")
        count = 1 if n in ("첫", "한") else normalize_korean_number(n)
        if count:
            found.append(_found("number", m, f"{count}번"))
    return found

# [AI 추가] 261104 품앗이 모집 화면 (HelpRecruitScreen: 할 일 E-02, 날짜 E-02d, 시간 E-03, 장소 E-03p, 인원 E-03a, 준비물 E-03e, 확인 E-04) [AI 수정] 261109 3단계 -> 6단계
PUMASI_REQUEST_SCREENS = {"E-02", "E-02d", "E-03", "E-03p", "E-03a", "E-03e", "E-04"}

def extract_keywords(text: str, screen: Optional[str] = None) -> dict:
    """{"intent": "NOTICE_BROWSE" | ... | None, "keywords": [{word, type, value, start, end}, ...]} (원문 순서)
    품앗이 모집 화면이거나 모집하는 말이면 날짜를 미리 확인해 02 확인 단계에서 읽을 문장을 함께 준다:
      confirm_text  02 에서 읽을 문장 (없으면 None -> 지금처럼 소리 없음)
      date_check    날짜와 요일이 다를 때만 {"date", "said_weekday", "weekday"} -> 「아니」면 날짜만 다시 묻는다
      date_invalid  모집 날짜로 쓸 수 없을 때(없는 날·지난 날·오늘) True
    「7일」처럼 일만 말한 날짜는 모집할 때만 읽으므로 다른 화면·의도에서는 확인하지 않는다."""
    keywords = _no_overlap(_candidates(text or ""))
    intent = _intent(text, keywords, screen)  # [AI 수정] 261119 screen
    if is_market(intent, screen):  # [AI 추가] 261105 「하나 더」 -> 1개
        keywords = _no_overlap(keywords + _bare_counts(text or ""))
    if screen == "D-06":  # [AI 추가] 261106 후보 팝업 번호
        keywords = _no_overlap(keywords + _numbers(text or ""))
    if screen in PUMASI_REQUEST_SCREENS or intent == "PUMASI_REQUEST":  # [AI 추가] 261106 할 일
        keywords = _no_overlap(keywords + _tasks(text or ""))
    if intent == "PUMASI_APPLY":  # [AI 추가] 261119 지원할 할 일 (화면과 상관없이)
        keywords = _no_overlap(keywords + _apply_tasks(text or "", keywords))
    result = {"intent": intent, "keywords": keywords, "confirm_text": None, "date_check": None, "date_invalid": False}
    if screen in PUMASI_REQUEST_SCREENS or intent == "PUMASI_REQUEST":
        result.update(request_date_check(text or "") or {})
    result["chips"] = pick_chips(text or "", keywords, intent, screen)  # [AI 추가] 261105
    if result["confirm_text"] is None:  # [AI 추가] 261105 날짜 확인 문장이 있으면 그것을 먼저 읽는다
        result["confirm_text"] = confirm_sentence(text or "", result["chips"], intent, screen)
    return result


# # 칩 # # [AI 추가] 261105 FE 요청 4번 (키워드창 v2 02 확인 단계)
MAX_CHIPS = 3
NOT_CHIP_TYPES = {"domain"}  # 칩으로 만들지 않는 말: 기능 이름(품앗이·장터·공지). 동작 말(담기·취소·모집)은 애초에 keywords 에 없다 (11/04 결정)

# 품앗이 모집 단계 화면마다 먼저 보여 줄 칸 (할 일은 아직 규칙으로 뽑지 않는다)  # [AI 수정] 261110 칩 타입 3개 -> 6개
STEP_CHIP_TYPES = {
    "E-02":  ("task",),        # 할 일
    "E-02d": ("date_range",),  # 날짜
    "E-03":  ("time",),        # 시간
    "E-03p": ("place",),       # 장소
    "E-03a": ("quantity",),    # 인원
    "E-03e": ("entity",),      # 준비물 (장갑·호미 등 — 맞는 type 있으면 바꿔 주세요)
}
MARKET_CHIP_TYPES = ("entity", "quantity", "number")  # [AI 수정] 261106 번호

def _chip(k: dict, text: str, source: str = "heard") -> dict:  # 장소, 시간은 이 칩으로 표헌 가능
    # 장소: 「마을회관」은 PLACE_RE가 원문에서 찾은 낱말 그대로 칩
    # 시간: 「오전」·「하루 종일」도 TIME_RE가 찾은 낱말 그대로 칩
    return {"text": text, "source": source, "type": k["type"]}

def _time_chip(k: dict, text: str, pumasi_request: bool) -> dict:  # 시간 칩 [AI 추가] 261112
    return _chip()

def _date_chip(k: dict, text: str, pumasi_request: bool) -> dict:  # 날짜 칩
    # 모집할 때 "7일"만 말했으면 "11월 7일"로 월을 붙인다 -> 덧붙인 말(guessed). 
    # "11월 7일"처럼 다 말하거나 "17일까지" 같은 마감 말은 그대로 heard
    if pumasi_request:
        m = pumasi.REQUEST_DAY_ONLY_RE.search(text, k["start"])
        if m and m.start() == k["start"] and m.end() == k["end"]:
            _, said = pumasi.day_only_date(int(m.group("od")), pumasi.now_kst().date())
            return _chip(k, said, "guessed")
    return _chip(k, k["word"])

def _quantity_chip(k: dict, market: bool) -> dict:  # 수량 칩
    # 장터는 말한 단위를 개수로 바꾼다 ("두 판" -> "2개") : 단위가 바뀌면 덧붙인 말(guessed)
    # "세 개" -> "3개" : heard
    if market and k["value"]:
        count = re.match(r"\d+", k["value"]).group()
        return _chip(k, f"{count}개", "heard" if k["value"].endswith("개") else "guessed")
    return _chip(k, k["value"] or k["word"])

def _time_keywords(text: str, keywords: list[dict]) -> list[dict]:  # [AI 추가] 261112 「오전에 오전에」 문제
    """시각이 있으면 시간대만 말한 낱말(「오전」)은 빼고, 시각 두 개는 칩 하나(시작 ~ 끝)로 합친다. 같은 시간대 낱말은 하나만."""
    clocks = [k for k in keywords if k["type"] == "time" and k["value"]]
    if len(clocks) == 2:
        a, b = clocks
        clocks = [{**a, "word": text[a["start"]:b["end"]], "value": (a["value"], b["value"]), "end": b["end"]}]
    kept, seen = [], set()
    for k in keywords:
        if k["type"] != "time":
            kept.append(k)
        elif clocks:
            if k["start"] == clocks[0]["start"]:  # 첫 시각 자리에 시각 칩. 나머지 시간 낱말은 뺀다
                kept.extend(clocks)
        elif fast_text(k["word"]) not in seen:
            seen.add(fast_text(k["word"]))
            kept.append(k)
    return kept

# 02 확인 단계 칩. 최대 3개, 지금 단계 칸부터 (같은 단계 안에서는 말한 순서).
def pick_chips(text: str, keywords: list[dict], intent: Optional[str], screen: Optional[str] = None) -> list[dict]:
    # [{"text": 칩 글자, "source": "heard"(말한 그대로) | "guessed"(덧붙이거나 바꾼 말), "type": keywords 의 type}]
    pumasi_request = screen in PUMASI_REQUEST_SCREENS or intent == "PUMASI_REQUEST"
    market = is_market(intent, screen)
    first = STEP_CHIP_TYPES.get(screen) or (MARKET_CHIP_TYPES if market else ())

    keywords = _time_keywords(text, keywords)  # [AI 추가] 261112
    chips = []
    for k in keywords:
        if k["type"] in NOT_CHIP_TYPES:
            continue
        if k["type"] == "date_range":  # 날짜
            chips.append(_date_chip(k, text, pumasi_request))
        elif k["type"] == "quantity":  # 수량
            chips.append(_quantity_chip(k, market))
        elif k["type"] == "task":  # [AI 추가] 261106 할 일: 버튼 이름. 버튼 이름으로 말했으면(「풀 뽑」) heard
            heard = fast_text(k["value"]).startswith(fast_text(k["word"]))
            chips.append(_chip(k, k["value"], "heard" if heard else "guessed"))
        elif k["type"] == "number":  # [AI 추가] 261106 번호 「두 번째」 -> 「2번」
            chips.append(_chip(k, k["value"]))
        elif k["type"] == "time" and k["value"]:  # [AI 추가] 261112 시각: 화면과 같은 읽기 (「낮 12시」). 말과 다르게 읽히면 guessed
            text_ = time_range_words(*k["value"]) if isinstance(k["value"], tuple) else clock_words(k["value"])
            said = fast_text(k["word"]).replace("부터", "").replace("에서", "")
            chips.append(_chip(k, text_, "heard" if said == fast_text(text_.replace("~", "")) else "guessed"))
        else:  # 장소, 시간
            chips.append(_chip(k, k["word"]))
    chips.sort(key=lambda c: c["type"] not in first)  # 지금 단계 칸을 앞으로 (sort 는 순서를 지킨다)
    return chips[:MAX_CHIPS]


# # 확인 음성 # # [AI 추가] 261105 FE 요청 5-1 (02 확인 단계 confirm_text)
# 칩 값 + 동작 말 + 「~할까요?」. 동작은 어르신 말 그대로가 아니라 화면에서 일어날 일로 말한다.
# 칩이 없으면(못 알아들음) None -> Front 는 소리 없이 칩·버튼만 보여 준다.
# 아직 안 하는 것: 상품 규격(「계란 15구」)·마감 방문 안내  [AI 수정] 261106 할 일·번호 칩은 넣음  [AI 수정] 261119 함께하기(지원) 넣음
MARKET_REMOVE_RE = re.compile(r"빼|안살|안사|취소|필요없")
MARKET_CHANGE_RE = re.compile(r"만할래|만해|만주|바꿔|바꿀|수정|변경|줄여|줄일|늘려|늘릴")
MARKET_MORE_RE = re.compile(r"더")
MARKET_CART_SCREEN, MARKET_HISTORY_SCREEN = "D-02", "D-06"
MARKET_QUESTION_INTENTS = {"MARKET_VISIT", "MARKET_HISTORY"}

def _object(words: str) -> str:  # 「계란」 -> 「계란을」, 「계란 2개」 -> 「계란 2개를」
    return josa(words, "을", "를")

def _market_confirm(t: str, chips: list[dict], intent: Optional[str], screen: Optional[str]) -> str:
    if intent in MARKET_QUESTION_INTENTS and screen != MARKET_HISTORY_SCREEN:  # 「계란 언제 와?」 처럼 묻는 말은 확인할 동작이 없다
        return None
    # 날짜를 먼저 읽는다 (「9월 30일 계란」). 칩 순서는 상품이 먼저일 수 있다
    dates = [c["text"] for c in chips if c["type"] == "date_range"]
    names = [c["text"] for c in chips if c["type"] not in ("date_range", "quantity", "number")]  # [AI 수정] 261106
    numbers = [c["text"] for c in chips if c["type"] == "number"]  # [AI 추가] 261106
    if numbers and not names:  # [AI 추가] 261106 후보 팝업에서 번호만 말함: 「2번 물건」
        names = [f"{numbers[0]} 물건"]
    products = " ".join(dates + names)
    quantity = next((c["text"] for c in chips if c["type"] == "quantity"), None)
    has_date = bool(dates)
    values = " ".join(filter(None, [products, quantity]))

    if screen == MARKET_HISTORY_SCREEN or intent == "MARKET_CANCEL":  # 신청내역: 취소·수량 바꾸기
        if MARKET_CHANGE_RE.search(t) and quantity and products:
            return f"{_object(products)} {josa(quantity, '으로', '로')} 바꿀까요?"
        if MARKET_REMOVE_RE.search(t) and products:
            return f"{_object(products)} 취소할까요?" if has_date or numbers else f"{products} 주문을 취소할까요?"  # [AI 수정] 261106 
        if numbers:  # [AI 추가] 261106 취소 후보 팝업에서 번호만 말함 (Front 회신: 팝업도 화면은 D-06)
            return f"{_object(products)} 취소할까요?"
        return f"{_object(values)} 어떻게 할까요?"

    if screen == MARKET_CART_SCREEN:  # 장바구니: 빼기·더 담기
        if MARKET_REMOVE_RE.search(t) and products:
            return f"장바구니에서 {_object(products)} 뺄까요?"
        if MARKET_MORE_RE.search(t) and quantity and products:
            return f"{_object(products)} {quantity} 더 담을까요?"
        if quantity and products:
            return f"{values} 담을까요?"
        return f"{_object(values)} 어떻게 할까요?"

    if intent == "MARKET_PURCHASE" or screen == "D-01":  # 상품 고르기: 담기 (수량을 안 말했으면 어떻게 할지 묻는다)
        if MARKET_REMOVE_RE.search(t) and products:
            return f"장바구니에서 {_object(products)} 뺄까요?"
        return f"{values} 담을까요?" if quantity and products else f"{_object(values)} 어떻게 할까요?"
    return f"{_object(values)} 어떻게 할까요?"

def _pumasi_request_confirm(t: str, chips: list[dict]) -> str:
    # 「11월 7일 토요일, 오전에 마을회관에서 2명 모집할까요?」 — 날짜는 요일까지 붙여 읽는다 (덧붙인 월도 그대로)
    found = pumasi.find_request_date(pumasi.answer_text(t), day_only=True)
    day = found["day"] if found else None
    date = f"{pumasi.korean_day(day.isoformat())} {pumasi.WEEKDAYS[day.weekday()]}요일" if day else None
    rest, task = [], None  # [AI 수정] 261106 
    for c in chips:
        if c["type"] == "task":  # [AI 추가] 261106 할 일은 맨 뒤에 「~를 모집할까요?」
            task = task or c["text"]
        elif c["type"] == "date_range":
            if date is None:
                rest.append(c["text"])
        elif c["type"] == "place":
            rest.append(c["text"] + "에서")
        elif c["type"] == "time":
            if " ~ " in c["text"]:  # [AI 추가] 261112 「오전 10시 ~ 오전 11시」 -> 「오전 10시부터 오전 11시까지」
                start, end = c["text"].split(" ~ ")
                rest.append(f"{start}부터 {end}까지")
            else:
                rest.append(c["text"] if c["text"].endswith("종일") else c["text"] + "에")
        else:
            rest.append(c["text"])
    if task:  # [AI 추가] 261106 "11월 7일 토요일, 마을회관에서 풀 뽑기를 모집할까요?""
        rest.append(_object(task))
    if date and rest:
        return f"{date}, {' '.join(rest)} 모집할까요?"
    if date:
        return f"{date}에 모집할까요?"
    return f"{' '.join(rest)} 모집할까요?"

# [AI 추가] 261106 FE 5-4: 동작 말만 하고 칩이 없을 때 (「취소해 줘」). 알아들은 것이므로 무엇을 할지 묻는다
MARKET_BUY_RE = re.compile(r"담아|담을|넣어|살래|살게|사줘|사고싶|주문할|주문해|시킬|시켜")

def _action_only_confirm(t: str, intent: Optional[str], screen: Optional[str]) -> Optional[str]:
    if screen == MARKET_HISTORY_SCREEN or intent == "MARKET_CANCEL":
        if MARKET_CHANGE_RE.search(t):
            return "무엇을 바꿀까요?"
        if MARKET_REMOVE_RE.search(t):
            return "무엇을 취소할까요?"
    elif screen == MARKET_CART_SCREEN and MARKET_REMOVE_RE.search(t):
        return "장바구니에서 무엇을 뺄까요?"
    if is_market(intent, screen) and MARKET_BUY_RE.search(t):
        return "무엇을 담을까요?"
    if (screen in PUMASI_REQUEST_SCREENS or intent == "PUMASI_REQUEST") and PUMASI_REQUEST_RE.search(t):
        return "무엇을 모집할까요?"
    if intent == "PUMASI_APPLY":  # [AI 추가] 261119 「품앗이 지원할래」
        return "지원할 품앗이를 찾아볼까요?"
    return None

def _pumasi_apply_confirm(chips: list[dict]) -> str:  # [AI 추가] 261119 FE 회신 B안
    # 02 는 모집 목록을 보기 전이라 「찾아서」로 말한다. 확정은 /ai/chat 의 「~ 품앗이에 지원하시겠어요?」 한 번
    dates = [c["text"] for c in chips if c["type"] == "date_range"]
    rest = [c["text"] for c in chips if c["type"] != "date_range"]
    return f"{' '.join(dates + rest)} 품앗이를 찾아서 지원할까요?"

def confirm_sentence(text: str, chips: list[dict], intent: Optional[str], screen: Optional[str] = None) -> Optional[str]:
    """02 확인 단계에서 읽을 한 문장. 만들 수 없으면 None (소리 없음)."""
    t = fast_text(text)
    if not chips:  # [AI 수정] 261106 동작 말만 했으면 무엇을 할지 묻고, 그것도 아니면 None (못 알아들음)
        return _action_only_confirm(t, intent, screen)
    if intent == "PUMASI_APPLY":  # [AI 추가] 261119 화면과 상관없이
        return _pumasi_apply_confirm(chips)
    market = is_market(intent, screen)
    if market:
        return _market_confirm(t, chips, intent, screen)
    if screen in PUMASI_REQUEST_SCREENS or intent == "PUMASI_REQUEST":
        return _pumasi_request_confirm(text, chips)
    if intent is None and _ambiguous_domain(t, chips, screen):  # [AI 추가] 261119 장터·품앗이가 헷갈림: 짐작하지 않고 묻는다 (FE 규칙 3)
        return f"{_object(' '.join(c['text'] for c in chips))} 어떻게 할까요?"
    return None  # 공지·함께하기 등은 아직 만들지 않는다
