
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import MemorySaver

from app.ai.state import AppState

from app.ai.nodes.supervisor import (
    route_input_mode,
    touch_router,
    route_after_touch,
    supervisor_node,
    route_after_supervisor,
    end_session_node,
)

from app.ai.nodes.community import (
    community_chat_node,
)

from app.ai.nodes.notice import (
    village_info_agent_node,
    route_village_info,
    browse_notices_node,
    question_notice_node,
)

from app.ai.nodes.market import (
    market_node,
    route_after_market,
    market_visit_node,
    market_cart_node,
    market_order_node,
    check_order_node,
    check_order_required_fields,
    route_after_market_order,
    confirm_market_node,
    confirm_market,
    connect_backend_market_node,
)

from app.ai.nodes.pumasi import (
    pumasi_node,
    route_after_pumasi,
    pumasi_list_node,
    pumasi_apply_node,
    route_after_pumasi_apply,
    select_pumasi_apply_node,
    check_pumasi_apply_conflict_node,
    is_conflict_pumasi,
    confirm_pumasi_apply_node,
    route_after_confirm_pumasi_apply,
    handle_pumasi_apply_conflict_node,
    route_after_confirm_pumasi_apply_conflict,
    keep_pumasi_apply_conflict_node,
    pumasi_request_node,
    route_after_pumasi_request,
    check_request_node,
    check_request_required_fields,
    confirm_pumasi_request_node,
    confirm_pumasi_request,
    pumasi_request_missing_node,
    connect_backend_pumasi_request_node,
    connect_backend_pumasi_apply,
    connect_backend_pumasi_apply_conflict,
)

from app.ai.services.pumasi_service import (
    fetch_my_pumasi_applications,
    fetch_pumasi_list,
    fetch_my_confirmed_pumasi_schedule,
    create_pumasi_request,
    cancel_existing_pumasi_application,
)


builder = StateGraph(AppState)


# =========================
# 노드 생성
# =========================

builder.add_node("touch_router", touch_router)
builder.add_node("supervisor", supervisor_node)


# =========================
# 마을 정보
# =========================

builder.add_node("village_info", village_info_agent_node)
builder.add_node("browse_notices", browse_notices_node)
builder.add_node("question_notice", question_notice_node)


# =========================
# 경로당 일상 대화
# =========================

builder.add_node("community_chat", community_chat_node)


# =========================
# 장터 구매
# =========================

builder.add_node("market", market_node)
builder.add_conditional_edges(
    "market",
    route_after_market,
    {
        "MARKET_VISIT": "market_visit",
        "MARKET_CART": "market_cart",
        "MARKET_PURCHASE": "market_order",
    },
)

builder.add_node("market_visit", market_visit_node)
builder.add_node("market_cart", market_cart_node)
builder.add_node("market_order", market_order_node)

builder.add_node("check_order", check_order_node)
builder.add_node("confirm_market", confirm_market_node)
builder.add_node("connect_backend_market", connect_backend_market_node)


builder.add_conditional_edges(
    "market_order",
    route_after_market_order,
    {
        "check": "check_order",
        "confirm": "confirm_market",
        "wait": END,
    },
)

builder.add_conditional_edges(
    "check_order",
    check_order_required_fields,
    {
        "missing": "market_order",
        "enough": "confirm_market",
    },
)

builder.add_conditional_edges(
    "confirm_market",
    confirm_market,
    {
        "confirm": "connect_backend_market",
        "reject": "market_order",
        "wait": END,
    },
)

builder.add_edge("connect_backend_market", END)
builder.add_edge("market_visit", END)
builder.add_edge("market_cart", END)


# =========================
# 품앗이
# =========================

builder.add_node("pumasi", pumasi_node)

# 품앗이 목록
builder.add_node("pumasi_list", pumasi_list_node)

# 품앗이 지원
builder.add_node("pumasi_apply", pumasi_apply_node)
builder.add_node("select_pumasi_apply", select_pumasi_apply_node)

# 지원 확정
builder.add_node(
    "confirm_pumasi_apply",
    confirm_pumasi_apply_node,
)

# 지원 정보 백엔드 전달
builder.add_node(
    "connect_backend_pumasi_apply",
    connect_backend_pumasi_apply,
)

# 품앗이 지원 충돌 확인
builder.add_node(
    "check_pumasi_apply_conflict",
    check_pumasi_apply_conflict_node,
)

# 충돌 처리
builder.add_node(
    "handle_pumasi_apply_conflict",
    handle_pumasi_apply_conflict_node,
)

builder.add_node(
    "keep_pumasi_apply_conflict",
    keep_pumasi_apply_conflict_node,
)

# 충돌 상황의 백엔드 전달
builder.add_node(
    "connect_backend_pumasi_apply_conflict",
    connect_backend_pumasi_apply_conflict,
)


# =========================
# 품앗이 요청 등록
# =========================

builder.add_node("pumasi_request", pumasi_request_node)
builder.add_node("check_request", check_request_node)

builder.add_node(
    "confirm_pumasi_request",
    confirm_pumasi_request_node,
)

builder.add_node(
    "pumasi_request_missing",
    pumasi_request_missing_node,
)

builder.add_node(
    "connect_backend_pumasi_request",
    connect_backend_pumasi_request_node,
)


# =========================
# 대화 세션 종료
# =========================

builder.add_node("end_session", end_session_node)


# =========================
# 그래프 시작점
# =========================

# 입력 방식에 따른 첫 번째 분기
builder.add_conditional_edges(
    START,
    route_input_mode,
    {
        "touch": "touch_router",
        "ai": "supervisor",
    },
)

# 터치 입력 이후 기능 분기
builder.add_conditional_edges(
    "touch_router",
    route_after_touch,
    {
        "village_info": "village_info",
        "market": "market",
        "pumasi": "pumasi",
        "other": "supervisor",
    },
)

# 음성·텍스트 입력 이후 기능 분기
builder.add_conditional_edges(
    "supervisor",
    route_after_supervisor,
    {
        "village_info": "village_info",
        "market": "market",
        "pumasi": "pumasi",
        "exit": "end_session",
        "other": "community_chat",
    },
)


builder.add_conditional_edges(
    "village_info",
    route_village_info,
    {
        "NOTICE_BROWSE": "browse_notices",
        "NOTICE_QUESTION": "question_notice",
    },
)


# =========================
# 그래프 완성
# =========================

memory = MemorySaver()

graph = builder.compile(
    checkpointer=memory,
)

app = graph

print("AI 워크플로우가 생성되었습니다.")