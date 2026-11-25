# 검색 조건(NoticeSearchQuery)으로 공지를 Python 에서 찾는다 — LLM 을 부르지 않는다 [AI 추가] 261011
# 검색 대상: 목록 API 에서 이미 받은 제목·요약·분류 (공지 상세를 따로 부르지 않는다)
import re  # [AI 추가] 261125
import unicodedata  # [AI 추가] 261125
from typing import Callable, Optional

from app.ai.services.list_filter import describe_date_range, in_date_range, matches_keywords, valid_day
from app.ai.services.notice_service import NOTICE_CATEGORY_LABELS, NOTICE_SOURCE_LABELS
from app.ai.nodes.notice_query import NOTICE_SHOW_LIMIT, NoticeSearchQuery


def notice_day(notice: dict) -> Optional[str]:  # 공지의 날짜: 원문 일정이 날짜로 읽히면 그 날, 아니면 게시일
    return (
        valid_day(notice.get("eventDate"))
        or valid_day(notice.get("publishStart"))
        or valid_day(notice.get("asOf"))
    )

def notice_text(notice: dict) -> str:  # 키워드 검색을 위해서 사용되는 함수
    return f'{notice.get("title") or ""} {notice.get("summary") or ""} {notice.get("category") or ""}'  # 제목, 요약, 분류를 공백으로 하나로 이은 문자열 (값이 없으면 빈 문자열)

def latest_first(notices: list[dict]) -> list[dict]:  # 최근 게시 순 (모의 데이터는 순서가 섞여 있다)
    return sorted(notices, key=lambda n: str(n.get("publishStart") or ""), reverse=True)

def deadline_first(notices: list[dict]) -> list[dict]:  # 마감 임박순, 마감 날짜가 없으면 맨 뒤 (화면 NoticeListScreen byDeadline 과 같은 규칙) [AI 추가] 261029
    return sorted(notices, key=lambda n: valid_day(n.get("applicationDeadline")) or "9999-99-99")


def has_search_filter(q: NoticeSearchQuery) -> bool:  # 검색어·분류·출처·날짜 중 거를 조건이 하나라도 있는지 (있으면 게시 중인 공지 전체에서 찾는다) [AI 추가] 261109
    return bool(q.include_keywords or q.exclude_keywords or q.category or q.source or q.date_from or q.date_to)

def is_group_only(q: NoticeSearchQuery) -> bool:  # "지자체 공지", "이장님 공지"처럼 묶음만 말함 (검색어·날짜 없음) [AI 추가] 261029
    return bool(q.category or q.source) and not (q.include_keywords or q.exclude_keywords or q.date_from or q.date_to)

def matches_notice_query(notice: dict, q: NoticeSearchQuery) -> bool:  # 공지 하나가 분류·출처·검색어·날짜 조건을 모두 맞추는지 [AI 추가] 261109
    # 백엔드는 분류 이름(label)을, 모의 상세는 코드를 줄 수 있어 둘 다 받는다
    if q.category and notice.get("category") not in (q.category, NOTICE_CATEGORY_LABELS[q.category]):  # 분류를 안맞춤
        return False
    if q.source and notice.get("noticeSource") != q.source:  # 출처를 안맞춤
        return False
    if not matches_keywords(notice_text(notice), q.include_keywords, q.exclude_keywords):  # 검색어를 안맞춤
        return False
    return in_date_range(notice_day(notice), q.date_from, q.date_to)  # 날짜를 안맞춤

def search_notices(notices: list[dict], q: NoticeSearchQuery) -> list[dict]:  # 조건에 맞는 공지를 골라 보여줄 순서로 정렬해 반환 [AI 추가] 261109
    found = latest_first([n for n in notices if matches_notice_query(n, q)])
    # "최근 공지" 처럼 최근순을 말했을 때만 게시순, 그 밖에는 화면과 같은 마감 임박순 (마감이 같으면 최근 것부터) [AI 수정] 261029
    return found if q.sort == "LATEST" else deadline_first(found)

# [AI 추가] 261125 정확한 공지 제목으로 검색할 경우 해당 공지 바로 열기
TITLE_BRACKET_RE = re.compile(r"\[[^\]]*\]|\([^)]*\)|<[^>]*>|【[^】]*】|〔[^〕]*〕")  # 제목의 괄호 부분: [위클리오늘]·<화제>·(종합)·(탈곡기·콤바인) [AI 추가] 261125

def title_key(text) -> str:  # 제목 비교용: 공백·문장부호를 빼고 글자·숫자만 (STT 띄어쓰기 차이를 흡수) [AI 수정] 261125
    return "".join(ch for ch in str(text or "").casefold() if ch.isalnum())

def title_keys(title) -> set[str]:  # 제목을 비교할 두 형태: 괄호 부분까지 그대로 / 괄호 부분을 뺀 것 (말머리는 보통 말하지 않는다) [AI 추가] 261125
    title = unicodedata.normalize("NFKC", str(title or ""))
    return {key for key in (title_key(title), title_key(TITLE_BRACKET_RE.sub(" ", title))) if key}

def exact_notice_titles(notices: list[dict], q: NoticeSearchQuery, utterance: str) -> tuple[list[dict], bool]:  # [AI 수정] 261125 사용자 발화 원문과 공지의 title 필드를 비교하는 함수
    # 말끝 목록(NOTICE_TITLE_REQUEST_END)으로 제목만 잘라내지 않고, 제목이 발화 안에 통째로 들어 있는지 본다 (말끝이 무엇이든 맞는다)
    #   1) 발화 안에 들어 있는 제목을 모은다 (한 제목의 두 형태 중 더 길게 맞은 것)
    #   2) 그중 다른 모은 제목 안에 포함된 짧은 제목은 뺀다 (긴 제목을 끝까지 말했다)
    #   3) 남은 제목을 포함하는 더 긴 제목의 공지도 후보에 넣는다 (「역량강화 사업 공모 안내」 -> 「청년 리더십 등 역량강화 사업 공모 안내」도)
    #   -> (후보 공지, 원래 제목을 통째로 말했는지)
    #   [AI 수정] 261125 FE 확인: 괄호를 뺀 제목은 「영암군 소식」처럼 흔한 말과 같아질 수 있다
    #   -> 원래 제목(괄호 포함)을 말했을 때만 True: 호출한 쪽이 1건이면 바로 열고, 여러 건이면 이 후보만 목록으로
    #   -> 괄호를 뺀 제목으로만 맞으면 False: 바로 열지 않고 키워드 검색 결과 맨 앞에 둔다 (titles_first)
    spoken = title_key(unicodedata.normalize("NFKC", str(utterance or "")))
    if not spoken or not q.include_keywords:
        return [], False

    # 검색어 추출 결과와 별개로 전체 제목을 비교하되 출처·분류·날짜·제외 조건은 유지한다.
    title_query = q.model_copy(update={"include_keywords": []})  # 제목을 비교할 때는 include_keywords 조건만 비우기. 출처·분류·날짜·제외 키워드 조건은 유지.
    titled = [(n, keys) for n in search_notices(notices, title_query) if (keys := title_keys(n.get("title")))]

    inside = {max(hit, key=len) for _, keys in titled if (hit := [k for k in keys if k in spoken])}  # 1)
    said = {key for key in inside if not any(key != other and key in other for other in inside)}  # 2)
    full_titles = {title_key(unicodedata.normalize("NFKC", str(n.get("title") or ""))) for n, _ in titled}
    exact = bool(said) and said <= full_titles  # 말한 제목이 모두 원래 제목 그대로

    found = list({n["noticeId"]: n for n, keys in titled if any(s in k for k in keys for s in said)}.values())  # 3)
    return found, exact

def titles_first(titles: list[dict], found: list[dict]) -> list[dict]:  # 제목이 맞은 공지를 맨 앞에, 그 뒤에 키워드 검색 결과 (겹치면 한 번만) [AI 추가] 261125
    ids = {n["noticeId"] for n in titles}
    return titles + [n for n in found if n["noticeId"] not in ids]

NOTICE_GROUP_SHOW_LIMIT = 3  # "이장님 공지"처럼 출처·분류 묶음째 물으면 읽어줄 개수. 공지 화면의 한 페이지에 3건 보여주는 것에 맞춘다 [AI 수정] 261029
def show_limit(q: NoticeSearchQuery) -> int:  # "복지 공지 3개" 처럼 개수를 말하면 그 개수
    # [AI 수정] 261114 묶음만 말했을 때만 3건. 출처 안에서 검색어로 찾으면(화면 C-06·C-07 에서의 검색 포함) 일반 검색처럼 최대 20건 -> 검색 결과(searched_ids)를 화면이 쪽 넘기기로 보여 줄 수 있다
    return q.requested_limit or (NOTICE_GROUP_SHOW_LIMIT if is_group_only(q) else NOTICE_SHOW_LIMIT)

def describe_notice_query(q: NoticeSearchQuery) -> str:  # 예: "노인·교육, 농사 제외, 복지 혜택, 9월 10일~9월 20일"
    parts = []
    if q.include_keywords:
        parts.append("·".join(q.include_keywords))
    if q.exclude_keywords:
        parts.append(f'{"·".join(q.exclude_keywords)} 제외')
    if q.category:
        parts.append(NOTICE_CATEGORY_LABELS[q.category])
    if q.source:
        parts.append(f"{NOTICE_SOURCE_LABELS[q.source]} 공지")
    if days := describe_date_range(q.date_from, q.date_to):
        parts.append(days)
    return ", ".join(parts)

# 최근에 본 공지 (최근 것부터) [AI 추가] 261011
def named_notices(pool: list[dict], q: NoticeSearchQuery) -> list[dict]:  # 이름으로 가리킨 공지 후보 [AI 추가] 261125
    # 검색어가 모두 들어 있는 공지를 먼저, 없으면 하나라도 들어 있는 공지 (「일대일 맞춤형 금융컨설팅」 -> 셋 다 맞는 공지 1건)
    matching = list({n["noticeId"]: n for n in pool if matches_keywords(notice_text(n), q.include_keywords, q.exclude_keywords)}.values())
    return [n for n in matching if matches_keywords(notice_text(n), q.include_keywords, require_all=True)] or matching

def resolve_notice_target(
    q: NoticeSearchQuery, shown: list[dict], notice_list: list[dict], current_notice_id: Optional[str], viewed: list[dict] = (),
    load_all: Optional[Callable[[], list[dict]]] = None,  # [AI 추가] 261125 게시 중인 공지 전체 (최근 목록에 없을 때만 부른다)
) -> tuple[Optional[str], list[dict]]:
    # 어느 공지를 가리키는지를 noticeId로 확정
    """REFERENCE·QUESTION 이 가리키는 공지 -> (noticeId, 후보 목록).

    후보가 둘 이상이면 하나를 임의로 고르지 않고 (None, 후보들) 을 돌려준다 -> 번호로 다시 묻는다.
    """
    if q.ordinal:  # 번호는 사용자에게 보여준 목록 기준  (공지 전체에 대해서 몇 번째인지 판단)
        i = q.ordinal - 1
        return (shown[i]["noticeId"] if 0 <= i < len(shown) else None), []

    if q.include_keywords or q.exclude_keywords:
        for pool in (shown, notice_list):  # 보여준 목록에서 먼저 찾고, 없으면 받아 둔 최근 목록에서
            found = named_notices(pool, q)  # [AI 수정] 261125
            if len(found) == 1:
                return found[0]["noticeId"], []
            if found:
                return None, found[:NOTICE_SHOW_LIMIT]
        
        # [AI 추가] 261125 FE ①: 최근 20건에 없으면 게시 중인 공지 전체에서 한 번 더 찾는다 (BROWSE 처럼). 딱 1건이면 그 공지
        #   전에는 QUESTION 이 최근 20건에서만 찾고, 못 찾으면 보던 공지가 없는 목록 화면에서 「먼저 골라 주세요」(C-01)로 빠졌다
        if load_all and len(found := named_notices(load_all(), q)) == 1:
            return found[0]["noticeId"], []
        if q.intent == "REFERENCE" or not current_notice_id:
            return None, []  # 하나로 못 정했다 -> 호출한 쪽이 전체 공지 검색(BROWSE)으로 바꿔 목록(C-08)이나 0건 화면을 보여 준다
        # QUESTION 인데 보던 공지가 있으면(C-02) 지금 보던 공지에 대한 질문으로 본다 ("신청서 언제까지 내?" 의 「신청서」는 제목에 없다) (아래)

    if q.previous and len(viewed) > 1:  # "저번 공지" 인데 최근에 본 공지가 여럿 -> 어느 것인지 묻는다 [AI 추가] 261011
        return None, list(viewed)
    if current_notice_id:  # [AI 추가] 261116 공지 상세(C-02)에서 "어디서 해?" 같은 질문은 여기서 보던 공지로 정해진다 (복지 상세 W-02 는 notice.py 의 # # 4-1.)
        return current_notice_id, []
    if len(shown) == 1:  # 하나만 보여줬으면 "그거" 는 그 공지
        return shown[0]["noticeId"], []
    return None, []

def step_notice(notices: list[dict], current_notice_id: Optional[str], step: int) -> tuple[Optional[dict], Optional[str]]:  # [AI 추가] 261011
    """게시 순서로 step 만큼 옮긴 공지 -> (공지, 못 옮긴 이유).

    게시일(publishStart) 이 같은 공지는 noticeId 로 순서를 정한다. 이유: "no_current" | "first" | "last"
    """
    ordered = sorted(notices, key=lambda n: (str(n.get("publishStart") or ""), n["noticeId"]))  # 먼저 올라온 것부터
    index = next((i for i, n in enumerate(ordered) if n["noticeId"] == current_notice_id), None)
    if index is None:
        return None, "no_current"
    target = index + step
    if target < 0:
        return None, "first"
    if target >= len(ordered):
        return None, "last"
    return ordered[target], None
