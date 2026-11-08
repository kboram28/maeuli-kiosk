import re
import json
import requests
from typing import Optional

from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    source_tag, shown_notices, without_turn_keys, load_notice_list, notice_lines,  # [AI 수정] 261013
    fetch_notice_list, fetch_notice_detail,  # RAG 파이프라인의 문서 로더 역할
    NOTICE_UNCLEAR_MESSAGE, NOTICE_VIEWED_LIMIT,  # [백엔드 수정] 261013 — notice_service로 옮겨간 뒤 빠져 있었음
    fetch_welfare_programs, WELFARE_LIST_ERROR,  # [백엔드 추가] 261029 — 복지는 공지가 아니라 이 API를 본다
    source_on_screen,  # [AI 추가] 261107
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925
from app.ai.services.list_filter import valid_day
# 발화 -> 검색 조건 (규칙 또는 LLM 1회), 검색 조건 -> 공지 (Python) [AI 수정] 261011
from app.ai.nodes.notice_query import (  # 검색 조건
    NoticeSearchQuery, classify_current_followup, parse_notice_query, parse_notice_rules
)
from app.ai.nodes.notice_search import (  # 공지 검색
    describe_notice_query, has_search_filter, is_group_only, latest_first, resolve_notice_target, search_notices, show_limit,
    deadline_first,  # [AI 추가] 261030 복지 목록도 화면(W-01)처럼 마감 임박순
    step_notice,  # [AI 추가] 261011 [AI 수정] 261029
)

# 흐름 [AI 수정] 261011
#   village_info: 발화를 NoticeSearchQuery 로 읽는다
#     규칙(0회) -> 보던 공지가 있으면 Jev 로 "그 공지 얘기인가"(0.2~0.5초) -> 아니면 GPT 파서 1회 (사용자 발화만 보낸다)
#     - BROWSE  -> browse_notices: 같은 조건으로 Python 검색 (LLM 없음)
#     - REFERENCE/QUESTION -> 보여준 목록에서 Python 으로 공지를 찾는다 -> question_notice
#   question_notice: 고르기만 했으면 요약, 상세 항목 질문이면 그 값, 뜻 설명이 필요할 때만 RAG LLM


def village_info_agent_node(state: AppState):
    text = state.get("user_message", "")
    current_notice_id = state.get("current_notice_id")

    notice_list, error = load_notice_list(state)
    if error:
        return error

    # 조건으로 추린 목록을 보여준 뒤라면 번호("2번")와 이름은 그 목록 기준이다 [AI 수정] 260929
    shown = shown_notices(state) or notice_list
    notice_context = without_turn_keys(state.get("notice_context"))

    # Rule-based: 번호·개수·묶음·지시어·상세 항목처럼 유한한 말, Jev: 보던 공지에 대한 말, llM: 나머지 경우 (공지 목록은 보내지 않는다)
    parsed_by = "rule"  # [AI 추가] 261021 로그용: 검색 조건을 무엇으로 읽었는지
    query = parse_notice_rules(text, current_notice_id)  # 사용자가 말한 것을 규칙으로 읽어 검색 조건을 만들고, 못 읽으면 None을 돌려줌.
    
    keyword_rule = bool(query and query.include_keywords)  # Rule-based: 규칙으로 검색어를 뽑았는지 아닌지 판단 (0건이면 browse 가 LLM 으로 다시 읽는다) [AI 추가] 261011
    
    if query is None and current_notice_id:  # Jev: 규칙으로 뽑은게 아님 + 사용자가 보던 공지가 있음 -> 그 공지가 맞는지를 Jev로 판단 [AI 추가] 261011
        parsed_by = "Jev"  # [AI 추가] 261021 로그용 (Jev로 판단)
        current_title = next((n.get("title") for n in shown + notice_list if n["noticeId"] == current_notice_id), None)  # 보던 공지의 제목을 찾아 Jev에 제공
        query = classify_current_followup(text, current_title)  # 사용자가 보던 공지가 맞음 -> 현 공지 다시 보기, 예전 공지, 질문, 이전/다음 공지 이동. 아니면 None)

    if query is None:  # [AI 추가] 261021 rule-based도 Jev로도 판단이 어려울 경우 LLM으로 판단
        parsed_by = "LLM"  # LLM: rule-based도 Jev로도 판단이 어려울 경우
        query = parse_notice_query(text)
    
    print(f"[마을소식] 발화를 {parsed_by}로 읽음: intent={query.intent}")  # [AI 추가] 261021
    
    query = query or parse_notice_query(text)  # LLM: rule-based도 Jev로도 판단이 어려울 경우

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

    # [AI 추가] 261107 "첫 번째 공지" 처럼 출처를 말하지 않고 번호만 말하면, 지금 보고 있는 화면(C-06·C-07)의 출처로 센다
    # 로그 261107: 터치로 지자체 공지(C-06)를 연 뒤 "첫 번째 공지" -> 앞서 말로 연 이장 공지 목록에서 골랐다
    if query.intent != "BROWSE" and query.ordinal and not (query.source or query.category):
        if screen_source := source_on_screen(state):
            query = query.model_copy(update={"source": screen_source})

    # 복지 번호 고르기 [AI 추가] 261030
    # "복지 첫 번째 거" 처럼 복지를 말했거나, 마지막으로 보여준 목록이 복지 목록일 때(공지 목록은 items 를 채우고 복지 목록은 비운다)의 "1번 자세히"
    welfare_shown = notice_context.get("welfare_items") and not notice_context.get("items")
    if query.intent != "BROWSE" and query.ordinal and (query.category == "WELFARE" or (welfare_shown and not query.source)):
        return {
            **update,
            "village_intent": "WELFARE_DETAIL",
            "notice_context": {**notice_context, "query": query.model_dump()},
        }

    if query.intent != "BROWSE" and query.ordinal and query.source:  # [AI 추가] 261029
        # "지자체 공지에서 첫 번째" — 화면(C-06·C-07)과 같이 최근 20건 중 그 출처를 마감 임박순으로 세운 목록에서 센다
        # 터치로 화면을 열어 AI가 목록을 보여준 적이 없어도 같은 순서가 된다. 읽어 준 3건이 아니라 전체 순서라 2쪽 이후도 고를 수 있다
        shown = search_notices(notice_list, NoticeSearchQuery(source=query.source))
        notice_context = {**notice_context, "items": shown}  # 이어서 "두 번째 거" 도 같은 목록 기준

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


# NOTICE_BROWSE : 마을 공지 목록을 보여달라는 요청 — village_info 가 읽은 조건으로 Python 검색만 한다 (LLM 없음)
def notice_list_action(q) -> str:  # [AI 추가] 261022 공지 종류별로 분류
    # [백엔드 수정] 261029 — WELFARE은 browse_notices_node가 browse_welfare_programs로 먼저
    # 분기해서 여기까지 오지 않는다(공지에는 실제로 복지 분류 글이 없었다).
    if q.source == "VILLAGE_HEAD":  # 마을이장
        return "OPEN_VILLAGE_HEAD_NOTICE_LIST"
    if q.source == "LOCAL_GOV":  # 지역
        return "OPEN_LOCAL_GOV_NOTICE_LIST"

    return "OPEN_NOTICE_LIST"

# [백엔드 추가] 261029 — 복지 질문은 공지가 아니라 복지 정보 API를 본다(화면 W-01과 같은 데이터).
# 공지에는 실제로 "복지" 분류 글이 없어서, 공지 목록에서 찾으면 항상 "없어요"로 잘못 답했었다.
def browse_welfare_programs(state: AppState, context: dict) -> dict:
    try:
        programs = fetch_welfare_programs(state.get("session_id"), state.get("session_token"))
    except BackendUserError as e:
        return {"response": e.message, "action": "NOTICE_API_ERROR"}
    except requests.RequestException:
        return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}

    programs = deadline_first(programs)  # 화면(W-01)과 같은 순서: 신청 마감이 가까운 순, 마감이 없으면 뒤 [AI 추가] 261030
    heading = "현재 안내 중인 복지 사업이에요." if programs else "지금 안내 중인 복지 사업이 없어요."
    closing = "궁금한 복지 사업을 말씀해 주세요." if programs else "다른 소식을 보여드릴까요?"
    lines = [heading]
    lines += [f'{i}. {p["title"]}' + (f' — {p["summary"]}' if p.get("summary") else "")
              for i, p in enumerate(programs, 1)]
    lines.append(closing)

    return {
        "action": "OPEN_WELFARE_NOTICE_LIST",
        # [AI 수정] 261030 "1번 자세히" 처럼 번호로 이어 묻도록 보여준 복지 목록(welfare_items)을 기억한다.
        # 공지 목록(items)은 비워서 지금 보여준 것이 복지 목록임을 나타낸다.
        "notice_list": [],
        "notice_context": {**context, "items": [], "welfare_items": programs},
        "response": "\n".join(lines),
        "speech": [heading, closing],
    }


# WELFARE_DETAIL : 복지 목록에서 번호로 고른 사업을 읽어 준다 ("1번 자세히", "복지 첫 번째 거") [AI 추가] 261030
WELFARE_NOT_IN_LIST = "말씀하신 번호의 복지 사업이 목록에 없어요. 번호를 다시 말씀해 주세요."

def welfare_detail_node(state: AppState):  # 복지 공지 상세 노드
    notice_context = state.get("notice_context") or {}
    q = NoticeSearchQuery(**notice_context["query"])
    context = without_turn_keys(notice_context)
    session_id, session_token = state.get("session_id"), state.get("session_token")

    try:
        programs = context.get("welfare_items")
        if q.category == "WELFARE" or not programs:  # "복지 첫 번째 거" — 목록을 보여준 적이 없어도 화면(W-01)과 같은 순서로 센다
            programs = deadline_first(fetch_welfare_programs(session_id, session_token))
        context = {**context, "items": [], "welfare_items": programs}  # 이어서 "두 번째 거" 도 같은 목록 기준

        i = q.ordinal - 1
        if not 0 <= i < len(programs):
            return {"action": "OPEN_WELFARE_NOTICE_LIST", "response": WELFARE_NOT_IN_LIST, "notice_context": context}

        program = fetch_welfare_programs(session_id, session_token, program_id=programs[i]["programId"])
    except BackendUserError as e:
        return {"response": e.message, "action": "NOTICE_API_ERROR"}
    except requests.RequestException:
        return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}

    if program is None:
        return {"action": "OPEN_WELFARE_NOTICE_LIST", "response": WELFARE_NOT_IN_LIST, "notice_context": context}

    return {
        "action": "SHOW_WELFARE_ANSWER",  # 화면은 복지 상세(W-02). 응답의 focus_record_id 로 어느 사업인지 보낸다
        "response": "\n".join(program["readSentences"]) or program["title"],  # 백엔드가 읽기용으로 만든 문장 (제목·대상·신청 방법)
        "current_welfare_program_id": program["programId"],
        "notice_context": context,
    }


def browse_notices_node(state: AppState):  # 공지 검색 노드
    query_data = (state.get("notice_context") or {}).get("query")
    q = NoticeSearchQuery(**query_data) if query_data else NoticeSearchQuery()
    context = without_turn_keys(state.get("notice_context"))  # 최근에 본 공지(viewed)는 남긴다 [AI 수정] 261011

    if q.category == "WELFARE":
        return browse_welfare_programs(state, context)
    context.pop("welfare_items", None)  # 공지 목록을 보여주면 그 전에 보여준 복지 목록은 번호 기준이 아니다 [AI 추가] 261030

    notices, error = load_notice_list(state)
    if error:
        return error
    shown = notices

    found = None  # 조건 검색 결과 (조건이 없으면 None)
    if is_group_only(q):  # [AI 수정] 261029
        # 지자체·이장·복지처럼 묶음만 말하면 화면(C-06·C-07)처럼 받아 둔 최근 20건 안에서 고른다
        found = search_notices(notices, q)
    elif has_search_filter(q):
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
                "action": notice_list_action(q),
                "notice_context": {**context, "items": []},
                "response": f"{condition} 조건에 맞는 마을 소식이 없어요.\n다른 조건으로 찾아보시겠어요?",
            }

        shown = found[:show_limit(q)]
        if len(found) > len(shown):
            order = "최근" if q.sort == "LATEST" else "마감이 가까운 순서로"  # [AI 수정] 261029 마감 임박순 정렬
            lines = [f"{condition} 조건에 맞는 마을 소식이 {len(found)}개 있어요. {order} {len(shown)}개를 보여드릴게요."]
        else:
            lines = [f"{condition} 조건에 맞는 마을 소식이에요."]
    elif q.sort or q.requested_limit:
        # "최근 공지 3개" — 전체를 다시 불러오지 않고 받아 둔 최근 목록 안에서 최근 게시 순으로 자른다 [AI 추가] 261007
        shown = latest_first(notices)[:show_limit(q)]
        lines = [f"최근 마을 소식 {len(shown)}개를 보여드릴게요." if q.requested_limit else "최근 마을 소식이에요."]
    else:
        lines = ["현재 등록된 마을 소식이에요."]

    heading = lines[0]  # [AI 추가] 261016 소리로 읽을 첫 문장
    closing = "궁금한 소식을 말씀해 주세요."  # [AI 수정] 261016 소리로도 읽어야 해서 따로 둔다
    # 묶음(지자체·마을이장·복지)으로 물었으면 줄마다 출처를 붙이지 않는다 — 다른 묶음까지 섞어 읽는 것처럼 들린다 [AI 추가] 260930
    lines += notice_lines(shown, with_source=not (q.source or q.category))
    lines.append(closing)

    return {
        "notice_list": notices,
        "action": notice_list_action(q),
        "notice_context": {**context, "items": shown},  # [AI 수정] 260929 화면에 보여준 목록 (번호 선택 기준)
        "response": "\n".join(lines),  # 화면·자막·테스트에는 공지 목록까지 전부 보여준다
        "speech": [heading, closing],  # [AI 추가] 261016 소리로는 첫 문장과 마지막 안내만 읽는다 (공지 목록은 화면에 보인다)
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

NOTICE_SELECTION_CLOSING = "어느 것을 말씀하시는지 번호로 알려주세요."  # [AI 추가] 261016

def ask_notice_selection(candidates: list[dict], q: NoticeSearchQuery) -> dict:  # 후보가 여럿이면 임의로 고르지 않고 묻는다 [AI 수정] 261016 화면 문장과 읽기 문장을 함께 돌려준다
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
    if version_no is None and notice_id == state.get("current_notice_id"):  # 화면에서 연 공지가 받아 둔 목록 밖이면 화면이 보낸 버전 [AI 추가] 261029
        version_no = state.get("current_notice_version_no")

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
