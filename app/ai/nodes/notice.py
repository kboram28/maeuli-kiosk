import re
import json
import requests
from typing import Optional

from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    NOTICE_SOURCE_LABELS,  # [AI 추가] 260929
    fetch_notice_list,
    fetch_notice_detail,
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925
from app.ai.services.list_filter import valid_day
# 발화 -> 검색 조건 (규칙 또는 LLM 1회), 검색 조건 -> 공지 (Python) [AI 수정] 261011
from app.ai.nodes.notice_query import (  # 검색 조건
    NoticeSearchQuery, classify_current_followup, parse_notice_query, parse_notice_rules
)
from app.ai.nodes.notice_search import (  # 공지 검색
    describe_notice_query, has_search_filter, latest_first, resolve_notice_target, search_notices, show_limit,
    step_notice,  # [AI 추가] 261011
)

# 흐름 [AI 수정] 261011
#   village_info: 발화를 NoticeSearchQuery 로 읽는다
#     규칙(0회) -> 보던 공지가 있으면 Jev 로 "그 공지 얘기인가"(0.2~0.5초) -> 아니면 GPT 파서 1회 (사용자 발화만 보낸다)
#     - BROWSE  -> browse_notices: 같은 조건으로 Python 검색 (LLM 없음)
#     - REFERENCE/QUESTION -> 보여준 목록에서 Python 으로 공지를 찾는다 -> question_notice
#   question_notice: 고르기만 했으면 요약, 상세 항목 질문이면 그 값, 뜻 설명이 필요할 때만 RAG LLM

# notice_context 에 이번 턴에만 싣는 값 (다음 턴에 남지 않게 지운다)
NOTICE_TURN_KEYS = ("query", "target", "candidates", "keyword_rule", "target_version", "nav_edge")
NOTICE_UNCLEAR_MESSAGE = "제가 잘못 알아들었나 봐요. 어떤 소식이 필요하신지 다시 말씀해 주세요."  # [AI 추가] 261011
NOTICE_VIEWED_LIMIT = 3  # 최근에 본 공지를 몇 개까지 기억할지 [AI 추가] 261011
NOTICE_LIST_ERROR = "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요."


def source_tag(notice: dict) -> str:  # 예: "[마을이장] " — 출처를 모르면 빈 문자열 [AI 추가] 260929
    label = NOTICE_SOURCE_LABELS.get(notice.get("noticeSource"))
    return f"[{label}] " if label else ""

def shown_notices(state: AppState) -> list[dict]:  # 사용자에게 번호를 붙여 보여준 목록 (조건 검색 결과일 수 있다)
    return (state.get("notice_context") or {}).get("items") or state.get("notice_list", [])

def without_turn_keys(notice_context: Optional[dict]) -> dict:
    return {k: v for k, v in (notice_context or {}).items() if k not in NOTICE_TURN_KEYS}

def load_notice_list(state: AppState) -> tuple[list[dict], Optional[dict]]:  # (목록, 오류 응답)
    if notices := state.get("notice_list"):
        return notices, None
    try:
        return fetch_notice_list(state.get("session_id"), state.get("session_token")), None
    except BackendUserError as e:  # [AI 수정] 260925
        return [], {"response": e.message, "action": "NOTICE_API_ERROR", "notice_list": []}
    except requests.RequestException:
        return [], {"response": NOTICE_LIST_ERROR, "action": "NOTICE_API_ERROR", "notice_list": []}


def village_info_agent_node(state: AppState):
    text = state.get("user_message", "")
    current_notice_id = state.get("current_notice_id")

    notice_list, error = load_notice_list(state)
    if error:
        return error

    # 조건으로 추린 목록을 보여준 뒤라면 번호("2번")와 이름은 그 목록 기준이다 [AI 수정] 260929
    shown = shown_notices(state) or notice_list
    notice_context = without_turn_keys(state.get("notice_context"))

    # 번호·개수·묶음·지시어·상세 항목처럼 유한한 말은 규칙으로, 나머지는 LLM 1회 (공지 목록은 보내지 않는다)
    query = parse_notice_rules(text, current_notice_id)
    keyword_rule = bool(query and query.include_keywords)  # 규칙으로 검색어를 뽑았다 (0건이면 browse 가 LLM 으로 다시 읽는다) [AI 추가] 261011
    if query is None and current_notice_id:  # 보던 공지가 있으면 "그 공지 얘기인가" 를 Jev 로 먼저 [AI 추가] 261011
        current_title = next((n.get("title") for n in shown + notice_list if n["noticeId"] == current_notice_id), None)
        query = classify_current_followup(text, current_title)
    query = query or parse_notice_query(text)

    update = {"notice_list": notice_list, "question": text, "current_notice_id": current_notice_id}

    if query.intent == "UNCLEAR":  # "내가 말 안 했어" -> 목록·보던 공지를 바꾸지 않고 다시 묻는다 [AI 추가] 261011
        return {**update, "village_intent": "NOTICE_QUESTION",
                "notice_context": {**notice_context, "query": query.model_dump()}}

    if query.step:  # 게시 순서로 앞뒤 공지 (LLM 없이 게시일 순서로 찾는다) [AI 추가] 261011
        moved, edge = step_notice(notice_list, current_notice_id, query.step)
        if edge in ("no_current", "first"):  # 받아 둔 최근 목록 밖이면 게시 중인 공지 전체에서 다시 찾는다
            try:
                all_notices = fetch_notice_list(state.get("session_id"), state.get("session_token"), fetch_all=True)
                moved, edge = step_notice(all_notices, current_notice_id, query.step)
            except (BackendUserError, requests.RequestException):
                pass
        return {
            **update,
            "village_intent": "NOTICE_QUESTION",
            "notice_context": {**notice_context, "query": query.model_dump(), "target": moved and moved["noticeId"],
                               "target_version": moved and moved.get("versionNo"), "nav_edge": edge},
        }

    if query.intent != "BROWSE":
        target, candidates = resolve_notice_target(query, shown, notice_list, current_notice_id,
                                                   notice_context.get("viewed", []))
        named = query.include_keywords or query.exclude_keywords
        if target or candidates or not (query.intent == "REFERENCE" and named):
            return {
                **update,
                "village_intent": "NOTICE_QUESTION",
                "notice_context": {**notice_context, "query": query.model_dump(), "target": target,
                                   "candidates": candidates},
            }
        # "아까 보청기 거" 인데 보여준 목록에 없다 -> 같은 말로 전체 공지에서 찾아 목록으로 보여준다
        query = query.model_copy(update={"intent": "BROWSE"})

    return {
        **update,
        "village_intent": "NOTICE_BROWSE",
        "notice_context": {**notice_context, "query": query.model_dump(), "keyword_rule": keyword_rule},
    }

def route_village_info(state: AppState):
    return state["village_intent"]


def notice_lines(notices: list[dict], with_source: bool = True, with_summary: bool = True) -> list[str]:
    lines = []
    for i, n in enumerate(notices, 1):
        summary = n.get("summary") if with_summary else None  # 요약이 없는 공지는 제목만 [AI 수정] 260929
        tag = source_tag(n) if with_source else ""
        lines.append(f'{i}. {tag}{n.get("title", "")}' + (f' — {summary}' if summary else ""))
    return lines


# NOTICE_BROWSE : 마을 공지 목록을 보여달라는 요청 — village_info 가 읽은 조건으로 Python 검색만 한다 (LLM 없음)
def browse_notices_node(state: AppState):
    notices, error = load_notice_list(state)
    if error:
        return error

    query_data = (state.get("notice_context") or {}).get("query")
    q = NoticeSearchQuery(**query_data) if query_data else NoticeSearchQuery()
    context = without_turn_keys(state.get("notice_context"))  # 최근에 본 공지(viewed)는 남긴다 [AI 수정] 261011
    shown = notices

    found = None  # 조건 검색 결과 (조건이 없으면 None)
    if has_search_filter(q):
        # 최근 20건만이 아니라 게시 중인 공지 전체에서 찾는다
        try:
            all_notices = fetch_notice_list(state.get("session_id"), state.get("session_token"), fetch_all=True)
        except (BackendUserError, requests.RequestException):
            all_notices = notices  # 전체를 못 불러오면 가지고 있는 목록 안에서라도 찾는다

        found = search_notices(all_notices, q)
        if not found and (state.get("notice_context") or {}).get("keyword_rule"):
            # 규칙으로 뽑은 검색어로 못 찾았을 때만 LLM 으로 한 번 더 읽는다. 조건이 없다고 읽으면 아래에서 전체 목록 [AI 추가] 261011
            q = parse_notice_query(state.get("user_message", ""))
            found = search_notices(all_notices, q) if has_search_filter(q) else None

    if found is not None:
        condition = describe_notice_query(q)

        if not found:
            return {
                "notice_list": notices,
                "action": "OPEN_NOTICE_LIST",
                "notice_context": {**context, "items": []},
                "response": f"{condition} 조건에 맞는 마을 소식이 없어요.\n다른 조건으로 찾아보시겠어요?",
            }

        shown = found[:show_limit(q)]
        if len(found) > len(shown):
            lines = [f"{condition} 조건에 맞는 마을 소식이 {len(found)}개 있어요. 최근 {len(shown)}개를 보여드릴게요."]
        else:
            lines = [f"{condition} 조건에 맞는 마을 소식이에요."]
    elif q.sort or q.requested_limit:
        # "최근 공지 3개" — 전체를 다시 불러오지 않고 받아 둔 최근 목록 안에서 최근 게시 순으로 자른다 [AI 추가] 261007
        shown = latest_first(notices)[:show_limit(q)]
        lines = [f"최근 마을 소식 {len(shown)}개를 보여드릴게요." if q.requested_limit else "최근 마을 소식이에요."]
    else:
        lines = ["현재 등록된 마을 소식이에요."]

    # 묶음(지자체·마을이장·복지)으로 물었으면 줄마다 출처를 붙이지 않는다 — 다른 묶음까지 섞어 읽는 것처럼 들린다 [AI 추가] 260930
    lines += notice_lines(shown, with_source=not (q.source or q.category))
    lines.append("궁금한 소식을 말씀해 주세요.")

    return {
        "notice_list": notices,
        "action": "OPEN_NOTICE_LIST",
        "notice_context": {**context, "items": shown},  # [AI 수정] 260929 화면에 보여준 목록 (번호 선택 기준)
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
NOTICE_FIELD_ANSWER_MAX_LEN = 250  # 이보다 긴 값은 기사 문장 조각인 경우가 많아서 줄인다  # [AI 수정] 261007
NO_APPLICATION_RE = re.compile(r"신청\s*없이|신청\s*불필요|별도\s*신청\s*없")  # 신청 자체가 없는 공지

def notice_field_answer(notice: dict, field: str) -> Optional[str]:  # [AI 수정] 261007
    value = str(notice.get(field) or "").strip()

    # 신청 마감일이 없어도 신청 방법에 "신청 없이" 처럼 적혀 있으면 그대로 답한다
    if field == "applicationDeadline" and not value:
        how_to_apply = str(notice.get("howToApply") or "").strip()
        if NO_APPLICATION_RE.search(how_to_apply):
            event_date = str(notice.get("eventDate") or "").strip()
            return " ".join(["별도 신청 마감일은 없어요.", how_to_apply] + ([f"일정은 {event_date}예요."] if event_date else []))

    if not value or NOTICE_FIELD_PLACEHOLDER_RE.search(value):
        return None

    if re.fullmatch(r"\d{4}-\d{2}-\d{2}(?:T[\d:.]+)?", value) and (day := valid_day(value)):
        y, m, d = map(int, day.split("-"))
        value = f"{y}년 {m}월 {d}일"

    if len(value) > NOTICE_FIELD_ANSWER_MAX_LEN:
        value = value[:NOTICE_FIELD_ANSWER_MAX_LEN].rstrip() + "..."

    title = notice.get("title")
    answer = f"{NOTICE_FIELD_LABELS[field]}: {value}"
    return f"{title}\n{answer}" if title else answer

def notice_summary_answer(notice: dict) -> str:  # "첫 번째 거" 처럼 고르기만 했을 때: 제목 + 쉬운 설명
    parts = [p for p in (notice.get("title"), notice.get("easyDescription")) if p]
    return "\n".join(parts) or "공지 내용을 확인하기 어려워요."

# 게시 순서 이동 [AI 추가] 261011
NAV_EDGE_MESSAGES = {
    "first": "이 소식보다 먼저 올라온 마을 소식은 없어요.",
    "last": "이 소식이 가장 최근에 올라온 마을 소식이에요.",
    "no_current": "어느 마을 소식을 기준으로 할지 먼저 골라 주세요.",
}

def nav_label(step: int) -> str:  # -1 -> "바로 전에 올라온 소식이에요.", 2 -> "2개 뒤에 올라온 소식이에요."
    if abs(step) == 1:
        return "바로 전에 올라온 소식이에요." if step < 0 else "바로 다음에 올라온 소식이에요."
    return f"{abs(step)}개 {'전' if step < 0 else '뒤'}에 올라온 소식이에요."

def ask_notice_selection(candidates: list[dict], q: NoticeSearchQuery) -> str:  # 후보가 여럿이면 임의로 고르지 않고 묻는다
    label = "·".join(q.include_keywords)
    if label:
        head = f"{label} 관련 소식이 여러 개 있어요."
    elif q.previous:  # [AI 추가] 261011
        head = "최근에 보신 소식이 여러 개 있어요."
    else:
        head = "말씀하신 소식이 여러 개 있어요."
    return "\n".join([head, *notice_lines(candidates, with_summary=False), "어느 것을 말씀하시는지 번호로 알려주세요."])


def question_notice_node(state: AppState):
    notice_context = state.get("notice_context") or {}
    query_data = notice_context.get("query")
    q = NoticeSearchQuery(**query_data) if query_data else NoticeSearchQuery(intent="QUESTION")
    context = without_turn_keys(notice_context)

    if q.intent == "UNCLEAR":  # 보여준 목록(items)·최근 본 공지(viewed)·current_notice_id 는 그대로 [AI 추가] 261011
        return {"action": "ASK_NOTICE_SELECTION", "response": NOTICE_UNCLEAR_MESSAGE, "notice_context": context}

    # 가리킨 공지가 여럿이면 번호로 다시 묻는다. 이후 "2번" 은 이 후보 목록 기준이다
    if candidates := notice_context.get("candidates"):
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": ask_notice_selection(candidates, q),
            "notice_context": {**context, "items": candidates},
        }

    notice_id = notice_context.get("target") if query_data else state.get("current_notice_id")
    question = state.get("question") or state.get("user_message", "")

    if not notice_id:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": NAV_EDGE_MESSAGES.get(notice_context.get("nav_edge"), "어떤 마을 소식에 대해 물으시는지 먼저 골라 주세요."),
            "notice_context": context,
        }

    # 검색으로 찾은 오래된 공지는 최근 목록에 없으므로, 보여준 목록에서 버전을 찾아 넘긴다
    version_no = notice_context.get("target_version") or next(
        (n.get("versionNo") for n in shown_notices(state) + state.get("notice_list", []) if n["noticeId"] == notice_id),
        None,
    )

    try:
        notice = fetch_notice_detail(notice_id, state.get("session_id"), state.get("session_token"), version_no)
        if notice is None:
            answer = None
        elif q.intent == "REFERENCE" and not q.field:  # 고르기만 함 -> LLM 없이 요약
            answer = notice_summary_answer(notice)
            if q.step:  # "이전 공지" -> 어느 쪽으로 옮겼는지 먼저 말한다 [AI 추가] 261011
                answer = f"{nav_label(q.step)}\n{answer}"
        else:  # 상세 항목 하나만 물었으면 그 값을 바로, 값이 없거나 뜻 설명이 필요하면 RAG LLM
            answer = (q.field and notice_field_answer(notice, q.field)) or ask_notice_question(
                notice_id, question, state.get("session_id"), state.get("session_token"), version_no, notice,
            )["answer"]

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

    if notice is None:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "해당 마을 소식을 찾지 못했어요.",
            "notice_context": context,
        }

    # 최근에 본 공지를 기억한다 ("저번 공지" 가 어느 것인지 물을 때 후보) [AI 추가] 261011
    seen = {"noticeId": notice_id, "versionNo": notice.get("versionNo") or version_no,
            "title": notice.get("title"), "noticeSource": notice.get("noticeSource")}
    viewed = [seen] + [v for v in context.get("viewed", []) if v["noticeId"] != notice_id]

    return {
        "action": "SHOW_NOTICE_ANSWER",
        "response": answer,
        "current_notice_id": notice_id,
        "current_notice_version_no": notice.get("versionNo") or version_no,
        "notice_context": {**context, "viewed": viewed[:NOTICE_VIEWED_LIMIT]},
    }
