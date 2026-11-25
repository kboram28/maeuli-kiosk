from langgraph.graph import StateGraph, START, END

# [백엔드 수정] MemorySaver import 누락으로 NameError 발생 -> 추가
from langgraph.checkpoint.memory import MemorySaver

from app.ai.state import AppState

from app.ai.nodes.supervisor import (
    screen_guard_node, supervisor_node,
    route_after_screen_guard,  # [AI 추가] 261120 재질문
    repeat_spoken_node,  # [AI 추가] 261123 재질문 — 방금 읽어 준 답 다시 읽기 (공지 상세 C-02)
    confirm_end_session_node, 
    end_session_node, 
    route_after_supervisor, 
    # [백엔드 수정] 아래 3개 라우팅 함수는 그래프에서 사용하지만 import 가 누락되어 NameError 발생 -> 추가
    route_after_confirm_end_session,
    no_context_node,  # [AI 추가] 261029
)
from app.ai.nodes.login import login_node
from app.ai.nodes.face_enroll import face_enroll_node  # [AI 추가] 261117 얼굴 등록 제안 (A-04F)
from app.ai.nodes.kiosk_control import kiosk_control_node  # [AI 추가] 261028
from app.ai.nodes.my_page import my_page_node  # [AI 추가] 261115 내 정보 (A-09)
from app.ai.nodes.signup import signup_node  # [AI 추가] 261021
from app.ai.nodes.community import community_chat_node
from app.ai.nodes.member_request import (  # [AI 추가] 261014
    # info_change_request(정보 수정 요청)
    member_request_node,
    route_member_request,
    info_change_request_node,
    route_info_change,
    topic_selection_node,
    change_detail_node,
    change_summary_node,
    change_confirm_node,
    route_after_change_confirm,
    connect_backend_info_change_node,

    # member_feedback(이용 후기, 건의)
    member_feedback_node,
    route_member_feedback,
    feedback_service_type_check_node,
    route_after_feedback_service,
    feedback_category_node,
    route_after_feedback_category,  # [AI 추가] 261031
    feedback_detail_node,
    feedback_summary_node,
    feedback_confirm_node,
    route_after_feedback_confirm,
    connect_backend_member_feedback_node,
)
from app.ai.nodes.notice import ( 
    village_info_agent_node, route_village_info, browse_notices_node, question_notice_node,
    welfare_detail_node,  # [AI 추가] 261030
    welfare_question_node,  # [AI 추가] 261116 복지 상세(W-02) 질문
)
from app.ai.nodes.market import (
    market_node, route_after_market,
    market_visit_node,
    market_cart_node,
    market_history_node,
    market_reorder_node,  # [AI 추가] 261104
    # 구매
    market_purchase_node, check_market_purchase_node, check_order_required_fields, route_after_market_purchase, confirm_market_purchase_node, route_confirm_market_purchase, connect_backend_market_node,
    # 구매 취소
    market_cancel_node, check_market_cancel_node, route_after_market_cancel, route_confirm_market_cancel, connect_backend_market_cancel_node, 
    # 구매 수정
    market_edit_node, check_market_edit_node, route_after_market_edit, route_confirm_market_edit, connect_backend_market_edit_node,
)
from app.ai.nodes.pumasi import (
    pumasi_node, route_after_pumasi,
    pumasi_list_node,

    pumasi_apply_node, route_after_pumasi_apply, select_pumasi_apply_node,
    check_pumasi_apply_conflict_node, is_conflict_pumasi,
    confirm_pumasi_apply_node, route_after_confirm_pumasi_apply,
    connect_backend_pumasi_apply_node,  # [백엔드 수정]
    handle_pumasi_apply_conflict_node, route_after_confirm_pumasi_apply_conflict, 
    keep_pumasi_apply_conflict_node, 
    connect_backend_pumasi_apply_conflict_node,  # [백엔드 수정]
    
    pumasi_request_node, route_after_pumasi_request,
    check_request_node, check_request_required_fields,
    confirm_pumasi_request_node, route_confirm_pumasi_request,
    pumasi_request_missing_node,
    connect_backend_pumasi_request_node,

    pumasi_cancel_node, route_after_pumasi_cancel,
    check_cancel_node, route_after_check_cancel,
    connect_backend_pumasi_cancel_node,

    pumasi_result_report_node,  # [AI 추가] 261012
)

builder = StateGraph(AppState)

# # # 노드 생성 # # #
builder.add_node("screen_guard", screen_guard_node)
builder.add_node("supervisor", supervisor_node)
builder.add_node("repeat_spoken", repeat_spoken_node)  # [AI 추가] 261123 재질문: 저장한 답을 그대로 (LLM 없음)
builder.add_node("no_context", no_context_node)  # 어느 기능에도 속하지 않은 화면의 후속 발화 [AI 추가] 261029

# # 회원가입 # #
builder.add_node("signup", signup_node)


# # 로그인 # #
builder.add_node("login", login_node)
builder.add_node("face_enroll", face_enroll_node)  # [AI 추가] 261117 얼굴 등록 제안 (A-04F) 대답


# # 키오스크 조작 (소리 크기) # # [AI 추가] 261028
builder.add_node("kiosk_control", kiosk_control_node)


# # 내 정보 # # [AI 추거] 261115
builder.add_node("my_page", my_page_node)


# # 회원 요청 # # [AI 추가] 261015
builder.add_node("member_request", member_request_node)

# 이용 후기·건의 
builder.add_node("member_feedback", member_feedback_node)  # 진입점: 새로 시작 / 어느 단계의 답인지
builder.add_node("feedback_service_type_check", feedback_service_type_check_node)  # 품앗이 / 공동구매
builder.add_node("feedback_category", feedback_category_node)  # 평가(긍정 / 부정 / 중립 / 혼합) + 문제 종류(안 옴 / 늦음 / 도구 파손 / 기타)
builder.add_node("feedback_detail", feedback_detail_node)  # 있었던 일 받기
builder.add_node("feedback_summary", feedback_summary_node)  # 한 문장 요약 + preview(1번째 호출)
builder.add_node("feedback_confirm", feedback_confirm_node)  # 요약 확인 답
builder.add_node("connect_backend_member_feedback", connect_backend_member_feedback_node)  # submit(2번째 호출), 백엔드에 접수

# 정보 수정 요청
builder.add_node("info_change_request", info_change_request_node)  # 진입점: 새로 시작 / 어느 단계의 답인지
builder.add_node("topic_selection", topic_selection_node)  # 주제 고르기
builder.add_node("change_detail", change_detail_node)  # 바뀐 내용 받기
builder.add_node("change_summary", change_summary_node)  # 한 문장 요약 + "맞나요?"
builder.add_node("change_confirm", change_confirm_node)  # 요약 확인 답
builder.add_node("connect_backend_info_change", connect_backend_info_change_node)  # 백엔드에 접수


# # 마을 공지 # #
builder.add_node("village_info", village_info_agent_node)

# 공지 확인
builder.add_node("browse_notices", browse_notices_node)

# 공지 관련 질문
builder.add_node("question_notice", question_notice_node)
builder.add_node("welfare_detail", welfare_detail_node)  # 복지 목록에서 번호로 고른 사업 [AI 추가] 261030
builder.add_node("welfare_question", welfare_question_node)  # 복지 상세(W-02)에서 보는 사업에 대한 질문 [AI 추가] 261116


# # 경로당 일상 대화 # #
builder.add_node("community_chat", community_chat_node)


# # 장터 # #
builder.add_node("market", market_node)

# 방문 장터 조회
builder.add_node("market_visit", market_visit_node)

# 장바구니
builder.add_node("market_cart", market_cart_node)

# 주문 내역 (260927)
builder.add_node("market_history", market_history_node)

# 재구매 「지난번과 같아요」 [AI 추가] 261104
builder.add_node("market_reorder", market_reorder_node)

# 구매
builder.add_node("market_purchase", market_purchase_node)  # [AI 수정] 261017
builder.add_node("check_market_purchase", check_market_purchase_node)  # [AI 수정] 261017
builder.add_node("confirm_market_purchase", confirm_market_purchase_node)
builder.add_node("connect_backend_market", connect_backend_market_node)

# 주문 취소 [AI 추가] 260929
builder.add_node("market_cancel", market_cancel_node)
builder.add_node("check_market_cancel", check_market_cancel_node)
builder.add_node("connect_backend_market_cancel", connect_backend_market_cancel_node)

# 주문 수정 [AI 추가] 261103
builder.add_node("market_edit", market_edit_node)
builder.add_node("check_market_edit", check_market_edit_node)
builder.add_node("connect_backend_market_edit", connect_backend_market_edit_node)


# # 품앗이 # #
builder.add_node("pumasi", pumasi_node)

# 품앗이 목록
builder.add_node("pumasi_list", pumasi_list_node)

# 품앗이 지원하기
builder.add_node("pumasi_apply", pumasi_apply_node)  # 지원 페이지

builder.add_node("select_pumasi_apply", select_pumasi_apply_node)  # 품앗이 선택 기능
builder.add_node("confirm_pumasi_apply", confirm_pumasi_apply_node)  # (충돌 X) 지원한 품앗이 확정
builder.add_node("connect_backend_pumasi_apply", connect_backend_pumasi_apply_node)  # 지원 정보 백엔드에 전달

builder.add_node("check_pumasi_apply_conflict", check_pumasi_apply_conflict_node)  # 품앗이 선택 기능
builder.add_node("handle_pumasi_apply_conflict", handle_pumasi_apply_conflict_node)  # 품앗이 지원 충돌 시 처리
builder.add_node("keep_pumasi_apply_conflict", keep_pumasi_apply_conflict_node)
builder.add_node("connect_backend_pumasi_apply_conflict", connect_backend_pumasi_apply_conflict_node)  # 지금 걸로 교체하면 백엔드로 정보 전달

# 품앗이 요청 등록
builder.add_node("pumasi_request", pumasi_request_node)
builder.add_node("check_request", check_request_node)
builder.add_node("confirm_pumasi_request", confirm_pumasi_request_node)
builder.add_node("pumasi_request_missing", pumasi_request_missing_node)
builder.add_node("connect_backend_pumasi_request", connect_backend_pumasi_request_node)

# 품앗이 지원 취소 (260928)
builder.add_node("pumasi_cancel", pumasi_cancel_node)  # 취소할 품앗이 목록 / 선택
builder.add_node("check_cancel", check_cancel_node)  # 정말 취소할지 확인
builder.add_node("connect_backend_pumasi_cancel", connect_backend_pumasi_cancel_node)  # 취소를 백엔드에 전달

# 품앗이 결과 보고 [AI 추가] 261012 (지금은 결과 보고 화면으로 보내기만 한다)
builder.add_node("pumasi_result_report", pumasi_result_report_node)


# # 대화 세션 종료 # #
builder.add_node("confirm_end_session", confirm_end_session_node)  # 종료 전 확인
builder.add_node("end_session", end_session_node)  # 종료 결정


# # # 엣지 연결 # # #
builder.add_edge(START, "screen_guard")
# [AI 수정] 261120 재질문(「뭐라고?」)이고 기다리던 질문이 아직 유효하면 supervisor 를 거치지 않고 그 질문을 만든 노드로 (노드는 새로 두지 않는다)
#   confirm_pumasi_apply 는 pumasi_apply_confirm 을 비워 두므로 아래 route_after_confirm_pumasi_apply 가 "wait" -> END (지원 등록으로 가지 않음)
builder.add_conditional_edges(
    "screen_guard",
    route_after_screen_guard,
    {
        "supervisor": "supervisor",
        "confirm_pumasi_apply": "confirm_pumasi_apply",  # 품앗이 지원 확인 (E-08)
        "repeat_spoken": "repeat_spoken",  # [AI 추가] 261123 공지 상세(C-02)에서 방금 읽어 준 답
        # 추후에 장터구매 및 공지에 대한 재질문 로직이 필요할 때 여기에 추기할 것
    }
)
builder.add_conditional_edges(
    "supervisor",
    route_after_supervisor,
    {
        "signup": "signup", 
        "login": "login",
        "face_enroll": "face_enroll",  # [AI 추가] 261117
        "kiosk_control": "kiosk_control",  # [AI 추가] 261028
        "member_request": "member_request",
        "my_page": "my_page",  # [AI 추가] 261115 내 정보 (A-09)
        "village_info": "village_info",
        "market": "market",
        "pumasi": "pumasi",
        "other": "community_chat",
        "no_context": "no_context",  # [AI 추가] 261029
        "exit_check": "confirm_end_session",
    },
)
builder.add_edge("no_context", END)  # [AI 추가] 261029
builder.add_edge("repeat_spoken", END)  # [AI 추가] 261123

# # 회원가입 # #
builder.add_edge("signup", END)


# # 로그인 # #
builder.add_edge("login", END)
builder.add_edge("face_enroll", END)  # [AI 추가] 261117 얼굴 등록 제안 대답: action 만 보내고 끝난다


# # 키오스크 조작 (소리 크기) # # [AI 추가] 261028
builder.add_edge("kiosk_control", END)


# # 내 정보 (A-09) # # [AI 추가] 261115 화면만 열거나, 메뉴 안의 신청 내역(E-10·D-06)을 바로 보여주고 끝난다
builder.add_edge("my_page", END)


# # 회원 요청 # #
builder.add_conditional_edges(
    "member_request",
    route_member_request,
    {
        "CHANGE_REQUEST": "info_change_request",
        "FEEDBACK": "member_feedback",
    },
)

# 이용 후기·건의 [AI 추가] 261015
builder.add_conditional_edges(
    "member_feedback",
    route_member_feedback,
    {
        "service": "feedback_service_type_check",
        "category": "feedback_category",
        "detail": "feedback_detail",
        "confirm": "feedback_confirm",
        "end": END,  # 비회원 안내
    },
)
builder.add_conditional_edges(
    "feedback_service_type_check",
    route_after_feedback_service,
    {
        "category": "feedback_category",  # 서비스가 정해지면 같은 턴에 평가·문제 종류로
        "wait": END,  # "품앗이인가요, 공동구매인가요?"의 답을 기다린다
    },
)
builder.add_conditional_edges(  # [AI 수정] 261031
    "feedback_category",
    route_after_feedback_category,
    {
        "summary": "feedback_summary",  # 칭찬·보통 평가: 문제를 묻지 않고 같은 턴에 요약
        "wait": END,  # 평가나 자세한 내용을 묻고 답을 기다린다
    },
)
builder.add_edge("feedback_detail", "feedback_summary")
builder.add_edge("feedback_summary", END)  # 요약 + "이 내용으로 전달할까요?"의 답을 기다린다
builder.add_conditional_edges(
    "feedback_confirm",
    route_after_feedback_confirm,
    {
        "submit": "connect_backend_member_feedback",  # "맞다" -> submit
        "summary": "feedback_summary",  # 바로잡은 내용으로 다시 요약 + preview
        "wait": END,
    },
)
builder.add_edge("connect_backend_member_feedback", END)

# 정보 수정 요청 [AI 추가] 261015
builder.add_conditional_edges(
    "info_change_request",
    route_info_change,
    {
        "topic": "topic_selection",
        "detail": "change_detail",
        "confirm": "change_confirm",
        "end": END,  # 비회원 안내
    },
)
builder.add_edge("topic_selection", END)  # 주제 또는 바뀐 내용을 묻고 답을 기다린다
builder.add_edge("change_detail", "change_summary")
builder.add_edge("change_summary", END)  # 요약을 들려주고 "맞나요?"의 답을 기다린다
builder.add_conditional_edges(
    "change_confirm",
    route_after_change_confirm,
    {
        "submit": "connect_backend_info_change",  # "맞다" -> 접수
        "summary": "change_summary",  # 바로잡은 내용으로 다시 요약
        "wait": END,
    },
)
builder.add_edge("connect_backend_info_change", END)


# # 일상 대화 # #
builder.add_edge("community_chat", END)


# # 마을 정보 # #
builder.add_conditional_edges(
    "village_info",
    route_village_info,
    {
        "NOTICE_BROWSE": "browse_notices",
        "NOTICE_QUESTION": "question_notice",
        "WELFARE_DETAIL": "welfare_detail",  # [AI 추가] 261030
        "WELFARE_QUESTION": "welfare_question",  # [AI 추가] 261116
    },
)
builder.add_edge("browse_notices", END)
builder.add_edge("question_notice", END)
builder.add_edge("welfare_detail", END)  # [AI 추가] 261030
builder.add_edge("welfare_question", END)  # [AI 추가] 261116


# # 장터 # #
builder.add_conditional_edges(  # 장터에서 뭐 할 것인지: 구매, 방문 장터 조회, 장바구니 확인, 구매 내역 확인, 구매 취소
    "market",
    route_after_market,
    {
        "MARKET_PURCHASE": "market_purchase",  # [AI 수정] 261017
        "MARKET_VISIT": "market_visit",
        "MARKET_DELIVERY_DATE": "market_visit",  # [AI 추가] 261125 지금 주문하면 받는 날 (market_visit_node 가 하나만 답한다)
        "MARKET_CART": "market_cart",
        "MARKET_HISTORY": "market_history",  # [AI 수정] 260927
        "MARKET_REORDER": "market_reorder",  # [AI 추가] 261104
        "MARKET_CANCEL": "market_cancel",  # [AI 수정] 260929
        "MARKET_EDIT": "market_edit",  # [AI 추가] 261103
    },
)

# 장터 구매
builder.add_conditional_edges(
    "market_purchase",  # [AI 수정] 261017
    route_after_market_purchase,
    {
        "wait": END,
        "check": "check_market_purchase",
        "confirm": "confirm_market_purchase",
    }
)
builder.add_conditional_edges(  # 주문할 물건 정보 확인 (이름, 수량)
    "check_market_purchase",  # [AI 수정] 261017
    check_order_required_fields,
    {
        "enough": END,  # [AI 수정] 261028 이름, 수량 정보가 모두 제공 -> 담은 내용만 알려 주고 다음 말을 기다린다 (확정은 '주문할게' 라고 할 때만)
        "missing": END  # 아직 수량을 말하지 않음
    }
)
builder.add_conditional_edges(  # 주문 내용 확정할지 말지
    "confirm_market_purchase",
    route_confirm_market_purchase,
    {
        "confirm": "connect_backend_market",  # 이대로 주문 확정
        "modify": "market_purchase",  # 바꿀 내용을 장바구니에 반영하고 다시 확인한다 [AI 수정] 260929 [AI 수정] 261017
        "reject": END,  # 주문하지 않음 (장바구니는 그대로)
        "wait": END  # 사용자의 주문 확정에 대한 대답 대기
    }
)
builder.add_edge("connect_backend_market", END)

# 장터 주문 취소 [AI 추가] 260929
builder.add_conditional_edges(  # 사용자가 주문 취소한대서 구매 내역을 보여줌
    "market_cancel",
    route_after_market_cancel,
    {
        "end": END,  # 그냥 취소 안하겠다고 함
        "check": "check_market_cancel",  # 사용자가 무슨 물건을 취소할 것인지 대답
    }
)
builder.add_conditional_edges(  # 주문 그대로 취소할지 말지
    "check_market_cancel",
    route_confirm_market_cancel,
    {
        "confirm": "connect_backend_market_cancel",  # 주문 취소 확정
        "modify": "market_cancel",  # 확인 중에 다른 물건을 말하면 취소할 물건을 다시 찾아 다시 확인한다 [AI 추가] 261102
        "reject": END,  # 주문 취소 안함
        "wait": END,  # 사용자의 주문 취소 확정에 대한 대답 대기
    }
)
builder.add_edge("connect_backend_market_cancel", END)

# 장터 주문 수정 [AI 추가] 261103
builder.add_conditional_edges(
    "market_edit",
    route_after_market_edit,
    {
        "end": END,  # 그냥 개수 수정 안하겠다고 함
        "check": "check_market_edit",  # 사용자가 무슨 물건의 개수를 수정할 것인지 대답
    }
)
builder.add_conditional_edges(  # 주문 그대로 수정할지 말지
    "check_market_edit",
    route_confirm_market_edit,
    {
        "confirm": "connect_backend_market_edit",  # 주문 수정 확정
        "modify": "market_edit",  # 확인 중에 다른 물건을 말하면 개수를 수정할 물건을 다시 찾아 다시 확인한다
        "reject": END,  # 주문 취소 안함
        "wait": END,  # 사용자의 주문 취소 확정에 대한 대답 대기
    }
)
builder.add_edge("connect_backend_market_edit", END)

# 장터 방문
builder.add_edge("market_visit", END)

# 장터 장바구니
builder.add_edge("market_cart", END)

# 장터 신청내역 [AI 추가] 260927
builder.add_edge("market_history", END)

# 장터 재구매 [AI 추가] 261104 담고 확인 질문까지 한 뒤 끝낸다. 다음 말(응/아니/고치기)은 confirm_market_purchase 가 받는다
# (같은 턴에 확인 노드로 이으면 「지난번이랑 똑같이 줘」를 확인 대답으로 읽어 묻지 않고 주문할 수 있다)
builder.add_edge("market_reorder", END)


# # 품앗이 # #
builder.add_conditional_edges(
    "pumasi",
    route_after_pumasi,
    {
        "PUMASI_REQUEST": "pumasi_request",
        "PUMASI_LIST": "pumasi_list",
        "PUMASI_MY_APPLICATION_LIST": "pumasi_list",  # [AI 추가] 261115 내가 함께할 일 (E-10)
        "PUMASI_MY_REQUEST_LIST": "pumasi_list",  # [AI 추가] 261115 내가 모집한 일 (E-10)
        "PUMASI_APPLY": "pumasi_apply",
        "PUMASI_CANCEL": "pumasi_cancel",  # [AI 수정] 260928
        "PUMASI_RESULT_REPORT": "pumasi_result_report",  # [AI 추가] 261012
    }
)
builder.add_edge("pumasi_result_report", END)  # [AI 추가] 261012

# 품앗이 지원
builder.add_conditional_edges(  # 지원 의사를 밝힘
    "pumasi_apply",
    route_after_pumasi_apply,
    {
        "selected": "select_pumasi_apply",
        "end": END
    }
)
builder.add_edge("select_pumasi_apply", "check_pumasi_apply_conflict")  # 품앗이 선택에서 충돌이 있는지 확인
builder.add_conditional_edges(
    "check_pumasi_apply_conflict",
    is_conflict_pumasi,
    {
        "normal": "confirm_pumasi_apply",  # 충돌이 없으면 -> 그냥 확정할지 말지
        "conflict": "handle_pumasi_apply_conflict"  # 충돌이 있으면 -> 교체할지 말지
    }
)
builder.add_conditional_edges(  # 확인 질문을 보여준 뒤 사용자 응답 대기
    "confirm_pumasi_apply",
    route_after_confirm_pumasi_apply,
    {
        "confirm": "connect_backend_pumasi_apply",
        "reject": END,
        "wait": END
    }
)
builder.add_edge("connect_backend_pumasi_apply", END)
builder.add_conditional_edges(  # 확인 질문을 보여준 뒤 사용자 응답 대기
    "handle_pumasi_apply_conflict",
    route_after_confirm_pumasi_apply_conflict,
    {
        "change": "connect_backend_pumasi_apply_conflict",
        "keep": "keep_pumasi_apply_conflict",
        "wait": END
    }
)
builder.add_edge("keep_pumasi_apply_conflict", END)
builder.add_edge("connect_backend_pumasi_apply_conflict", END)

# 품앗이 지원 취소 [AI 추가] 260928
builder.add_conditional_edges(  # 취소할 품앗이가 정해졌거나 확인 답이 왔으면 check_cancel, 아니면 (목록 표시 등) 종료
    "pumasi_cancel",
    route_after_pumasi_cancel,
    {
        "check": "check_cancel",
        "end": END
    }
)
builder.add_conditional_edges(  # 확인 질문을 보여준 뒤 사용자 응답 대기
    "check_cancel",
    route_after_check_cancel,
    {
        "confirm": "connect_backend_pumasi_cancel",
        "reject": END,
        "wait": END
    }
)
builder.add_edge("connect_backend_pumasi_cancel", END)

# 품앗이 요청 등록
# builder.add_edge("pumasi_request", "check_request")  # 조건부 엣지로 변경 예정
builder.add_conditional_edges(
    "pumasi_request",
    route_after_pumasi_request,
    {
        "check": "check_request",
        "confirm": "confirm_pumasi_request",
        # [백엔드 수정] 비회원의 모집 요청은 안내 문구로 바로 종료 (다음 노드가 응답을 덮어쓰지 않도록)
        "end": END,
    }
)
builder.add_conditional_edges(
    "check_request",
    check_request_required_fields,
    {
        "enough": "confirm_pumasi_request",
        "missing": "pumasi_request_missing"
    }
)
builder.add_edge("pumasi_request_missing",  END)
builder.add_conditional_edges(
    "confirm_pumasi_request",
    route_confirm_pumasi_request,
    {
        "confirm": "connect_backend_pumasi_request",
        "reject": END,
        "wait": END
    }
)
builder.add_edge("connect_backend_pumasi_request", END)


# 대화 세션 종료 # #
builder.add_conditional_edges(
    "confirm_end_session",
    route_after_confirm_end_session,
    {
        "wait": END,  # "종료하시겠어요?" 출력 후 사용자 다음 입력 대기
        "exit": "end_session",  # 종료 노드로
        "continue": END,  # 종료 안하고 그냥 진행
    },
)
builder.add_edge("end_session", END)


# # # 그래프 완성 # # #
memory = MemorySaver()
app = builder.compile(checkpointer=memory)

print("AI 워크플로우가 생성되었습니다.")