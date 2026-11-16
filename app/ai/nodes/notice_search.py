# 검색 조건(NoticeSearchQuery)으로 공지를 Python 에서 찾는다 — LLM 을 부르지 않는다 [AI 추가] 261011
# 검색 대상: 목록 API 에서 이미 받은 제목·요약·분류 (공지 상세를 따로 부르지 않는다)
from typing import Optional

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
def resolve_notice_target(q: NoticeSearchQuery, shown: list[dict], notice_list: list[dict], current_notice_id: Optional[str], viewed: list[dict] = ()) -> tuple[Optional[str], list[dict]]:
    # 어느 공지를 가리키는지를 noticeId로 확정
    """REFERENCE·QUESTION 이 가리키는 공지 -> (noticeId, 후보 목록).

    후보가 둘 이상이면 하나를 임의로 고르지 않고 (None, 후보들) 을 돌려준다 -> 번호로 다시 묻는다.
    """
    if q.ordinal:  # 번호는 사용자에게 보여준 목록 기준  (공지 전체에 대해서 몇 번째인지 판단)
        i = q.ordinal - 1
        return (shown[i]["noticeId"] if 0 <= i < len(shown) else None), []

    if q.include_keywords or q.exclude_keywords:
        for pool in (shown, notice_list):  # 보여준 목록에서 먼저 찾고, 없으면 받아 둔 최근 목록에서
            found = list({n["noticeId"]: n for n in pool
                          if matches_keywords(notice_text(n), q.include_keywords, q.exclude_keywords)}.values())
            if len(found) == 1:
                return found[0]["noticeId"], []
            if found:
                return None, found[:NOTICE_SHOW_LIMIT]
        if q.intent == "REFERENCE":
            return None, []  # 목록에 없다 -> 호출한 쪽이 전체 공지 검색으로 바꾼다
        # QUESTION 의 검색어가 목록에 없으면 지금 보던 공지에 대한 질문으로 본다 (아래)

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
