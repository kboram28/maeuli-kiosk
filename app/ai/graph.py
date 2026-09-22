from langgraph.graph import StateGraph, START, END

from app.ai.state import AppState

from app.ai.nodes.supervisor import (
    supervisor_node,
    touch_router,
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
)
from app.ai.services.pumasi_service import (
    connect_backend_pumasi_apply,
    connect_backend_pumasi_apply_conflict,
)


builder = StateGraph(AppState)

# # # 노드 생성 # # #
builder.add_node("touch_router", touch_router)
builder.add_node("supervisor", supervisor_node)


# # 마을 정보 # #
builder.add_node("village_info", village_info_agent_node)
builder.add_node("browse_notices", browse_notices_node)
builder.add_node("question_notice", question_notice_node)


# # 경로당 일상 대화 # #
builder.add_node("community_chat", community_chat_node)


# # 장터 구매 # #
builder.add_node("market", market_node)

# 방문 장터 조회
builder.add_node("market_visit", market_visit_node)

# 장터 장바구니
builder.add_node("market_cart", market_cart_node)

# 장터 구매
builder.add_node("market_order", market_order_node)
builder.add_node("check_order", check_order_node)
builder.add_node("confirm_market", confirm_market_node)
builder.add_node("connect_backend_market", connect_backend_market_node)


# # 품앗이 # #
builder.add_node("pumasi", pumasi_node)

# 품앗이 목록
builder.add_node("pumasi_list", pumasi_list_node)

# 품앗이 지원하기
builder.add_node("pumasi_apply", pumasi_apply_node)  # 지원 페이지

builder.add_node("select_pumasi_apply", select_pumasi_apply_node)  # 품앗이 선택 기능
builder.add_node("confirm_pumasi_apply", confirm_pumasi_apply_node)  # (충돌 X) 지원한 품앗이 확정
builder.add_node("connect_backend_pumasi_apply", connect_backend_pumasi_apply)  # 지원 정보 백엔드에 전달

builder.add_node("check_pumasi_apply_conflict", check_pumasi_apply_conflict_node)  # 품앗이 선택 기능
builder.add_node("handle_pumasi_apply_conflict", handle_pumasi_apply_conflict_node)  # 품앗이 지원 충돌 시 처리
builder.add_node("keep_pumasi_apply_conflict", keep_pumasi_apply_conflict_node)
builder.add_node("connect_backend_pumasi_apply_conflict", connect_backend_pumasi_apply_conflict)  # 지금 걸로 교체하면 백엔드로 정보 전달

# 품앗이 요청 등록
builder.add_node("pumasi_request", pumasi_request_node)
builder.add_node("check_request", check_request_node)
builder.add_node("confirm_pumasi_request", confirm_pumasi_request_node)
builder.add_node("pumasi_request_missing", pumasi_request_missing_node)
builder.add_node("connect_backend_pumasi_request", connect_backend_pumasi_request_node)


# # 대화 세션 종료 # #
builder.add_node("end_session", end_session_node)


# # 그래프 완성 # #
memory = MemorySaver()
app = builder.compile(checkpointer=memory)

print("AI 워크플로우가 생성되었습니다.")