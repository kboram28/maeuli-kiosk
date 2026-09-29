from app.ai.state import AppState
from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.ai.llm import model
from app.ai.services.market_service import (
    fetch_market_product_list, 
    save_market_cart_item, 
    fetch_market_visit_list, 
    fetch_market_cart,
    submit_market_request,
    fetch_my_market_requests,
    cancel_market_request_item,  # 장터 주문 취소 [AI 추가] 260929
)
from app.ai.services.list_filter import compact  # 목록 검색 공통 도구 [AI 추가] 260929


# [AI 추가] 260926
def _unit_of(product: dict | None) -> str:
    # 수량 단위는 포장 단위(spec_package: 판·팩·포대·병 등)를 쓴다.
    # spec_count 는 포장 안의 개수(예: 계란 "30구")라서 단위로 쓰지 않는다.
    package = (product or {}).get("spec_package")
    if isinstance(package, str) and package.strip():
        return package.strip()
    return "개"  # 값이 없으면 "개".

# # 장터 라우팅 # #
class MarketDecision(BaseModel):  # [AI 수정] 260929
    intent: Literal["MARKET_PURCHASE", "MARKET_VISIT", "MARKET_CART", "MARKET_HISTORY", "MARKET_CANCEL"]  # 장터 구매, 방문온 장터, 장바구니, 주문 내역, 주문 취소

market_router_model = model.with_structured_output(MarketDecision)

# [AI 수정] 260929
MARKET_SYSTEM = """
너는 이동장터 요청을 분류하는 에이전트다.

사용자의 요청을 다음 중 하나로 분류하라.

- MARKET_PURCHASE: 물건 주문, 구매, 수량 변경, 장보기 요청,
  파는 상품을 찾거나 추려 보는 요청 (예: "라면 있어?", "세제 종류만 보여줘")
- MARKET_VISIT: 이동장터 방문 일정, 방문 날짜, 방문 시간 등 문의
- MARKET_CART: 주문 요청한 물품에 대한 장바구니
- MARKET_HISTORY: 이미 신청한 주문 내역 확인 (예: 내가 뭐 주문했지, 주문 내역 알려줘)
- MARKET_CANCEL: 이미 신청한 주문 중 물건을 취소 (예: 계란 주문한 거 취소해줘, 시킨 거 하나 빼줘, 주문 취소할래)
"""

# # 장터 에이전트 # #
def market_node(state: AppState):
    text = state.get("user_message", "").strip()
    phase = state.get("market_order_phase")
    
    # 주문 취소 진행 중: 취소할 물건을 고르는 단계 ("계란" 같은 답이 구매로 가지 않도록 가장 먼저 본다) [AI 추가] 260929
    if state.get("action") == "MARKET_CANCEL_LIST":
        return {
            "market_intent": "MARKET_CANCEL",
            "active_flow": "market"
        }

    # 주문 취소 진행 중: "정말 취소할까요?" 에 대한 답 [AI 추가] 260929
    if state.get("action") == "market_cancel_confirm":
        decision = market_cancel_confirm_model.invoke([
            {"role": "system", "content": MARKET_CANCEL_CONFIRM_SYSTEM},
            {"role": "user", "content": text}
        ])

        return {
            "market_intent": "MARKET_CANCEL",
            "market_cancel_confirm": decision.decision,
            "active_flow": "market"
        }

    decision = market_router_model.invoke([
        {
            "role": "system",
            "content": MARKET_SYSTEM
        },
        {
            "role": "user",
            "content": f"""
현재 주문 진행 상태: {phase or "없음"}

사용자 발화:
{text}

판단 규칙:
- 상품 주문, 수량 입력, 주문 확인에 대한 응답은 MARKET_PURCHASE
- 장바구니 확인, 장바구니 보여줘, 담은 물건 확인은 MARKET_CART
- 주문 내역, 주문한 물건 확인, 내가 뭐 시켰는지 묻는 발화는 (내 신청내역 확인) MARKET_HISTORY
- 장터 방문 일정 문의는 MARKET_VISIT
- 이미 주문한 물건을 취소하거나 빼 달라는 발화는 MARKET_CANCEL
- 단, 현재 주문 진행 상태가 confirming 일 때 "취소해", "안 살래"는 지금 확인 중인 주문을 하지 않겠다는 답이므로 MARKET_PURCHASE
- 주문 진행 중이라도 사용자가 장바구니나 방문 일정을 명확하게 요청하면 해당 기능으로 전환한다.
- "그렇게 하자", "이대로 해", "응", "2개"처럼 현재 주문 문맥에 의존하는 발화는 MARKET_PURCHASE로 판단한다.
"""
        }
    ])

    # [AI 추가] 260929
    # 구매가 아닌 기능(취소·내역·장바구니·방문 일정)을 잠시 쓰러 가도 담아 둔 물건은 남긴다.
    if decision.intent != "MARKET_PURCHASE":
        return {
            **pause_market_order(state),
            "market_intent": decision.intent,
            "active_flow": "market"
        }

    return {
        "market_intent": decision.intent,
        "active_flow": "market"
    }

def pause_market_order(state: AppState) -> dict:  # [AI 추가] 260929
    """주문하다가 잠시 다른 기능을 쓰러 갈 때 부른다.
    담아 둔 물건(market_order_state)은 그대로 두고, "주문하시겠어요?" 확인 단계만 담는 단계로 되돌린다.
    확인 단계를 남겨 두면 다른 질문에 한 "응"이 예전 주문을 확정해 버리기 때문이다.
    돌아와서 "응"이라고 하면 담아 둔 물건으로 확인 질문을 다시 한다."""
    if state.get("market_order_phase") is None:
        return {}

    items = (state.get("market_order_state") or {}).get("items") or []
    if not items:  # 담은 물건이 없으면 주문을 처음부터 다시 시작한다
        return {"market_order_phase": None, "market_confirm": None}

    return {"market_order_phase": "collecting", "market_confirm": None}

def route_after_market(state: AppState):  # MARKET_PURCHASE, MARKET_VISIT, MARKET_CART
    return state.get("market_intent")


# # 구매 # #
class MarketOrderItem(BaseModel):  # 주문 정보 추출 모델
    product: str
    quantity: Optional[int] = None

class MarketOrderInfo(BaseModel):
    # items: list[MarketOrderItem] = []
    items: list[MarketOrderItem] = Field(default_factory=list)
    wants_search: bool = False  # True: 주문이 아니라 상품을 찾거나 목록을 추려 달라는 말 [AI 추가] 260929

market_order_model = model.with_structured_output(MarketOrderInfo)

# 상품 검색 [AI 추가] 260929
class MarketProductFilter(BaseModel):
    keywords: list[str] = Field(default_factory=list)  # 하나라도 상품 이름에 들어가면 보여준다

market_product_filter_model = model.with_structured_output(MarketProductFilter)

# "라면 있어?", "세제 종류만 보여줘", "생활용품만" 처럼 말하면 상품 목록을 추려서 보여준다.
MARKET_PRODUCT_FILTER_SYSTEM = """
너는 사용자가 이동장터 상품 목록에서 어떤 상품을 찾는지 추출한다.

- keywords: 찾는 상품을 가리키는 짧은 단어. 상품 이름에 들어갈 만한 말로 뽑는다.
  "라면 있어?" -> ["라면"], "세제 종류 보여줘" -> ["세제"], "두부랑 계란 있나" -> ["두부", "계란"]
  여러 개를 말하면 모두 넣는다. (하나라도 맞으면 보여준다)
- "생활용품", "반찬거리", "마실 것"처럼 묶어서 말하면
  함께 주는 [파는 상품] 이름 중 거기에 해당하는 상품 이름을 모두 keywords 로 쓴다.

"장터", "상품", "물건", "목록", "보여줘", "주문", "뭐 있어", "종류" 같은 말은 keywords 가 아니다.
찾는 상품을 말하지 않았으면 비워 둔다.
"""

def extract_market_product_filter(text: str, products: list[dict]) -> MarketProductFilter:
    names = ", ".join(p.get("product_name", "") for p in products)
    found = market_product_filter_model.invoke([
        {"role": "system", "content": MARKET_PRODUCT_FILTER_SYSTEM},
        {"role": "user", "content": f"[파는 상품]\n{names}\n\n사용자 발화: {text}"},
    ])
    found.keywords = [k.strip() for k in found.keywords if k and k.strip()]
    return found

def matches_market_product_filter(product: dict, f: MarketProductFilter) -> bool:
    text = compact(product.get("product_name")) + compact(product.get("category")) + compact(product.get("spec_note"))
    return any(compact(keyword) in text for keyword in f.keywords)

def _product_line(i: int, product: dict) -> str:
    specs = [
        product.get("spec_capacity"),
        product.get("spec_package"),
        product.get("spec_count"),
        product.get("spec_note")
    ]

    spec_text = " / ".join(
        str(value)
        for value in specs
        if value
    )

    return (
        f'{i}. {product["product_name"]}'
        f' - {spec_text}'
        f' / 약 {product["price_hint"]:,}원'
    )

def search_market_products(state: AppState, products: list[dict], text: str) -> dict | None:
    # 상품 검색어가 있으면 추린 목록을 보여주는 응답을, 없으면 None 을 돌려준다.
    list_filter = extract_market_product_filter(text, products)
    if not list_filter.keywords:
        return None

    found = [p for p in products if matches_market_product_filter(p, list_filter)]
    condition = "·".join(list_filter.keywords)
    is_member = bool(state.get("member_id"))

    if not found:
        return {
            "response": f"'{condition}'에 맞는 상품이 없어요.\n다른 상품을 말씀해 주세요.",
            "action": "OPEN_MARKET_PRODUCT_LIST",
            "market_product_list": [],
        }

    lines = [f"'{condition}'에 맞는 상품이에요."]
    lines.extend(_product_line(i, product) for i, product in enumerate(found, 1))
    lines.append("어떤 상품을 주문하시겠어요?" if is_member else "주문은 본인 확인을 하신 뒤에 할 수 있어요.")

    return {
        "response": "\n".join(lines),
        "action": "OPEN_MARKET_PRODUCT_LIST",
        "market_product_list": found,
    }

# [AI 수정] 260929
MARKET_ORDER_SYSTEM = """
너는 이동장터 상품 주문 정보를 추출하는 에이전트다.

사용자의 발화에서 주문하려는 상품들을 모두 추출하라.

각 상품마다 다음 정보를 추출한다.
- product: 상품명
- quantity: 주문 수량

사용자가 여러 상품을 말하면 items에 모두 넣는다.

예:
"계란 한 판이랑 라면 한 묶음"
→
items = [
    {"product": "계란", "quantity": 1},
    {"product": "봉지라면", "quantity": 1}
]

사용자가 상품만 말하고 수량을 말하지 않은 경우에는
임의로 추측하지 않는다.

사용자가 번호("2번 두 개", "첫 번째 거")로 말하면
번호를 붙여 보여준 상품에서 그 번호의 상품 이름을 product 로 쓴다.

사용자가 주문하려는 게 아니라 상품을 찾거나 목록을 추려 보고 싶어 하면
("세제만 보여줘", "라면 종류 뭐 있어?", "마실 거 있나?")
items 는 비우고 wants_search=true 로 한다.
"""

def market_order_node(state: AppState):  # 상품 주문 노드
    text = state.get("user_message", "").strip()
    phase = state.get("market_order_phase")

    session_token = state.get("session_token")

    if phase == "confirming":
        return {}

    # 최초 진입
    if phase is None:
        products = fetch_market_product_list(session_token)

        if isinstance(products, dict) and products.get("success") is False:
            return {
                "action": "MARKET_SERVICE_ERROR",
                "response": products.get(
                    "user_message",
                    "장터 상품 정보를 불러오지 못했어요."
                )
            }
            # [백엔드 수정] 위 return 딕셔너리의 닫는 괄호(})가 빠져 문법 오류(서버 기동 불가)였음 -> 추가

        if not products:
            return {
                "response": "현재 주문 가능한 상품이 없어요.",
                "action": "OPEN_MARKET_PRODUCT_LIST",
                "active_flow": "market"
            }

        # 찾는 상품을 말했으면 ("라면 있어?") 추린 목록으로 시작한다 [AI 추가] 260929
        searched = search_market_products(state, products, text)

        if searched:
            lines = [searched["response"]]
            shown = searched["market_product_list"]
        else:
            lines = ["현재 주문 가능한 상품이에요."]
            lines.extend(_product_line(i, product) for i, product in enumerate(products, 1))  # [AI 수정] 260929
            shown = products

        # [백엔드 수정] 비회원(본인 확인 전)은 상품만 볼 수 있고 주문(장바구니)은 회원 전용이다.
        # 주문 대화를 끝까지 진행한 뒤 실패하지 않도록 시작 단계에서 안내하고 주문 흐름을 열지 않는다.
        if not state.get("member_id"):
            if not searched:  # 검색 결과에는 이미 안내 문장이 들어 있다 [AI 수정] 260929
                lines.append("주문은 본인 확인을 하신 뒤에 할 수 있어요.")

            return {
                "response": "\n".join(lines),
                "action": "OPEN_MARKET_PRODUCT_LIST",
                "active_flow": None,
                "market_product_list": shown,
            }

        if not searched:  # [AI 수정] 260929
            lines.append("어떤 상품을 주문하시겠어요?")

        return {
            "response": "\n".join(lines),
            "action": "OPEN_MARKET_PRODUCT_LIST",
            "active_flow": "market",
            "market_order_phase": "awaiting_product",
            "market_order_state": {"items": []},
            "market_product_list": shown,  # [AI 추가] 260929
        }

    # collecting 단계
    if phase == "awaiting_product":
        phase = "collecting"

    current_order = state.get("market_order_state", {}) or {"items": []}

    # 화면에 번호를 붙여 보여준 상품 ("2번 두 개" 를 알아듣기 위해) [AI 추가] 260929
    shown_text = "\n".join(
        f'{i}번: {p.get("product_name", "")}'
        for i, p in enumerate(state.get("market_product_list") or [], 1)
    ) or "(없음)"

    result = market_order_model.invoke([
        {"role": "system", "content": MARKET_ORDER_SYSTEM},
        {
            "role": "user",
            "content": f"""
현재 주문정보:
{current_order}

사용자에게 번호를 붙여 보여준 상품:
{shown_text}

사용자 발화:
{text}
"""  # [AI 수정] 260929
        }
    ])

    # 주문이 아니라 상품을 찾는 말이면 ("세제만 보여줘") 담아 둔 주문은 그대로 두고 목록을 추려 보여준다 [AI 추가] 260929
    if result.wants_search:
        products = fetch_market_product_list(session_token)
        searched = search_market_products(state, products, text) if isinstance(products, list) else None

        if searched:
            return {
                **searched,
                "market_order_phase": "awaiting_product",
            }

    updated_items = current_order.get("items", []).copy()

    # 새로 추출된 상품을 합침
    for new_item in result.items:
        existing = next(
            (
                item for item in updated_items
                if item["product"] == new_item.product
            ),
            None
        )

        if existing:
            if new_item.quantity is not None:
                existing["quantity"] = new_item.quantity
        else:
            updated_items.append({
                "product": new_item.product,
                "quantity": new_item.quantity,
            })

    return {
        "market_order_state": {
            "items": updated_items
        },
        "market_order_phase": "collecting",
        "action": None,
        "response": "",
    }

# 주문 정보 확인
def check_order_node(state: AppState):  # 주문정보가 다 모였는지 검증하는 노드
    order = state.get("market_order_state", {})
    items = order.get("items", [])

    if not items:
        return {
            "market_missing_fields": ["items"],
            "response": "어떤 상품을 주문하시겠어요?",
            "action": "market_order_missing_info",
            "market_order_phase": "collecting",
        }

    missing_items = [
        item["product"]
        for item in items
        if not item.get("quantity")
    ]

    if missing_items:
        names = ", ".join(missing_items)

        return {
            "market_missing_fields": ["quantity"],
            "response": f"{names}은 몇 개 주문하시겠어요?",
            "action": "market_order_missing_info",
            "market_order_phase": "collecting",
        }

    return {
        "market_missing_fields": []
    }

def check_order_required_fields(state: AppState):  # 라우팅 함수: 정보가 충분한지 불충분한지 결정
    missing_fields = state.get("market_missing_fields", [])

    if missing_fields:
        return "missing"

    return "enough"

def route_after_market_order(state: AppState):  # 라우팅 함수
    phase = state.get("market_order_phase")

    if phase == "confirming":
        return "confirm"
    
    # 최초 구매 진입 → 상품 목록만 보여주고 사용자 선택을 기다림
    if phase == "awaiting_product":
        return "wait"
    
    # 사용자가 상품/수량을 입력한 뒤에는 주문정보 검증
    if phase == "collecting":
        return "check"

    return "wait"

# 주문 확정
class MarketConfirmDecision(BaseModel):
    decision: Literal["confirm", "modify", "reject", "search"]  # [AI 수정] 260929 search 추가

market_confirm_model = model.with_structured_output(
    MarketConfirmDecision
)

# [AI 수정] 260927
MARKET_CONFIRM_SYSTEM = """
너는 이동장터 주문 최종 확인 응답을 분류한다.

- confirm:
  현재 주문 내용을 그대로 확정
  예: 네, 응, 그래, 그렇게 해, 주문해줘, 확정해줘

- modify:
  상품이나 수량을 변경
  예: 3개로 바꿔줘, 1개로 줄여줘, 사과 말고 배로 해줘/바꿔줘

- reject:
  주문 자체를 취소
  예: 안 할래, 안 살래, 취소해줘

- search:
  주문을 확정하는 말이 아니라, 파는 상품을 찾거나 다른 상품이 있는지 묻는 말  [AI 추가] 260929
  예: 마실 거 있나?, 세제 종류도 보여줘, 라면도 있어?

주문해 달라는 뜻이 분명할 때만 confirm 이다. 물어보는 말은 confirm 이 아니다.
"""

def confirm_market_node(state: AppState):
    phase = state.get("market_order_phase")
    order = state.get("market_order_state", {})
    items = order.get("items", [])

    session_token = state.get("session_token")

    # 아직 확인 질문을 하지 않은 상태
    if phase != "confirming":
        lines = ["다음 상품을 주문하시겠어요?"]
        total_price = 0

        products = fetch_market_product_list(session_token)

        if isinstance(products, dict) and products.get("success") is False:
            return {
                "action": "MARKET_SERVICE_ERROR",
                "response": products.get(
                    "user_message",
                    "장터 상품 정보를 불러오지 못했어요."
                )
            }

        for item in items:
            product_name = item["product"]
            quantity = item["quantity"]

            product = next(
                (
                    p for p in products
                    if p.get("product_name") == product_name
                ),
                None
            )

            if product:
                unit_price = product.get("price_hint", 0)
                subtotal = unit_price * quantity
                total_price += subtotal

                lines.append(
                    f"- {product_name} {quantity}{_unit_of(product)} "  # [AI 수정] 260926
                    f"(약 {subtotal:,}원)"
                )
            else:
                lines.append(
                    f"- {product_name} {quantity}{_unit_of(product)}"  # [AI 수정] 260926
                )

        if total_price:
            lines.append(f"예상 합계는 약 {total_price:,}원이에요.")

        lines.append(
            "그대로 주문하시려면 '그래'라고 말씀하시고, "
            "바꾸실 내용이 있으면 말씀해 주세요."
        )

        return {
            "response": "\n".join(lines),
            "action": "market_confirm",
            "market_order_phase": "confirming",
            "market_confirm": None,
        }

    # 확인 응답 분류
    text = state.get("user_message", "").strip()

    result = market_confirm_model.invoke([
        {
            "role": "system",
            "content": MARKET_CONFIRM_SYSTEM
        },
        {
            "role": "user",
            "content": text
        }
    ])

    # 확인 질문 중에 상품을 찾으면 주문은 확정하지 않고, 담아 둔 품목은 둔 채 추린 목록을 보여준다 [AI 추가] 260929
    if result.decision == "search":
        products = fetch_market_product_list(session_token)
        searched = search_market_products(state, products, text) if isinstance(products, list) else None

        return {
            **(searched or {
                "response": "찾으시는 상품을 말씀해 주세요.",
                "action": "OPEN_MARKET_PRODUCT_LIST",
            }),
            "market_order_phase": "awaiting_product",  # 다음 말에서 상품을 더 담고 다시 확인한다
            "market_confirm": None,
        }

    return {
        "market_confirm": result.decision
    }

def confirm_market(state: AppState):  # 라우팅 함수: 사용자가 주문 내용을 최종 확정할지 말지 결정
    # 최종 승인: connect_backend 노드로
    # 수정/거절: market_order 노드로 복귀
    decision = state.get("market_confirm")
    print("사용자 최종 검토 (이동장터 공동 주문)")

    if decision == "confirm":
        return "confirm"

    if decision in ["reject", "modify"]:
        return "reject"

    return "wait"

def connect_backend_market_node(state: AppState):
    order = state.get("market_order_state", {})
    items = order.get("items", [])

    member_id = state.get("member_id")
    visit_id = state.get("visit_id")

    session_token = state.get("session_token")

    products = fetch_market_product_list(session_token)

    if isinstance(products, dict) and products.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": products.get(
                "user_message",
                "장터 상품 정보를 불러오지 못했어요."
            )
        }

    saved_items = []
    cart_id = None

    if not member_id:  # if not member_id or not visit_id:
        # [백엔드 수정] 비회원이면 원인을 알 수 있게 안내 (회원 전용 기능)
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": "주문은 본인 확인을 하신 뒤에 할 수 있어요."
        }
    
    if not items:
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": "주문할 상품 정보를 확인할 수 없어요."
        }
    
    for item in items:
        product_name = item["product"]
        quantity = item["quantity"]

        product = next(
            (
                p for p in products
                if p.get("product_name") == product_name
            ),
            None
        )

        if product is None:
            return {
                "action": "MARKET_ORDER_FAILED",
                "response": (
                    f"{product_name}은 현재 등록된 상품 목록에서 "
                    "찾을 수 없어요."
                )
            }

        result = save_market_cart_item(
            member_id=member_id,
            visit_id=visit_id,
            product=product,
            quantity=quantity,
            session_token=session_token
        )

        # [AI 수정] 260925
        if result.get("success") is False:
            return {
                "action": "MARKET_CART_SAVE_FAILED",
                "response": result.get(
                    "user_message",
                    "장바구니 저장에 실패했어요."
                ),
            }

        cart_id = result.get("cart_id") or cart_id

        saved_items.append(
            f"{product_name} {quantity}{_unit_of(product)}"  # [AI 수정] 260926
        )

    # [AI 추가] 260927 확인 질문에 "응"이라고 답했으므로 담은 장바구니를 바로 주문으로 확정한다
    if not cart_id:
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": (
                ", ".join(saved_items)
                + "를 장바구니에 담았지만 주문 확정은 하지 못했어요. "
                "잠시 후 다시 시도해 주세요."
            ),
            "market_order_phase": None,
            "market_order_state": {},
            "market_confirm": None,
        }

    request = submit_market_request(
        cart_id=cart_id,
        session_token=session_token,
    )

    if request.get("success") is False:
        # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다 (예: 주문 마감이 지난 경우)
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": request.get(
                "user_message",
                "주문을 확정하지 못했어요."
            ),
            "market_order_phase": None,
            "market_order_state": {},
            "market_confirm": None,
        }

    # 장바구니에 전에 담아 둔 물건도 함께 주문되므로 응답의 items 로 안내한다.
    # 응답의 package_unit 은 규격을 합친 문자열이라 단위는 상품 목록의 spec_package 로 찾는다.
    ordered_items = []
    for ordered in request.get("items") or []:
        if ordered.get("status", {}).get("code") in ("CANCELLED", "OUT_OF_STOCK"):
            continue

        name = ordered.get("product_name") or ordered.get("requested_name") or "상품"
        product = next(
            (p for p in products if p.get("product_name") == ordered.get("product_name")),
            None
        )
        ordered_items.append(f"{name} {ordered.get('quantity', 0)}{_unit_of(product)}")

    lines = [", ".join(ordered_items or saved_items) + " 주문했어요."]

    total_amount = (request.get("expected_total") or {}).get("amount")
    if total_amount:
        lines.append(f"예상 합계는 약 {total_amount:,}원이에요.")
    lines.append("가격은 조금 달라질 수 있어요.")

    return {
        "action": "MARKET_REQUEST_SUBMITTED",
        "response": " ".join(lines),
        "market_order_phase": None,
        "market_order_state": {},
        "market_confirm": None,
    }


# # 장터 방문 리스트 # #
def market_visit_node(state: AppState):  # 방문 장터 확인 노드
    session_token = state.get("session_token")
    markets = fetch_market_visit_list(session_token)

    if isinstance(markets, dict) and markets.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": markets.get(
                "user_message",
                "이동장터 일정을 불러오지 못했어요."
            )
        }

    if not markets:
        return {
            "market_visit_list": [],
            "action": "OPEN_MARKET_VISIT_LIST",
            "response": "현재 예정된 이동장터 방문 일정이 없어요."
        }

    lines = ["예정된 이동장터 방문 일정이에요."]

    for i, market in enumerate(markets, 1):
        lines.append(
            f'{i}. {market["mart_id"]} - '  # 장터 이름이 떠야 함
            f'{market["visit_date"]} '
            f'{market["arrival_time_text"]}, '
        )

    lines.append("궁금한 장터가 있으면 말씀해 주세요.")

    return {
        "market_visit_list": markets,
        "action": "OPEN_MARKET_VISIT_LIST",
        "response": "\n".join(lines)
    }


# # 장터 장바구니 조회 # #
def market_cart_node(state: AppState):
    member_id = state.get("member_id")
    session_token = state.get("session_token")

    cart_data = fetch_market_cart(
        member_id=member_id,
        session_token=session_token,
    )

    if isinstance(cart_data, dict) and cart_data.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": cart_data.get(
                "user_message",
                "장바구니를 불러오지 못했어요."
            )
        }

    if not cart_data:
        return {
            "action": "MARKET_CART_EMPTY",
            "response": "현재 장바구니에 담긴 상품이 없어요."
        }

    cart_items = cart_data["items"]

    if not cart_items:
        return {
            "action": "MARKET_CART_EMPTY",
            "response": "현재 장바구니에 담긴 상품이 없어요."
        }

    lines = []
    total_cart_price = 0

    products = fetch_market_product_list(session_token)

    if isinstance(products, dict) and products.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": products.get(
                "user_message",
                "장터 상품 정보를 불러오지 못했어요."
            )
        }

    for i, item in enumerate(cart_items, start=1):
        product = next(
            (
                p for p in products
                if p.get("product_id") == item.get("product_id")
            ),
            None
        )

        quantity = item.get("quantity", 0)

        if product:
            product_name = product.get("product_name", "상품")
            unit_price = product.get("price_hint", 0)
            item_total = unit_price * quantity

            total_cart_price += item_total

            lines.append(
                f"{i}. {product_name} - {quantity}{_unit_of(product)} "  # [AI 수정] 260926
                f"/ 약 {item_total:,}원"
            )
        else:
            product_name = item.get("requested_name", "상품")

            # 장바구니 항목에 상품 정보가 함께 온 경우 그 포장 단위를 쓴다
            lines.append(
                f"{i}. {product_name} - {quantity}{_unit_of(item.get('product') or item)}"  # [AI 수정] 260926
            )

    response = (
        "현재 장바구니에 담긴 상품이에요.\n"
        + "\n".join(lines)
        + f"\n예상 합계는 약 {total_cart_price:,}원이에요."
    )

    return {
        "action": "OPEN_MARKET_CART",
        "response": response
    }


# [AI 추가] 260927
# # 장터 주문 내역 조회 # #
def _visit_date_text(visit_date) -> str:
    # "2026-09-22" → "9월 22일"
    try:
        _, month, day = str(visit_date).split("-")
        return f"{int(month)}월 {int(day)}일"
    except ValueError:
        return "방문일 미정"

def market_history_node(state: AppState):
    session_token = state.get("session_token")

    if not state.get("member_id"):
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": "주문 내역은 본인 확인을 하신 뒤에 볼 수 있어요."
        }

    data = fetch_my_market_requests(session_token)

    if data.get("success") is False:
        # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": data.get(
                "user_message",
                "주문 내역을 불러오지 못했어요."
            )
        }

    visits = [v for v in data.get("visits") or [] if v.get("items")]

    if not visits:
        return {
            "action": "MARKET_HISTORY_EMPTY",
            "response": "아직 장터에 주문하신 내역이 없어요."
        }

    # 단위(판·팩 등)는 상품 목록의 spec_package 로 찾는다. 못 불러오면 "개"로 읽는다.
    products = fetch_market_product_list(session_token)
    if not isinstance(products, list):
        products = []

    lines = ["장터 주문 내역이에요."]

    for visit in visits:
        header = _visit_date_text(visit.get("visit_date")) + " 방문"
        details = [
            x for x in [
                visit.get("mart_name"),
                (visit.get("status") or {}).get("label"),  # 예: 요청 받는 중, 요청 마감
            ]
            if x
        ]
        if details:
            header += f" ({', '.join(details)})"
        lines.append(header)

        # 취소·품절(품절은 요청 취소로 처리됨) 품목은 산 것처럼 들리지 않게 목록에서 뺀다
        live_items = [
            item for item in visit["items"]
            if (item.get("status") or {}).get("code") not in ("CANCELLED", "OUT_OF_STOCK")
        ]
        cancelled_count = len(visit["items"]) - len(live_items)

        if not live_items:
            lines.append("이 날 주문한 물건은 모두 취소되었어요.")
            continue

        for item in live_items:
            name = item.get("product_name") or item.get("requested_name") or "상품"
            product = next(
                (p for p in products if p.get("product_name") == item.get("product_name")),
                None
            )
            label = (item.get("status") or {}).get("label")
            line = f"- {name} {item.get('quantity', 0)}{_unit_of(product)}"
            if label:
                line += f" ({label})"
            if item.get("mart_note"):
                line += f" - 마트 메모: {item['mart_note']}"
            lines.append(line)

        if cancelled_count:
            lines.append(f"취소되거나 품절된 {cancelled_count}개 품목은 빼고 알려 드렸어요.")

        # 취소·품절 품목은 백엔드가 합계에서 이미 뺐다
        expected_total = visit.get("expected_total") or {}
        total_amount = expected_total.get("amount")
        if total_amount:
            lines.append(f"예상 합계는 약 {total_amount:,}원이에요.")

        # 단가를 모르는 품목은 합계에 들어가지 않으므로 알려 준다
        excluded = expected_total.get("excluded_item_count") or 0
        if excluded:
            lines.append(f"가격을 모르는 {excluded}개 품목은 합계에서 뺐어요.")

    return {
        "action": "OPEN_MARKET_HISTORY",
        "response": "\n".join(lines)
    }


# # 구매 취소 # # [AI 추가] 260929
# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "주문한 거 취소할래" -> market_cancel (취소할 수 있는 주문 품목 목록 표시, action=MARKET_CANCEL_LIST)
# 2턴: "계란" / "첫 번째" -> market_cancel (선택) -> check_market_cancel (정말 취소할지 질문, action=market_cancel_confirm)
# 3턴: "응" / "아니" -> market_node 에서 confirm/reject 분류 -> market_cancel -> check_market_cancel
#       -> confirm: connect_backend_market_cancel / reject: 취소하지 않고 끝
# 1턴에서 이미 물건을 말했으면 ("계란 주문한 거 취소해줘") 목록 없이 바로 확인 질문으로 간다.
class MarketCancelSelectDecision(BaseModel):
    item_id: Optional[str] = None  # 목록에서 지목한 주문 품목의 ID. 못 찾으면 None
    stop: bool = False  # 취소를 그만두겠다는 뜻이면 True

market_cancel_select_model = model.with_structured_output(MarketCancelSelectDecision)

class MarketCancelConfirmDecision(BaseModel):
    decision: Literal["confirm", "reject"]

market_cancel_confirm_model = model.with_structured_output(MarketCancelConfirmDecision)

MARKET_CANCEL_CONFIRM_SYSTEM = """
너는 "이 물건 주문을 정말 취소할까요?" 라는 질문에 대한 사용자 응답을 분류한다.

- confirm:
  주문 취소에 동의한다. 예: "응", "그래", "취소해", "빼줘", "안 살래"

- reject:
  취소하지 않고 주문을 그대로 둔다. 예: "아니", "그냥 둬", "살게", "안 취소해", "됐어"
"""

def my_cancelable_market_items(session_token: str | None) -> dict:
    """취소할 수 있는 내 주문 품목 = 요청 접수(REQUESTED) 상태인 것.
    요청 마감이 지나면 마트 전달(SENT)로 바뀌고, 그 뒤에는 키오스크에서 취소할 수 없다 (방문일에 마트 직원에게)."""
    data = fetch_my_market_requests(session_token)
    if data.get("success") is False:
        return data

    products = fetch_market_product_list(session_token)
    if not isinstance(products, list):
        products = []

    cancelable = []
    sent_count = 0  # 마감이 지나 취소할 수 없는 품목 수 (안내용)

    for visit in data.get("visits") or []:
        for item in visit.get("items") or []:
            code = (item.get("status") or {}).get("code")

            if code == "SENT":
                sent_count += 1
            if code != "REQUESTED":
                continue

            product = next(
                (p for p in products if p.get("product_name") == item.get("product_name")),
                None
            )
            cancelable.append({
                "item_id": item.get("item_id"),
                "item_version": item.get("item_version", 1),
                "name": item.get("product_name") or item.get("requested_name") or "상품",
                "quantity": item.get("quantity", 0),
                "unit": _unit_of(product),
                "expected_amount": item.get("expected_amount"),
                "visit_date": visit.get("visit_date"),
                "mart_name": visit.get("mart_name"),
            })

    return {"success": True, "data": cancelable, "sent_count": sent_count}

def _cancel_item_text(item: dict) -> str:
    # "9월 22일 방문 - 계란 2판"
    return (
        f"{_visit_date_text(item.get('visit_date'))} 방문 - "
        f"{item['name']} {item['quantity']}{item['unit']}"
    )

def select_market_cancel_target(text: str, cancel_list: list[dict]) -> MarketCancelSelectDecision:
    item_list = "\n".join(
        f"{i}. {item['item_id']}: {_cancel_item_text(item)}"
        for i, item in enumerate(cancel_list, start=1)
    )

    prompt = f"""
사용자가 장터에 주문한 물건 중 취소할 것을 하나 고르고 있다.

사용자 발화:
{text}

주문한 물건 (번호. ID: 내용):
{item_list}

판단:
1. 사용자가 번호("첫 번째", "2번")나 물건 이름·방문 날짜로 목록의 항목 하나를 지목하면
   그 항목의 item_id 를 반환한다.
2. 같은 물건이 여러 날짜에 있어서 어느 것인지 알 수 없거나, 어느 항목인지 알 수 없으면 item_id=null.
3. 물건 이름 없이 "주문 취소할래"처럼 취소 의사만 밝힌 경우도 item_id=null.
4. 취소를 그만두겠다는 뜻("됐어", "그냥 둘래", "안 취소할래")이면 stop=true.
"""
    return market_cancel_select_model.invoke(prompt)

# 공동구매 화면에서 주문 취소 의사를 밝히면 공동구매 신청내역을 열고 무엇을 취소할지 묻는다 (한번에 1개만 선택 가능)
def market_cancel_node(state: AppState):
    text = state.get("user_message", "").strip()
    action = state.get("action")
    session_token = state.get("session_token")

    if not state.get("member_id"):
        return {
            "response": "주문 취소는 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "MARKET_CANCEL_MEMBER_ONLY"
        }

    # 3턴: "정말 취소할까요?" 에 대한 답이 들어온 경우 -> check_market_cancel 에서 처리
    if action == "market_cancel_confirm":
        return {}

    # 2턴: 목록을 보여준 뒤 사용자가 취소할 물건을 고르는 경우
    if action == "MARKET_CANCEL_LIST":
        cancel_list = state.get("market_cancel_list") or []
        decision = select_market_cancel_target(text, cancel_list)

        if decision.stop:
            return {
                "response": "알겠어요. 주문은 그대로 둘게요.",
                "action": "MARKET_CANCEL_KEPT",
                "market_cancel_list": [],
                "selected_market_cancel": None
            }

        selected = next(
            (item for item in cancel_list if item["item_id"] == decision.item_id),
            None
        )
        if selected is None:
            return {
                "response": "어떤 물건을 취소할지 잘 모르겠어요. 목록에서 번호나 물건 이름으로 말씀해 주세요.",
                "action": "MARKET_CANCEL_LIST"
            }

        return {
            "selected_market_cancel": selected,
            "action": "MARKET_CANCEL_SELECTED"
        }

    # 1턴: 취소 의사를 밝힌 경우 -> 취소할 수 있는 주문 품목 목록
    result = my_cancelable_market_items(session_token)
    if result.get("success") is False:
        return {
            "response": result.get("user_message", "주문 내역을 불러오지 못했어요."),
            "action": "MARKET_SERVICE_ERROR"
        }

    cancel_list = result["data"]
    if not cancel_list:
        response = "지금 취소할 수 있는 주문이 없어요."
        if result.get("sent_count"):
            # 마감이 지난 주문은 키오스크에서 취소할 수 없다
            response += "\n요청 마감이 지난 주문은 방문일에 마트 직원에게 말씀해 주세요."

        return {
            "response": response,
            "action": "MARKET_CANCEL_EMPTY",
            "market_cancel_list": [],
            "selected_market_cancel": None
        }

    # 발화에서 이미 물건을 지목했다면 목록 없이 바로 확인 질문으로 간다 ("계란 주문한 거 취소해줘")
    decision = select_market_cancel_target(text, cancel_list)
    selected = next(
        (item for item in cancel_list if item["item_id"] == decision.item_id),
        None
    )
    if selected is not None:
        return {
            "market_cancel_list": cancel_list,
            "selected_market_cancel": selected,
            "action": "MARKET_CANCEL_SELECTED"
        }

    lines = ["주문하신 물건이에요."]
    lines.extend(
        f"{i}. {_cancel_item_text(item)}"
        for i, item in enumerate(cancel_list, start=1)
    )
    lines.append("어떤 물건을 취소하시겠어요? 한 번에 하나씩 취소할 수 있어요.")

    return {
        "market_cancel_list": cancel_list,
        "selected_market_cancel": None,
        "response": "\n".join(lines),
        "action": "MARKET_CANCEL_LIST"
    }

def route_after_market_cancel(state: AppState):  # (라우팅 함수) 취소할 물건이 정해졌거나 확인 답이 왔으면 check_market_cancel
    if state.get("action") in ("MARKET_CANCEL_SELECTED", "market_cancel_confirm"):
        return "check"

    return "end"

# 다시한번 해당 제품을 취소할지 묻는다
def check_market_cancel_node(state: AppState):
    selected = state.get("selected_market_cancel")

    if not selected:
        return {
            "response": "취소할 물건을 확인할 수 없어요.",
            "action": "MARKET_CANCEL_FAILED",
            "market_cancel_confirm": None
        }

    # 3턴: 확인 질문에 대한 답
    if state.get("action") == "market_cancel_confirm":
        if state.get("market_cancel_confirm") == "reject":
            return {
                "response": f"알겠어요. {selected['name']} 주문은 그대로 둘게요.",
                "action": "MARKET_CANCEL_KEPT",
                "market_cancel_list": [],
                "selected_market_cancel": None
            }

        return {}  # confirm -> connect_backend_market_cancel

    # 2턴: 확인 질문
    lines = [f"{_cancel_item_text(selected)}"]
    if selected.get("expected_amount"):
        lines.append(f"(약 {selected['expected_amount']:,}원)")
    lines.append("이 주문을 정말 취소할까요?")

    return {
        "response": "\n".join(lines),
        "action": "market_cancel_confirm",
        "market_cancel_confirm": None
    }

def confirm_market_cancel(state: AppState):  # (라우팅 함수) 취소 확정 / 거절 / 답 대기
    if state.get("action") == "market_cancel_confirm" and state.get("market_cancel_confirm") == "confirm":
        return "confirm"

    if state.get("action") == "MARKET_CANCEL_KEPT":
        return "reject"

    return "wait"  # 확인 질문을 막 한 경우 -> 사용자 답을 기다린다

# 취소를 확정하면
def connect_backend_market_cancel_node(state: AppState):
    selected = state.get("selected_market_cancel")
    clear = {
        "market_cancel_list": [],
        "selected_market_cancel": None,
        "market_cancel_confirm": None
    }

    result = cancel_market_request_item(
        item_id=selected["item_id"],
        expected_version=selected["item_version"],
        session_token=state.get("session_token"),
    )

    if result.get("success") is False:
        # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다 (예: 요청 마감이 지난 경우)
        return {
            **clear,
            "response": result.get("user_message", "주문을 취소하지 못했어요."),
            "action": "MARKET_CANCEL_FAILED"
        }

    return {
        **clear,
        "response": f"{selected['name']} {selected['quantity']}{selected['unit']} 주문을 취소했어요.",
        "action": "MARKET_CANCEL_COMPLETED"
    }


# [AI 추가] 260929
# # 구매 변경 # #
# 공동구매 화면에서 주문 취소 의사를 밝히면 공동구매 신청내역을 열고 무엇을 취소할지 묻는다 (한번에 1개만 선택 가능)
def market_edit_node(state: AppState):
    return {}

# # 다시한번 해당 제품을 취소할지 묻는다
# def check_edit_node(state: AppState):
#     return {}

# 취소를 확정하면
def connect_backend_edit_node(state: AppState):
    return {}