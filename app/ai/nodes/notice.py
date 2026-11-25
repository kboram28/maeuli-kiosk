import re
import json
import requests
from datetime import date  # [AI 추가] 261125 spoken_dates 날짜 확인
from typing import Optional

from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    source_tag, shown_notices, without_turn_keys, load_notice_list, notice_lines,  # [AI 수정] 261013
    fetch_notice_list, fetch_notice_detail,  # RAG 파이프라인의 문서 로더 역할
    NOTICE_UNCLEAR_MESSAGE, NOTICE_VIEWED_LIMIT,
    fetch_welfare_programs, WELFARE_LIST_ERROR,  # [백엔드 추가] 261029 — 복지는 공지가 아니라 이 API를 본다
    source_on_screen,  # [AI 추가] 261107
    notice_on_screen,  # [AI 추가] 261125 공지 상세(C-02 등)를 보는 중인지
    visible_on_screen,  # [AI 추가] 261110 지금 쪽에 보이는 공지
    welfare_on_screen,  # [AI 추가] 261110 복지 목록 화면
    welfare_detail_on_screen,  # [AI 추가] 261116 복지 상세 화면(W-02)
    current_news_items,  # [AI 추가] 261116 통합 검색 결과가 지금 번호 기준인지
    NEWS_GROUP_LABELS, news_page_speech,  # [AI 추가] 261116 통합 검색 결과 분류 제목·쪽 읽기
    save_news,  # [백엔드 추가] 261125 — 공지·복지 소식 저장(SAVE)·저장 취소(UNSAVE) 백엔드 연결
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925
from app.ai.services.list_filter import matches_keywords, today_line  # [AI 수정] 261114 복지 키워드 검색 [AI 수정] 261125 valid_day 는 spoken_day 와 함께 빼고, 공지 질문에 오늘 날짜(today_line)
# 발화 -> 검색 조건 (규칙 또는 LLM 1회), 검색 조건 -> 공지 (Python) [AI 수정] 261011
from app.ai.nodes.notice_query import (  # 검색 조건
    NoticeSearchQuery, scope_to_screen, classify_current_followup, parse_notice_query, parse_notice_rules
)
from app.ai.nodes.notice_search import (  # 공지 검색
    describe_notice_query, has_search_filter, is_group_only, latest_first, resolve_notice_target, search_notices, show_limit,
    deadline_first, exact_notice_titles, titles_first,  # [AI 추가] 261030 복지 목록도 화면(W-01)처럼 마감 임박순
    step_notice,  # [AI 추가] 261011 [AI 수정] 261029
)
from app.ai.prompts.prompts_notice import RAG_SYSTEM, WELFARE_RAG_SYSTEM  # [AI 수정] 261116 복지 상세 질문

# 흐름 [AI 수정] 261011
#   village_info: 발화를 NoticeSearchQuery 로 읽는다
#     규칙(0회) -> 보던 공지가 있으면 Jev 로 "그 공지 얘기인가"(0.2~0.5초) -> 아니면 GPT 파서 1회 (사용자 발화만 보낸다)
#     - BROWSE  -> browse_notices: 같은 조건으로 Python 검색 (LLM 없음)
#     - REFERENCE/QUESTION -> 보여준 목록에서 Python 으로 공지를 찾는다 -> question_notice
#   question_notice: 고르기만 했으면 요약, 상세 항목 질문이면 그 값, 뜻 설명이 필요할 때만 RAG LLM


def village_info_agent_node(state: AppState):  # 복지 공지 노드
    text = state.get("user_message", "")  # 사용자 발화 메시지
    current_notice_id = state.get("current_notice_id")  # 현재 공지 ID
    # [AI 추가] 261116 복지 상세(W-02)를 보고 있으면 그 복지 사업이 지금 보는 것이다.
    # 전에 본 공지(current_notice_id)를 보던 공지로 치면 "어디에서 진행해?" 가 그 공지 질문이 되어 다른 공지 화면(C-02)으로 넘어갔다
    welfare_program_id = welfare_detail_on_screen(state)
    if welfare_program_id:
        current_notice_id = None
    
    viewing_id = welfare_program_id or current_notice_id  # 지금 보는 공지 하나의 id (공지 또는 복지 사업)

    # # 1. 공지 목록 불러오기 # #
    # 받아 둔 목록이 있으면 그대로, 없으면 백엔드에서 최근 20건. 못 불러오면 오류 응답(NOTICE_API_ERROR)을 바로 돌려준다
    # (백엔드가 알려 준 오류는 그 문장 그대로, 연결 실패·시간 초과는 공통 문장 NOTICE_LIST_ERROR)
    notice_list, error = load_notice_list(state)
    if error:
        return error

    # # 2. 번호/용어로 공지를 찾을 때 사용자가 말한 번호/이름이 어느 목록에서 온 것인지 판단 # # [AI 수정] 260929
    # 1) 보청기 지원 2) 기초연금 안내 목록에서 "2번 공지 보여줘" -> 이 2번이 어느 목록의 이번인가 파악
    shown = shown_notices(state) or notice_list  # 지난 턴에 목록을 보여줬으면(notice_context["items"]이 있으면) shown_notices. 아니면 notice_list.
    notice_context = without_turn_keys(state.get("notice_context"))  # 지난 턴에 전달받은 행동에 대한 키 값 지우기: 지난 턴의 결정값 남아 있으면 다음 노드가 이번 턴 결정으로 잘못 읽어 엉뚱한 공지나 안내를 내보낼 수 있다

    # # 3. 발화 해석: 발화를 검색 조건(NoticeSearchQuery)으로 읽기: 규칙으로 읽고 -> 안 되면 Jev -> 안 되면 LLM # #
    # # 3-1. Rule-based: 번호·개수·묶음·지시어·상세 항목처럼 유한한 말
    parsed_by = "rule"  # [AI 추가] 261021 로그용: 검색 조건을 무엇으로 읽었는지

    query = parse_notice_rules(text, viewing_id)  # 사용자가 말한 것을 규칙으로 읽어 검색 조건을 만들고, 못 읽으면 None을 돌려줌. [AI 수정] 261116 복지 상세도 보던 것으로
    # [AI 수정] 261115 검색어는 규칙으로 뽑지 않으므로 keyword_rule(규칙 검색어 0건이면 LLM 으로 다시 읽기)을 없앴다

    # # 3-2. Jev: 현재 읽고 있던 공지에 대한 말
    if query is None and viewing_id:  # Jev: 규칙으로 뽑은게 아님 + 사용자가 보던 공지가 있음 -> 그 공지가 맞는지를 Jev로 판단 [AI 추가] 261011 [AI 수정] 261116 복지 상세 포함
        parsed_by = "Jev"  # [AI 추가] 261021 로그용 (Jev로 판단)
        if welfare_program_id:  # 보던 복지 사업의 제목 (앞서 보여준 복지 목록·통합 검색 결과에서) [AI 추가] 261116
            current_title = welfare_title_in_context(notice_context, welfare_program_id)
        else:  # 보던 지자체 및 마을이장 공지의 제목
            current_title = next((n.get("title") for n in shown + notice_list if n["noticeId"] == current_notice_id), None)  # 보던 공지의 제목을 찾아 Jev에 제공
        
        query = classify_current_followup(text, current_title)  # 사용자가 보던 공지가 맞음 -> 현 공지 다시 보기, 예전 공지, 질문, 이전/다음 공지 이동. 아니면 None)

    # # 3-3. LLM: 나머지 경우 (공지 목록은 보내지 않는다)
    if query is None:  # [AI 추가] 261021 rule-based도 Jev로도 판단이 어려울 경우 LLM으로 판단
        parsed_by = "LLM"  # LLM: rule-based도 Jev로도 판단이 어려울 경우
        query = parse_notice_query(text)
    
    print(f"[마을소식] 발화를 {parsed_by}로 읽음: intent={query.intent}")  # [AI 추가] 261021

    update = {"notice_list": notice_list, "question": text, "current_notice_id": current_notice_id,  # 아래 모든 분기가 공통으로 돌려주는 값
              "all_notices": None}  # [AI 추가] 261125 지난 턴에 받은 공지 전체는 쓰지 않는다 (7단계가 이번 턴에 받으면 채운다)

    # # 4. 잘못 들어온 말: 아무것도 바꾸지 않고 다시 묻기 # # [AI 추가] 261011
    if query.intent == "UNCLEAR":  # "내가 말 안 했어" -> 목록·보던 공지를 바꾸지 않고 다시 묻는다
        # 질문이 아니지만 NOTICE_QUESTION 으로 보낸다: question_notice 맨 앞(# # 1. 잘못 들어온 말)에서 NOTICE_UNCLEAR_MESSAGE 로 다시 묻고 끝난다
        # UNCLEAR 가 없을 땐 LLM 이 BROWSE 로 끼워 맞춰 전체 목록을 읽고 보여준 목록(items)까지 바꿨다 (scenario_results 261011_165452, notice_exception_078)
        return {
            **update, "village_intent": "NOTICE_QUESTION",
            "notice_context": {**notice_context, "query": query.model_dump()}
        }

    # # 4-0. 보고 있는 공지·복지 저장·저장 취소 ("이 소식 저장할래", "저장 취소해줘") # # [AI 추가] 261125
    # 질문이 아니지만 NOTICE_QUESTION 으로 보낸다: question_notice 맨 앞(# # 1-1.)에서 저장 안내로 끝난다 (UNCLEAR 와 같은 방식)
    # 무엇을 저장할지: 복지 상세(W-02)면 그 복지 사업, 공지 상세(C-02)면 그 공지. 상세를 보고 있지 않으면 None -> 먼저 열어 달라고 안내
    if query.intent in ("SAVE", "UNSAVE"):  # [AI 수정] 261125 저장 취소도
        save_target = (
            {"type": "WELFARE", "id": welfare_program_id} if welfare_program_id
            else {"type": "NOTICE", "id": notice_on_screen(state).get("current_notice_id")} if notice_on_screen(state)
            else None
        )
        return {
            **update, "village_intent": "NOTICE_QUESTION",
            "notice_context": {**notice_context, "query": query.model_dump(), "save_target": save_target},
        }

    # # 4-1. 복지 상세(W-02)에서 보는 사업에 대한 말 ("어디에서 진행해?", "서류 뭐 필요해?", "다시 읽어줘") # # [AI 추가] 261116
    # 번호·이름·이전/다음·다른 분류를 말했으면 다른 것을 찾는 말이다 -> 아래 공지·복지 흐름 그대로
    # 마을이장·지자체 공지(C-02)에서 같은 일을 하는 곳: # # 7. 의 resolve_notice_target 마지막 분기 (다른 것을 가리키는 말이 없으면 보던 공지 current_notice_id)
    # 복지는 7. 이 공지 목록·noticeId 기준이라 복지 사업 ID 를 넣을 수 없어서 여기 따로 둔다
    if welfare_program_id and about_viewed_item(query):
        return {
            **update,
            "village_intent": "WELFARE_QUESTION",
            "notice_context": {**notice_context, "query": query.model_dump(), "welfare_target": welfare_program_id},
        }

    # # 5. 이전·다음 공지로 이동 ("다음 공지", "그 전 거") # # [AI 추가] 261011
    if query.step:  # 게시 순서로 앞뒤 공지 (LLM 없이 게시일 순서로 찾는다)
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
            "notice_context": {
                **notice_context, "query": query.model_dump(), "target": moved and moved["noticeId"],
                "target_version": moved and moved.get("versionNo"), "nav_edge": edge
            },
        }

    # # 6. 번호로 고르기: 어느 목록에서 셀지 정하기 (통합 검색 결과 -> 검색 결과 -> 화면 출처 -> 복지 -> 지자체·이장) # # [AI 추가] 261107
    # 6-0. [AI 추가] 261116 FE-F09 통합 검색 결과(지자체·마을이장·복지)에서 번호로 고르기
    # "N번"·"N번째 거" 모두 화면에 적힌 전체 번호로 센다 (쪽 기준이 아니다): 2쪽에서 "4번" = 4번 항목, "두 번째 거" = 2번 항목
    # 통합 목록을 기억하지 못해도(대화가 끊긴 뒤 등) 통합 결과 화면이 지금 쪽 항목(visible_items)을 보냈으면 그 안의 번호는 연다
    # [AI 수정] 261116 기억한 목록으로 확정한 (type, id) 를 화면에 적힌 번호(visible_items.no)와 대조한다. 어긋나면 화면을 따른다 (사용자는 화면 번호를 보고 말한다)
    if query.intent != "BROWSE" and query.ordinal and not (query.source or query.category):
        news_items = current_news_items(state, notice_context)
        on_page = (state.get("screen_context") or {}).get("visible_items") or []
        on_screen = next((v for v in on_page if v.get("no") == query.ordinal), None)  # 지금 쪽에 그 번호가 보이면 그 항목 (다른 쪽 번호면 None)
        if news_items is None:
            notice_context.pop("news_items", None)  # 다른 목록으로 옮겼다 -> 통합 목록은 번호 기준이 아니다
            item = on_screen
        else:
            item = news_items[query.ordinal - 1] if 0 < query.ordinal <= len(news_items) else None  # 전체 번호로 확정
            if on_screen and (item is None or (item["type"], item["id"]) != (on_screen["type"], on_screen["id"])):
                print(f"[통합 검색] {query.ordinal}번이 기억한 목록과 화면이 달라 화면을 따름: {item and item['id']} -> {on_screen['id']}")
                # 기억한 목록에 그 항목이 있으면 그것(공지 버전 포함), 없으면 화면이 보낸 (type, id) 그대로
                item = next((it for it in news_items if it["id"] == on_screen["id"]), on_screen)

        if news_items is not None or item:
            if item and item["type"] == "WELFARE":  # 복지 사업 -> 복지 상세(W-02). 번호로 다시 세지 않고 이 ID 로 연다
                return {**update, "village_intent": "WELFARE_DETAIL",
                        "notice_context": {**notice_context, "query": query.model_dump(), "welfare_target": item["id"]}}
            # 공지 -> question_notice 가 상세(C-02)를 연다. 목록 밖 번호(item 없음)면 question_notice 가 ITEM_NOT_IN_LIST 로 다시 묻는다
            return {
                **update, "village_intent": "NOTICE_QUESTION",
                    "notice_context": {
                        **notice_context,
                        "query": query.model_dump(),
                        "target": item and item["id"], 
                        "target_version": item and (item.get("data") or {}).get("versionNo")
                    }
                }

    # 6-1. [AI 추가] 261110 키워드 검색 결과에 대해서 "N 번째 거"라고 말하는 것임을 명시하기 위한 목적 -> 키워드 검색 결과 밖으로 세어나가지 못하도록
    # "searched": True -> 지금 기억하는 목록(items)이 키워드 검색 결과라는 표시 (browse_notices_node 4-3 이 남긴다)
    is_searched = False
    searched_notices = notice_context.get("items") if notice_context.get("searched") else None  # 키워드로 검색된 공지
    if query.intent != "BROWSE" and query.ordinal and searched_notices and not (query.source or query.category):
        searched_by_id = {n["noticeId"]: n for n in searched_notices}
        visible_ids = visible_on_screen(state)
        if not visible_ids:
            shown, is_searched = searched_notices, True
        elif all(i in searched_by_id for i in visible_ids):
            shown, is_searched = [searched_by_id[i] for i in visible_ids], True
        else:
            notice_context = {**notice_context, "searched": False}

    # 6-2. "첫 번째 공지" 처럼 출처를 말하지 않고 번호만 말하면, 지금 보고 있는 화면(C-06·C-07)의 출처로 센다
    # 터치로 지자체 공지(C-06)를 연 뒤 "첫 번째 공지" -> 앞서 말로 연 이장 공지 목록에서 골랐다
    # [AI 수정] 261110 6-0 에서 검색 목록으로 세기로 했으면 화면 출처로 바꾸지 않는다
    if not is_searched and query.intent != "BROWSE" and query.ordinal and not (query.source or query.category):
        # 지자체, 마을이장 공지 (C-06·C-07). 터치로 열어 지자체나 마을이장 공지 목록을 말로 보여준 적이 없어도 공지 목록에서 세지 않게
        if screen_source := source_on_screen(state):
            query = query.model_copy(update={"source": screen_source})
        # [AI 추가] 261110 복지 공지 (W-01). 터치로 열어 복지 공지 목록을 말로 보여준 적이 없어도 공지 목록에서 세지 않게
        elif welfare_on_screen(state):
            query = query.model_copy(update={"category": "WELFARE"})

    # 6-3. 복지 번호 고르기 [AI 추가] 261030
    # "복지 첫 번째 거" 처럼 복지를 말했거나, 마지막으로 보여준 목록이 복지 목록일 때(공지 목록은 items 를 채우고 복지 목록은 비운다)의 "1번 자세히"
    welfare_shown = notice_context.get("welfare_items") and not notice_context.get("items")
    if query.intent != "BROWSE" and query.ordinal and (query.category == "WELFARE" or (welfare_shown and not query.source)):
        return {
            **update,
            "village_intent": "WELFARE_DETAIL",
            "notice_context": {**notice_context, "query": query.model_dump()},
        }

    # 6-4. 출처 번호: "N번째"라는 말을 현재 공지 화면에서 무슨 기준으로 셀지 정하기 [AI 추가] 261029
    #   - 출처 전체 기준: 다른 출처를 말했거나("이장 공지 보면서 지자체 첫 번째") 화면이 visible_ids 를 안 보냈을 때.
    #     화면(C-06·C-07)과 같은 순서(최근 20건 중 그 출처, 마감 임박순)라 터치로 연 화면이어도 순서가 같다
    #   - 현재 페이지 기준 ([AI 수정] 261110): 지금 화면의 출처를 말했고 화면이 지금 페이지의 공지(visible_ids)를 보냈을 때. "2쪽에서 첫 번째" = 2쪽 맨 위
    if query.intent != "BROWSE" and query.ordinal and query.source:
        by_id = {n["noticeId"]: n for n in notice_list}
        visible = [by_id[i] for i in visible_on_screen(state) if i in by_id]  # 받아 둔 최근 목록에 없는 ID 는 건너뛴다
        if visible and query.source == source_on_screen(state):
            shown = visible  # 지금 쪽 기준 (화면 위→아래)
        else:
            shown = search_notices(notice_list, NoticeSearchQuery(source=query.source))  # 출처 전체 기준
        notice_context = {  # 이어서 "두 번째 거" 도 같은 목록 기준
            **notice_context,
            "items": shown,
            "searched": False  # 키워드로 검색해서 받은 목록이 아님
        }
        notice_context.pop("news_items", None)  # [AI 추가] 261116 출처 목록으로 셌으니 통합 목록은 번호 기준이 아니다

    # # 7. (키워드 검색하는 곳) 공지 하나 가리키기·묻기 (REFERENCE·QUESTION): 번호·이름·지시어로 대상 공지 찾기 # #
    # [AI 추가] 261116 마을이장·지자체 공지 상세(C-02)에서 "어디서 해?" 같은 질문도 여기서 처리한다:
    # 번호·이름·"저번 공지" 가 없으면 resolve_notice_target 이 보던 공지(current_notice_id)를 돌려준다 (notice_search.py 의 마지막 분기)
    # 복지 상세(W-02)에서 같은 일을 하는 곳은 # # 4-1. (복지 사업 ID 라서 여기를 거치지 않는다)
    if query.intent != "BROWSE":
        def load_all_notices() -> list[dict]:  # [AI 추가] 261125 FE ① 게시 중인 공지 전체를 백엔드에서 받아오는 함수 (최근 20건에서 못 찾았을 때만 resolve_notice_target 이 부른다)
            try:
                update["all_notices"] = fetch_notice_list(state.get("session_id"), state.get("session_token"), fetch_all=True)  # [AI 추가] 261125 새로 받아 둔다 -> 검색(BROWSE)으로 넘어가면 다시 받지 않는다
            except (BackendUserError, requests.RequestException):
                return []  # 전체를 못 받으면 최근 목록에서 찾은 결과로만 판단한다
            return update["all_notices"]

        target, candidates = resolve_notice_target(
            query, shown, notice_list, current_notice_id, notice_context.get("viewed", []), load_all=load_all_notices,
        )
        named = (query.include_keywords or query.exclude_keywords) and not query.ordinal  # 이름("보청기 거")으로 가리켰는지
        # 찾았거나 후보가 있으면 -> question_notice 노드
        # 못 찾았어도 번호·지시어면 -> question_notice 노드 (target 없음 -> "먼저 골라 주세요")
        # [AI 수정] 261125 FE ① 이름으로 가리켰는데 못 찾으면 REFERENCE 뿐 아니라 QUESTION 도 -> 아래에서 BROWSE 로 바꿔 전체 공지 검색 (목록 C-08 또는 0건)
        #   전에는 QUESTION 이 여기서 question_notice 로 가서, 보던 공지가 없으면 「먼저 골라 주세요」(C-01)로 빠졌다
        #   (보던 공지가 있는 C-02 의 질문은 resolve_notice_target 이 보던 공지를 돌려주므로 target 이 있다)
        if target or candidates or not named:
            return {
                **update,
                "village_intent": "NOTICE_QUESTION",
                "notice_context": {**notice_context, "query": query.model_dump(), "target": target, "candidates": candidates},
            }
        
        # "아까 보청기 거" 인데 보여준 목록에 없다 -> 같은 말로 전체 공지에서 찾아 목록으로 보여준다
        query = query.model_copy(update={"intent": "BROWSE"})

    # # 8. 목록 보여주기 (BROWSE): 실제 키워드 검색은 browse_notices 노드가 한다 # #
    query = scope_to_screen(query, state)  # [AI 추가] 261114 지자체·이장·복지 목록 화면에서 검색하면 그 화면 안에서만 찾는다
    return {
        **update,
        "village_intent": "NOTICE_BROWSE",
        "notice_context": {**notice_context, "query": query.model_dump()},
    }

def route_village_info(state: AppState):  # 라우팅 함수: 마을 공지 목록, 공지 질문, 복지 공지
    return state["village_intent"]


# # NOTICE_BROWSE 마을 공지 목록을 보여달라는 요청 # #
# — village_info 가 읽은 조건으로 Python 검색만 한다 (LLM 없음)
def notice_list_action(q) -> str:  # [AI 추가] 261022 공지 종류별로 분류: 마을이장, 지역
    # [백엔드 수정] 261029 — WELFARE은 browse_notices_node가 browse_welfare_programs로 먼저
    # 분기해서 여기까지 오지 않는다(공지에는 실제로 복지 분류 글이 없었다).
    if q.source == "VILLAGE_HEAD":  # 마을이장
        return "OPEN_VILLAGE_HEAD_NOTICE_LIST"
    if q.source == "LOCAL_GOV":  # 지역
        return "OPEN_LOCAL_GOV_NOTICE_LIST"

    return "OPEN_NOTICE_LIST"

# 복지 공지
# [백엔드 추가] 261029 — 복지 질문은 공지가 아니라 복지 정보 API를 본다(화면 W-01과 같은 데이터).
# 공지에는 실제로 "복지" 분류 글이 없어서, 공지 목록에서 찾으면 항상 "없어요"로 잘못 답했었다.
def welfare_text(program: dict) -> str:  # 복지 키워드 검색 대상: 제목 + 대상 요약 [AI 추가] 261114
    return f'{program.get("title") or ""} {program.get("summary") or ""}'

def search_welfare(programs: list[dict], q: NoticeSearchQuery) -> list[dict]:  # 검색어에 맞는 복지 사업 (순서는 받은 그대로) [AI 추가] 261114
    return [p for p in programs if matches_keywords(welfare_text(p), q.include_keywords, q.exclude_keywords)]

def browse_welfare_programs(state: AppState, context: dict, q: Optional[NoticeSearchQuery] = None) -> dict:
    q = q or NoticeSearchQuery()
    has_keywords = bool(q.include_keywords or q.exclude_keywords)  # [AI 추가] 261114 복지 목록 안에서 검색어로 찾기
    try:
        # 검색할 때는 첫 20건만이 아니라 복지 사업 전체에서 찾는다
        programs = fetch_welfare_programs(state.get("session_id"), state.get("session_token"), fetch_all=has_keywords)
    except BackendUserError as e:
        return {"response": e.message, "action": "NOTICE_API_ERROR"}
    except requests.RequestException:
        return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}

    programs = deadline_first(programs)  # 화면(W-01)과 같은 순서: 신청 마감이 가까운 순, 마감이 없으면 뒤 [AI 추가] 261030
    searched_ids = None  # [AI 추가] 261114 복지 키워드 검색 결과 ID (공지 검색 searched_ids 와 같은 규칙: 읽어 준 순서 그대로)
    searched_keywords = None  # [AI 추가] 261115

    if has_keywords:  # [AI 추가] 261114
        found = search_welfare(programs, q)  # 검색어는 이미 LLM 이 뽑았다 -> 0건이어도 다시 읽지 않는다 [AI 수정] 261115

        condition = describe_notice_query(q.model_copy(update={"category": None}))  # "임산물" (분류 이름 '복지'는 빼고 검색어만)
        if not found:
            return {
                "action": "OPEN_WELFARE_NOTICE_LIST",
                "notice_list": [],
                "notice_context": {**context, "items": [], "welfare_items": [], "welfare_searched": False},
                "response": f"{condition} 조건에 맞는 복지 사업이 없어요.\n다른 조건으로 찾아보시겠어요?",
                "searched_ids": [],  # [AI 추가] 261115 공지 검색 0건과 같은 규칙: null 이 아니라 []
                "searched_keywords": q.include_keywords,
            }

        shown = found[:show_limit(q)]
        searched_ids = [p["programId"] for p in shown]
        searched_keywords = q.include_keywords  # [AI 추가] 261115
        if len(found) > len(shown):
            heading = f"{condition} 조건에 맞는 복지 사업이 {len(found)}개 있어요. 마감이 가까운 순서로 {len(shown)}개를 보여드릴게요."
        else:
            heading = f"{condition} 조건에 맞는 복지 사업이에요."
        programs = shown
    else:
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
        # [AI 수정] 261114 welfare_searched: True -> welfare_items 가 키워드 검색 결과다 (welfare_detail 이 전체 목록 대신 이 목록으로 센다)
        "notice_context": {**context, "items": [], "welfare_items": programs, "welfare_searched": bool(searched_ids)},
        "response": "\n".join(lines),
        "speech": [heading, closing],
        "searched_ids": searched_ids,  # [AI 추가] 261114 복지 키워드 검색 결과 (복지 programId). 그 밖에는 None
        "searched_keywords": searched_keywords,  # [AI 추가] 261115
    }

# WELFARE_DETAIL : 복지 목록에서 번호로 고른 사업을 읽어 준다 ("1번 자세히", "복지 첫 번째 거") # [AI 추가] 261030
WELFARE_NOT_IN_LIST = "말씀하신 번호의 복지 사업이 목록에 없어요. 번호를 다시 말씀해 주세요."
# [AI 수정] 261116 FE 요청 — 목록에 없는 번호는 화면을 옮기지 않는다 (action WELFARE_NOT_IN_LIST 는 ACTION_SCREEN_MAP 에 넣지 않음 -> screen null)
# 전에는 OPEN_WELFARE_NOTICE_LIST 로 답해서 W-03(검색 결과)을 보다가도 W-01(전체 목록)로 빠졌다 -> 다음 번호가 화면과 어긋났다
def welfare_detail_node(state: AppState):  # 복지 공지 상세 노드
    notice_context = state.get("notice_context") or {}
    q = NoticeSearchQuery(**notice_context["query"])
    context = without_turn_keys(notice_context)
    session_id, session_token = state.get("session_id"), state.get("session_token")

    # [AI 추가] 261116 통합 검색 결과에서 고른 복지 사업: 번호로 다시 세지 않고 ID 로 바로 연다 (통합 목록 news_items 는 그대로 두어 "5번" 도 같은 목록 기준)
    if program_id := notice_context.get("welfare_target"):
        try:
            program = fetch_welfare_programs(session_id, session_token, program_id=program_id)
        except BackendUserError as e:
            return {"response": e.message, "action": "NOTICE_API_ERROR"}
        except requests.RequestException:
            return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}
        if program is None:  # 목록에는 있었지만 그사이 안내가 끝난 사업
            return {"action": "ITEM_NOT_IN_LIST", "response": NOTICE_NOT_IN_LIST, "notice_context": context}
        return welfare_answer(program, context)
    context.pop("news_items", None)  # [AI 추가] 261116 복지 목록으로 셌으니 통합 목록은 번호 기준이 아니다

    try:
        programs = context.get("welfare_items")

        # [AI 추가] 261114 방금 복지 키워드 검색을 했으면 그 결과 안에서 센다 (공지 검색 6-1 과 같은 규칙)
        #   화면이 보낸 visible_ids 중 검색 결과 밖 ID 가 있으면 사용자가 다른 목록으로 옮긴 것 -> 검색 결과를 버린다
        searched = bool(context.get("welfare_searched") and programs)
        if searched and (visible := visible_on_screen(state)):
            searched_ids = {p["programId"] for p in programs}
            searched = all(i in searched_ids for i in visible)

        if not searched and (q.category == "WELFARE" or not programs):  # "복지 첫 번째 거" — 목록을 보여준 적이 없어도 화면(W-01)과 같은 순서로 센다
            programs = deadline_first(fetch_welfare_programs(session_id, session_token))

        # [AI 추가] 261110 복지 목록 화면(W-01)이 지금 쪽 사업(visible_ids)을 보냈으면 그 쪽 기준으로 센다 ("2쪽을 보며 첫 번째" = 2쪽 맨 위)
        # 안 보냈거나 받아 둔 목록에 없는 ID 뿐이면 지금처럼 복지 전체 순서(마감 임박순)로 센다
        if welfare_on_screen(state):
            by_id = {p["programId"]: p for p in programs}
            programs = [by_id[i] for i in visible_on_screen(state) if i in by_id] or programs
        context = {**context, "items": [], "welfare_items": programs, "welfare_searched": searched}  # 이어서 "두 번째 거" 도 같은 목록 기준

        i = q.ordinal - 1
        if not 0 <= i < len(programs):  # (공지 전체에 대해서 몇 번째인지 판단) programs
            return {"action": "WELFARE_NOT_IN_LIST", "response": WELFARE_NOT_IN_LIST, "notice_context": context}  # [AI 수정] 261116

        program = fetch_welfare_programs(session_id, session_token, program_id=programs[i]["programId"])
    except BackendUserError as e:
        return {"response": e.message, "action": "NOTICE_API_ERROR"}
    except requests.RequestException:
        return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}

    if program is None:
        return {"action": "WELFARE_NOT_IN_LIST", "response": WELFARE_NOT_IN_LIST, "notice_context": context}  # [AI 수정] 261116

    return welfare_answer(program, context)

def welfare_answer(program: dict, context: dict, answer: Optional[str] = None) -> dict:  # 복지 사업 하나를 읽어 주는 답 (번호로 고른 것·통합 검색에서 고른 것 공통) [AI 수정] 261116 함수로 분리
    # [AI 수정] 261123 answer: 복지 상세 질문의 답(RAG). 없으면 백엔드가 읽기용으로 만든 문장 (제목·대상·신청 방법)
    response = answer if answer is not None else ("\n".join(program["readSentences"]) or program["title"])
    return {
        "action": "SHOW_WELFARE_ANSWER",  # 화면은 복지 상세(W-02). 응답의 focus_record_id 로 어느 사업인지 보낸다
        "response": response,
        "current_welfare_program_id": program["programId"],
        "notice_context": context,
        # [AI 추가] 261123 이 답은 복지 상세(W-02)에 뜬다. 그 화면에서 「뭐라고?」 하면 LLM 없이 다시 읽는다 (supervisor.repeat_spoken_node)
        #   복지 사업은 버전이 없어 사업 ID 만 대조한다
        "last_spoken": {"screen": "W-02", "target_id": program["programId"], "version_no": None, "response": response, "speech": None},
    }


# # WELFARE_QUESTION : 복지 상세(W-02)에서 보고 있는 복지 사업에 대한 질문 # # [AI 추가] 261116
# 공지 질문(question_notice)과 같은 방식: 상세를 다시 불러와서
#   다시 읽어 달라는 말(REFERENCE) -> read_sentences / 질문 -> RAG LLM (상세 항목 질문도)
# 복지는 공지 API 가 아니라 복지 API(GET /welfare-programs/{id})를 본다
WELFARE_NOT_FOUND = "해당 복지 사업을 찾지 못했어요."

def about_viewed_item(q: NoticeSearchQuery) -> bool:  # 지금 보는 것 하나에 대한 말인가 (다른 것을 번호·이름·순서·분류로 찾는 말이 아님)
    return (
        q.intent in ("QUESTION", "REFERENCE")
        and not (q.ordinal or q.step or q.previous or q.source or q.include_keywords or q.exclude_keywords)
        and q.category in (None, "WELFARE")
    )

def welfare_title_in_context(notice_context: dict, program_id: str) -> Optional[str]:  # 앞서 보여준 복지 목록·통합 검색 결과에서 그 사업 제목. 없으면 None
    for p in notice_context.get("welfare_items") or []:
        if p.get("programId") == program_id:
            return p.get("title")
    for item in notice_context.get("news_items") or []:
        if item.get("type") == "WELFARE" and item.get("id") == program_id:
            return (item.get("data") or {}).get("title")
    return None

# [AI 추가] 261125 날짜 말하는 틀: 근거(공지·복지 상세)의 「2026-10-02」를 LLM 에 넘기기 전에 「2026년 10월 2일」로 바꿔 둔다
#   LLM 은 답을 자유롭게 말하되 날짜는 근거에 적힌 이 형태를 그대로 옮긴다 (RAG_SYSTEM·WELFARE_RAG_SYSTEM)
#   답을 받은 뒤에 고치지 않는 이유: 답에 연도가 없으면 연도를 짐작해 붙여야 한다 (지어내기)
#   「2026-10-02 오전 9시 ~ 오후 3시」처럼 문장 안에 섞인 날짜도 바꾼다. 「2026-09-22T09:00:00」은 날짜만 남긴다
ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})(?:T[\d:.+\-Z]*)?")

def _spoken_date(m: re.Match) -> str:
    y, mo, d = map(int, m.groups())
    try:
        date(y, mo, d)
    except ValueError:  # 날짜가 아닌 숫자 (예: 전화번호 조각) 는 그대로
        return m.group(0)
    return f"{y}년 {mo}월 {d}일"

def spoken_dates(value):  # 근거 dict·list·문자열 안의 ISO 날짜를 모두 말하는 틀로
    if isinstance(value, str):
        return ISO_DATE_RE.sub(_spoken_date, value)
    if isinstance(value, dict):
        return {k: spoken_dates(v) for k, v in value.items()}
    if isinstance(value, list):
        return [spoken_dates(v) for v in value]
    return value

def ask_welfare_question(program: dict, question: str) -> str:  # 복지 사업 상세를 근거로 답 (RAG LLM)
    print("[복지 질문] 복지 사업 내용을 보고 질문에 대한 답 (LLM)")
    evidence = spoken_dates({k: v for k, v in program.items() if k != "readSentences"})  # 읽기용 문장은 원문 항목과 겹친다 [AI 수정] 261125 날짜 틀
    answer = model.invoke([
        {"role": "system", "content": WELFARE_RAG_SYSTEM},
        {
            "role": "user",
            "content": (
                f"현재 선택된 복지 사업:\n{json.dumps(evidence, ensure_ascii=False, indent=2)}\n\n"
                f"사용자 질문:\n{question}"
            ),
        },
    ])
    return answer.content

def welfare_question_node(state: AppState):  # 복지 상세 질문 노드
    notice_context = state.get("notice_context") or {}
    q = NoticeSearchQuery(**(notice_context.get("query") or {"intent": "QUESTION"}))
    context = without_turn_keys(notice_context)
    program_id = notice_context.get("welfare_target")
    question = state.get("question") or state.get("user_message", "")

    # 1. 상세 다시 불러오기 (공지처럼 화면에 띄운 그 사업을 다시 본다)
    try:
        program = fetch_welfare_programs(state.get("session_id"), state.get("session_token"), program_id=program_id)
    except BackendUserError as e:
        return {"response": e.message, "action": "NOTICE_API_ERROR"}
    except requests.RequestException:
        return {"response": WELFARE_LIST_ERROR, "action": "NOTICE_API_ERROR"}

    if program is None:  # 지워졌거나 게시가 끝남 -> 화면은 옮기지 않는다 (WELFARE_NOT_IN_LIST 는 ACTION_SCREEN_MAP 에 없음 -> screen null)
        return {"action": "WELFARE_NOT_IN_LIST", "response": WELFARE_NOT_FOUND, "notice_context": context}

    # 2. 다시 읽어 달라는 말 -> 처음 열었을 때처럼 read_sentences
    if q.intent == "REFERENCE" and not q.field:
        return welfare_answer(program, context)

    # 3. 질문 -> RAG LLM 이 복지 사업 상세를 근거로 대화하듯 답한다 ("네. 경영체에 등록된 임산물 생산자가 신청할 수 있어요.")
    # [AI 수정] 261116 항목 값을 그대로 읽으면("대상: ...") 공지 답과 말투가 달라서 항목 질문도 LLM 이 답한다
    answer = ask_welfare_question(program, question)

    # 화면은 그대로 복지 상세(W-02), 같은 사업 (SHOW_WELFARE_ANSWER + focus_record_id)
    return welfare_answer(program, context, answer)  # [AI 수정] 261123 답을 넘겨 다시 읽을 답(last_spoken)도 이 답으로

# # 통합 검색 (FE-F09 (가)안): 지자체·마을이장·복지를 함께 찾아 한 목록으로 # # [AI 추가] 261116
# 분류를 정하지 않은 화면(공지 메인 C-01·첫 화면 A-05 등)에서 검색어로 찾으면 여기로 온다.
# 분류 화면(C-06·C-07·W-01·W-03)에서는 scope_to_screen 이 출처·분류를 붙이므로 오지 않는다 -> 지금처럼 searched_ids 한 분류 검색.
NEWS_GROUPS = ("LOCAL_GOV", "VILLAGE_HEAD", "WELFARE")  # 화면·번호 순서: 지자체 -> 마을이장 -> 복지 (분류 제목 NEWS_GROUP_LABELS 는 notice_service)

def fetch_all_notices(state: AppState) -> list[dict]:  # 게시 중인 공지 전체 [AI 추가] 261125
    # 이번 턴에 이미 받았으면(village_info 7단계) 그 목록에서 찾는다. 없으면 백엔드에서 받는다 (실패하면 예외 -> 호출한 쪽이 처리)
    if (cached := state.get("all_notices")) is not None:
        return cached
    return fetch_notice_list(state.get("session_id"), state.get("session_token"), fetch_all=True)

def is_news_search(q: NoticeSearchQuery) -> bool:  # 검색어가 있고 출처·분류를 정하지 않은 검색이면 -> 통합 검색(browse_news_search)으로 보냄
    return bool(q.include_keywords or q.exclude_keywords) and not (q.source or q.category)  # True -> 통합 검색으로 보냄

def open_browse_notice(state: AppState, context: dict, q: NoticeSearchQuery, notice: dict) -> dict:  # [AI 추가] 261125
    return question_notice_node({
        **state,
        "notice_context": {
            **context,
            "query": q.model_copy(update={"intent": "REFERENCE"}).model_dump(),
            "target": notice["noticeId"],
            "target_version": notice.get("versionNo"),
        },
    })

def browse_news_search(state: AppState, context: dict, q: NoticeSearchQuery) -> dict:  # 통합 검색 수행
    session_id = state.get("session_id")
    session_token = state.get("session_token")

    # 1. 공지: 게시 중인 공지 전체에서 찾는다 (한 분류 검색과 같은 search_notices 순서). 전체를 못 받으면 받아 둔 최근 목록에서라도
    notices, error = load_notice_list(state)
    if error:
        return error
    
    notice_titles, exact_title = [], False  # [AI 추가] 261125 원래 제목을 통째로 말했는지
    try:
        all_notices = fetch_all_notices(state)  # [AI 수정] 261125 이번 턴에 받아 둔 게 있으면 그것
    except (BackendUserError, requests.RequestException):
        all_notices = notices
    else:  # [AI 추가] 261125
        notice_titles, exact_title = exact_notice_titles(all_notices, q, state.get("user_message", ""))
        if exact_title and len(notice_titles) == 1:  # 원래 제목을 말했을 때만 바로 연다 (괄호를 뺀 「영암군 소식」은 목록으로)
            return open_browse_notice({**state, "notice_list": notices}, context, q, notice_titles[0])

    found_notices = notice_titles if exact_title else titles_first(notice_titles, search_notices(all_notices, q))  # 찾은 지자체, 마을공지 [AI 수정] 261125 제목이 맞은 공지를 맨 앞에

    # 2. 복지: 복지 사업 전체에서 찾는다 (복지 검색과 같은 마감 임박순). 복지를 못 받으면 공지 결과만이라도 보여 준다
    try:
        programs = deadline_first(fetch_welfare_programs(session_id, session_token, fetch_all=True))
    except (BackendUserError, requests.RequestException):
        print("[통합 검색] 복지 목록을 못 받아 공지에서만 찾음")
        programs = []

    found_programs = search_welfare(programs, q)  # 찾은 복지 공지

    # 3. 지자체 -> 마을이장 -> 복지 순서로 합친다. 분류 안의 순서는 위에서 정한 그대로. 이 순서가 화면 번호 (1번부터)
    news_items = [{"type": src, "id": n["noticeId"], "data": n} for src in NEWS_GROUPS[:2] for n in found_notices if n.get("noticeSource") == src]  # 지자체, 마을이장 먼저 추가
    news_items += [{"type": "WELFARE", "id": p["programId"], "data": p} for p in found_programs]  # 그 다음에 복지 추가

    # 번호 기준 목록은 통합 목록 하나뿐이다: 전에 보여준 공지·복지 목록은 비운다
    context = {**context, "items": [], "searched": False, "news_items": news_items}
    context.pop("welfare_items", None)
    context.pop("welfare_searched", None)

    condition = describe_notice_query(q)  # 검색 조건
    
    result = {
        "notice_list": notices,
        "action": "OPEN_NEWS_SEARCH_RESULT",  # 화면 C-08 (통합 결과). 1건이어도 바로 열지 않고 목록으로 보여 준다 (화면 번호로 고르게)
        "notice_context": context,
        "searched_items": [{"type": it["type"], "id": it["id"]} for it in news_items],  # 검색된 공지. 0건이면 [] -> 화면이 0건 결과를 보여 준다
        "searched_keywords": q.include_keywords,  # 검색 키워드
    }

    if not news_items:  # 검색된 결과가 없음
        return {**result, "response": f"{condition} 조건에 맞는 소식이 없어요.\n다른 조건으로 찾아보시겠어요?"}

    # 4. 답: 화면·자막에는 분류 제목과 전체 번호를 붙인 목록 전부 (번호는 분류가 바뀌어도 이어진다)
    heading = f"{condition} 조건에 맞는 소식이 모두 {len(news_items)}건이에요."
    closing = "궁금한 소식을 번호로 말씀해 주세요."
    lines, last_type = [heading], None
    for no, it in enumerate(news_items, 1):
        if it["type"] != last_type:
            lines.append(f"[{NEWS_GROUP_LABELS[it['type']]}]")
            last_type = it["type"]
        summary = it["data"].get("summary")
        lines.append(f'{no}. {it["data"].get("title") or ""}' + (f" — {summary}" if summary else ""))
    
    lines.append(closing)

    # 5. 소리: 첫 문장 + 1쪽 항목(1~3번)만 분류 이름·번호를 붙여 + 마지막 안내 (FE-F09 요청 3). 2쪽부터는 "다음 쪽"에서 읽는다(kiosk_control)
    # 예: "노인 조건에 맞는 소식이 모두 7건이에요." "지자체 공지 1번 …, 2번 …." "마을이장 공지 3번 …." "궁금한 소식을 번호로 말씀해 주세요."
    return {**result, "response": "\n".join(lines), "speech": [heading, *news_page_speech(news_items, 0), closing]}


def browse_notices_node(state: AppState):  # 공지 검색 노드
    query_data = (state.get("notice_context") or {}).get("query")
    q = NoticeSearchQuery(**query_data) if query_data else NoticeSearchQuery()
    context = without_turn_keys(state.get("notice_context"))  # 최근에 본 공지(viewed)는 남긴다 [AI 수정] 261011

    # # 0. 분류를 정하지 않은 검색어 검색 -> 지자체·마을이장·복지 통합 검색 # # [AI 추가] 261116 FE-F09 (가)안
    # 공지 1건 바로 열기(4-2)보다 먼저 온다: 통합 결과는 1건이어도 목록(C-08)으로 보여 준다
    if is_news_search(q):
        return browse_news_search(state, context, q)
    
    context.pop("news_items", None)  # 한 분류 목록을 보여주면 그 전의 통합 목록은 번호 기준이 아니다 [AI 추가] 261116

    # # 1. 복지 목록이면 복지 API 로 넘기기 (공지 검색 X) # #
    if q.category == "WELFARE":
        return browse_welfare_programs(state, context, q)  # [AI 수정] 261114 검색어도 넘겨 복지 안에서 찾는다

    context.pop("welfare_items", None)  # 공지 목록을 보여주면 그 전에 보여준 복지 목록은 번호 기준이 아니다 [AI 추가] 261030
    context.pop("welfare_searched", None)  # [AI 추가] 261114

    # # 2. 공지 목록 불러오기 (최근 20건). 못 불러오면 오류 응답 # #
    notices, error = load_notice_list(state)
    if error:
        return error
    
    shown = notices

    # # 3. 조건으로 거르기: 묶음만 -> 최근 20건 안에서 / 검색어·날짜 -> 공지 전체에서 (키워드 검색) # #
    found = None  # 조건 검색 결과 (조건이 없으면 None)
    if is_group_only(q):  # [AI 수정] 261029
        found = search_notices(notices, q)  # 지자체·이장·복지처럼 묶음만 말하면 화면(C-06·C-07)처럼 받아 둔 최근 20건 안에서 고른다
    elif has_search_filter(q):
        # 최근 20건만이 아니라 게시 중인 공지 전체에서 찾는다
        notice_titles, exact_title = [], False  # [AI 추가] 261125 원래 제목을 통째로 말했는지
        try:
            all_notices = fetch_all_notices(state)  # [AI 수정] 261125 이번 턴에 받아 둔 게 있으면 그것
        except (BackendUserError, requests.RequestException):
            all_notices = notices  # 전체를 못 불러오면 가지고 있는 목록 안에서라도 찾는다
        else:  # [AI 추가] 261125
            notice_titles, exact_title = exact_notice_titles(all_notices, q, state.get("user_message", ""))
            if exact_title and len(notice_titles) == 1:  # 원래 제목을 말했을 때만 바로 연다 (괄호를 뺀 「영암군 소식」은 목록으로)
                return open_browse_notice({**state, "notice_list": notices}, context, q, notice_titles[0])

        found = notice_titles if exact_title else titles_first(notice_titles, search_notices(all_notices, q))  # [AI 수정] 261125 제목이 맞은 공지를 맨 앞에. (키워드 검색하는 곳) 전체 공지 검색. 검색어는 이미 LLM 이 뽑았다 -> 0건이어도 다시 읽지 않는다 [AI 수정] 261115 [AI 수정] 261125 notice_titles 추가

    # # 4. 보여줄 공지와 첫 문장 정하기: 조건 검색 결과 / "최근 3개" / 조건 없음 # #
    searched_ids = None  # [AI 추가] 261110 키워드 검색 결과에 대한 아이디. 여러 건(4-3)·0건(4-1)일 때 채운다
    searched_keywords = None  # [AI 추가] 261115 검색어 (화면 제목 「'마을회관' 검색 결과」용). searched_ids 를 보낼 때 같이 보낸다
    if found is not None:
        condition = describe_notice_query(q)
        # 묶음만("지자체 공지")·날짜로만 거른 경우는 키워드 검색이 아니다: 화면(C-06·C-07)이 그 묶음 전체를 이미 쪽 넘기기로 보여 준다
        keyword_search = bool(q.include_keywords or q.exclude_keywords)

        # 4-1. 키워드 조건에 맞는 공지가 0건
        if not found:
            return {
                "notice_list": notices,
                "action": notice_list_action(q),
                "notice_context": {**context, "items": []},
                "response": f"{condition} 조건에 맞는 마을 소식이 없어요.\n다른 조건으로 찾아보시겠어요?",
                # [AI 추가] 261115 키워드 검색 0건이면 null 이 아니라 [] -> 화면이 마을소식 메뉴(C-01) 대신 0건 검색 결과(C-08)를 보여 준다
                "searched_ids": [] if keyword_search else None,
                "searched_keywords": q.include_keywords if keyword_search else None,
            }

        # 4-2. [AI 추가] 261110 키워드 조건에 맞는 공지가 딱 1건 -> 목록을 보여주지 않고 그 공지를 바로 연다.
        # 단, "지자체 공지"처럼 묶음만 말했거나 날짜로만 거른 경우는 1건이어도 목록 화면을 보여준다
        if len(found) == 1 and q.include_keywords:  # [AI 수정] 261125
            opened = open_browse_notice({**state, "notice_list": notices}, context, q, found[0])
            if opened.get("action") == "SHOW_NOTICE_ANSWER":  # 열었으면 왜 목록 없이 바로 열렸는지 먼저 알린다 (실패 응답은 그대로 둔다)
                keywords = "·".join(q.include_keywords)
                opened["response"] = f"'{keywords}' 관련 소식은 하나예요.\n{opened['response']}"
            return opened

        # 4-3. 키워드 조건에 맞는 공지가 여러건
        shown = found[:show_limit(q)]
        # [AI 추가] 261110 키워드로 찾았으면 읽어 준 목록의 ID 를 응답 searched_ids 로 보낸다 -> 화면이 같은 목록만 보여 준다
        if keyword_search:
            searched_ids = [n["noticeId"] for n in shown]
            searched_keywords = q.include_keywords  # [AI 추가] 261115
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

    # # 5. 답 만들기: 화면·자막에는 목록 전체, 소리로는 첫 문장과 마지막 안내만. 보여준 목록은 다음 번호 고르기의 기준 # #
    heading = lines[0]  # [AI 추가] 261016 소리로 읽을 첫 문장
    closing = "궁금한 소식을 말씀해 주세요."  # [AI 수정] 261016 소리로도 읽어야 해서 따로 둔다

    # 묶음(지자체·마을이장·복지)으로 물었으면 줄마다 출처를 붙이지 않는다 — 다른 묶음까지 섞어 읽는 것처럼 들린다 [AI 추가] 260930
    lines += notice_lines(shown, with_source=not (q.source or q.category))
    lines.append(closing)

    return {
        "notice_list": notices,
        "action": notice_list_action(q),
        # [AI 수정] 260929 화면에 보여준 목록 (번호 선택 기준)
        "notice_context": {
            **context, 
            "items": shown, 
            "searched": bool(searched_ids)  # [AI 추가] 261110 True -> 이 목록은 키워드 검색 결과다 (6-1 이 화면 기준보다 이 목록을 먼저 쓴다). False -> 다른 목록.
        },
        "response": "\n".join(lines),  # 화면·자막·테스트에는 공지 목록까지 전부 보여준다
        "speech": [heading, closing],  # [AI 추가] 261016 소리로는 첫 문장과 마지막 안내만 읽는다 (공지 목록은 화면에 보인다)
        "searched_ids": searched_ids,  # [AI 추가] 261110 키워드 검색 결과 (응답 searched_ids). 그 밖에는 None
        "searched_keywords": searched_keywords,  # [AI 추가] 261115
    }


# # NOTICE_QUESTION : 특정 공지에 대한 질문 # #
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

    print("[공지 질문] 공지 내용을 보고 질문에 대한 답 (LLM)")  # [AI 추가] 261112
    answer = model.invoke([
        {
            "role": "system",
            "content": RAG_SYSTEM,
        },
        {
            "role": "user",
            "content": (
                f"{today_line()}\n"  # [AI 추가] 261125 날짜를 「10월 2일」처럼 말할 때 올해인지 알도록
                f"현재 선택된 공지 ID: {notice_id}\n"
                f"현재 선택된 공지:\n"
                f"{json.dumps(spoken_dates(notice), ensure_ascii=False, indent=2)}\n\n"  # [AI 수정] 261125 날짜 틀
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

# [AI 수정] 261125 공지 상세 항목을 규칙으로 바로 답하던 notice_field_answer(「제목 + 일정: 값」)를 지웠다.
#   표를 읽듯 딱딱했고, 줄이 나뉘어 TTS 가 제목만 읽기도 했다 -> 항목 질문도 공지 상세를 근거로 RAG LLM 이 대화하듯 답한다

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
# [AI 추가] 261116 FE 요청 — 번호를 말했는데 목록에 없으면 화면을 옮기지 않는다 (복지 WELFARE_NOT_IN_LIST 와 같은 규칙)
# ASK_NOTICE_SELECTION 은 C-01 로 가서 C-08(검색 결과)·C-06·C-07 을 보다가 마을소식 메뉴로 빠졌다. NOTICE_NOT_IN_LIST 는 ACTION_SCREEN_MAP 에 넣지 않음 -> screen null
NOTICE_NOT_IN_LIST = "말씀하신 번호의 소식이 목록에 없어요. 번호를 다시 말씀해 주세요."  # [AI 추가] 261116

def ask_notice_selection(candidates: list[dict], q: NoticeSearchQuery) -> dict:  # 후보가 여럿이면 임의로 고르지 않고 묻는다 [AI 수정] 261016 화면 문장과 읽기 문장을 함께 돌려준다
    label = "·".join(q.include_keywords)
    if label:
        head = f"{label} 관련 소식이 여러 개 있어요."
    elif q.previous:  # [AI 추가] 261011
        head = "최근에 보신 소식이 여러 개 있어요."
    else:
        head = "말씀하신 소식이 여러 개 있어요."
    return "\n".join([head, *notice_lines(candidates, with_summary=False), "어느 것을 말씀하시는지 번호로 알려주세요."])


def question_notice_node(state: AppState):  # 공지 질문 노드
    notice_context = state.get("notice_context") or {}
    query_data = notice_context.get("query")
    q = NoticeSearchQuery(**query_data) if query_data else NoticeSearchQuery(intent="QUESTION")
    context = without_turn_keys(notice_context)

    # # 1. 잘못 들어온 말: 아무것도 바꾸지 않고 다시 묻기 # # [AI 추가] 261011
    if q.intent == "UNCLEAR":  # 보여준 목록(items)·최근 본 공지(viewed)·current_notice_id 는 그대로
        return {"action": "NOTICE_UNCLEAR", "response": NOTICE_UNCLEAR_MESSAGE, "notice_context": context}  # [AI 수정] 261125 ASK_NOTICE_SELECTION -> NOTICE_UNCLEAR

    # # 1-1. 보고 있는 공지·복지 저장·저장 취소 # # [AI 추가] 261125 — 화면은 옮기지 않는다 (SAVE_NEWS·UNSAVE_NEWS·SAVE_NEWS_NO_TARGET 은 ACTION_SCREEN_MAP 에 없음 -> screen null)
    # [백엔드 추가] 261125 — 공지·복지 저장 API(notice_interest·welfare_interest) 둘 다 이미 있어서
    # save_news()로 바로 부른다. 실패하면 사용자 문장(BackendUserError.message)으로 답한다.
    if q.intent in ("SAVE", "UNSAVE"):  # [AI 수정] 261125 저장 취소(UNSAVE)도
        save_target = notice_context.get("save_target")
        unsave = q.intent == "UNSAVE"
        if not save_target:
            return {
                "action": "SAVE_NEWS_NO_TARGET",
                "response": f"{'저장을 취소할' if unsave else '저장할'} 소식을 먼저 열어 주세요. 소식을 연 화면에서 말씀해 주세요.",
                "notice_context": context,
            }
        if not state.get("member_id"):  # 저장은 회원 전용 -> 본인 확인 창 (화면의 「소식 저장」 버튼·내 정보 my_page 와 같다)
            return {"action": "OPEN_IDENTITY", "response": "소식 저장은 본인 확인을 하신 뒤에 할 수 있어요. 본인 확인 화면을 띄워 드릴게요.", "notice_context": context}  # 내 정보(my_page)와 같은 안내
        try:
            save_news(save_target["type"], save_target["id"],
                      state.get("session_id"), state.get("session_token"), unsave=unsave)
        except BackendUserError as e:
            return {"action": "NOTICE_API_ERROR", "response": e.message, "notice_context": context}
        except requests.RequestException:
            return {"action": "NOTICE_API_ERROR",
                    "response": f"{'저장 취소' if unsave else '저장'} 중 문제가 생겼어요. 다시 시도해 주세요.",
                    "notice_context": context}
        if unsave:
            return {"action": "UNSAVE_NEWS", "response": "이 소식의 저장을 취소했어요.", "notice_context": context}
        return {"action": "SAVE_NEWS", "response": "이 소식을 저장했어요. 내 정보의 저장한 소식에서 다시 보실 수 있어요.", "notice_context": context}

    # # 2. 후보가 여럿: 번호로 다시 묻기 # #
    # 가리킨 공지가 여럿이면 번호로 다시 묻는다. 이후 "2번" 은 이 후보 목록 기준이다
    if candidates := notice_context.get("candidates"):
        context.pop("news_items", None)  # [AI 추가] 261116 이어지는 "2번" 은 이 후보 목록 기준 (통합 목록 아님)
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": ask_notice_selection(candidates, q),
            "notice_context": {**context, "items": candidates},
        }

    # # 3. 대상 공지 정하기: village_info 가 찾은 공지(target), 없으면 보던 공지. 둘 다 없으면 고르라고 묻기 # #
    notice_id = notice_context.get("target") if query_data else state.get("current_notice_id")
    question = state.get("question") or state.get("user_message", "")

    # [AI 추가] 261116 통합 검색 결과(C-08)의 목록 밖 번호는 공지·복지 공용 ITEM_NOT_IN_LIST (마찬가지로 이동표에 없음 -> 보던 화면·쪽 그대로)
    if not notice_id and q.ordinal:
        action = "ITEM_NOT_IN_LIST" if context.get("news_items") else "NOTICE_NOT_IN_LIST"
        return {"action": action, "response": NOTICE_NOT_IN_LIST, "notice_context": context}

    if not notice_id:
        # [AI 수정] 261125 보던 공지가 있으면(공지 상세 C-02 등을 보는 중, 또는 「이전·다음 공지」가 끝에 닿음) 화면을 옮기지 않는다
        #   NOTICE_NAV_EDGE 는 ACTION_SCREEN_MAP 에 없다 -> screen null. 전에는 ASK_NOTICE_SELECTION(-> C-01)이라 C-02 를 보다가 마을소식 메뉴로 빠졌다
        #   보던 공지가 없을 때(no_current, 공지를 열지 않고 「그거 신청할래」)만 지금처럼 C-01 에서 고르게 한다
        nav_edge = notice_context.get("nav_edge")
        viewing = nav_edge in ("first", "last") or bool(notice_on_screen(state))
        return {
            "action": "NOTICE_NAV_EDGE" if viewing else "ASK_NOTICE_SELECTION",
            "response": NAV_EDGE_MESSAGES.get(nav_edge, "어떤 마을 소식에 대해 물으시는지 먼저 골라 주세요."),
            "notice_context": context,
        }

    # # 4. 공지 버전 찾기: 찾은 공지의 버전 -> 보여준·받아 둔 목록 -> 화면이 보낸 버전 순 # #
    # 검색으로 찾은 오래된 공지는 최근 목록에 없으므로, 보여준 목록에서 버전을 찾아 넘긴다
    version_no = notice_context.get("target_version") or next(
        (n.get("versionNo") for n in shown_notices(state) + state.get("notice_list", []) if n["noticeId"] == notice_id),
        None,
    )
    if version_no is None and notice_id == state.get("current_notice_id"):  # 화면에서 연 공지가 받아 둔 목록 밖이면 화면이 보낸 버전 [AI 추가] 261029
        version_no = state.get("current_notice_version_no")

    # # 5. 공지 상세 불러와 답 만들기 # #
    # 고르기만 함(REFERENCE) -> 요약(LLM 없음) / 질문(상세 항목 질문 포함) -> RAG LLM [AI 수정] 261125
    try:
        notice = fetch_notice_detail(notice_id, state.get("session_id"), state.get("session_token"), version_no)
        if notice is None:
            answer = None
        elif q.intent == "REFERENCE" and not q.field:  # 고르기만 함 -> LLM 없이 요약
            answer = notice_summary_answer(notice)
            if q.step:  # "이전 공지" -> 어느 쪽으로 옮겼는지 먼저 말한다 [AI 추가] 261011
                answer = f"{nav_label(q.step)}\n{answer}"
        else:  # 질문 -> 공지 상세를 근거로 RAG LLM (상세 항목 질문도) [AI 수정] 261125
            answer = ask_notice_question(
                notice_id, question, state.get("session_id"), state.get("session_token"), version_no, notice,
            )["answer"]

    # # 6. 불러오기 실패: 백엔드 오류는 그 문장 그대로, 연결 실패·시간 초과는 공통 문장 # #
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

    # # 7. 공지가 없음 (지워졌거나 게시가 끝남) # #
    if notice is None:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "해당 마을 소식을 찾지 못했어요.",
            "notice_context": context,
        }

    # # 8. 답하기: 이 공지를 보던 공지·최근 본 공지로 기억하고 화면(SHOW_NOTICE_ANSWER)으로 보내기 # # [AI 추가] 261011
    # 최근에 본 공지를 기억한다 ("저번 공지" 가 어느 것인지 물을 때 후보)
    seen = {"noticeId": notice_id, "versionNo": notice.get("versionNo") or version_no,
            "title": notice.get("title"), "noticeSource": notice.get("noticeSource")}
    viewed = [seen] + [v for v in context.get("viewed", []) if v["noticeId"] != notice_id]

    return {
        "action": "SHOW_NOTICE_ANSWER",
        "response": answer,
        "current_notice_id": notice_id,
        "current_notice_version_no": notice.get("versionNo") or version_no,
        "notice_context": {**context, "viewed": viewed[:NOTICE_VIEWED_LIMIT]},
        # [AI 추가] 261123 이 답은 상세(C-02)에 뜬다 (FE handleAiResponse: 공지 ID 가 있는 SHOW_NOTICE_ANSWER -> C-02).
        # 그 화면에서 「뭐라고?」 하면 이 답을 LLM 없이 다시 읽는다 (supervisor.repeat_spoken_node)
        "last_spoken": {
            "screen": "C-02", "target_id": notice_id, "version_no": notice.get("versionNo") or version_no,
            "response": answer, "speech": None,  # 이 답은 speech 를 따로 만들지 않는다 (None -> response 전체를 읽음)
        },
    }
