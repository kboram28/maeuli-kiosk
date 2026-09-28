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
)


# [AI 추가] 260926
def _unit_of(product: dict | None) -> str:
    # 수량 단위는 포장 단위(spec_package: 판·팩·포대·병 등)를 쓴다.
    # spec_count 는 포장 안의 개수(예: 계란 "30구")라서 단위로 쓰지 않는다.
    package = (product or {}).get("spec_package")
    if isinstance(package, str) and package.strip():
        return package.strip()
    return "개"  # 값이 없으면 "개".

# # 장터 라우팅 # #
class MarketDecision(BaseModel):
    intent: Literal["MARKET_PURCHASE", "MARKET_VISIT", "MARKET_CART", "MARKET_HISTORY"]  # 장터 구매, 방문온 장터, 장바구니, 주문 내역

market_router_model = model.with_structured_output(MarketDecision)


MARKET_SYSTEM = """
너는 이동장터 요청을 분류하는 에이전트다.

사용자의 요청을 다음 중 하나로 분류하라.

- MARKET_PURCHASE: 물건 주문, 구매, 수량 변경, 장보기 요청
- MARKET_VISIT: 이동장터 방문 일정, 방문 날짜, 방문 시간 등 문의
- MARKET_CART: 주문 요청한 물품에 대한 장바구니
- MARKET_HISTORY: 이미 확정한 주문 내역 확인 (예: 내가 뭐 주문했지, 주문 내역 알려줘)
"""

# # 장터 에이전트 # #
def market_node(state: AppState):
    text = state.get("user_message", "").strip()
    phase = state.get("market_order_phase")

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
- 주문 내역, 주문한 물건 확인, 내가 뭐 시켰는지 묻는 발화는 MARKET_HISTORY
- 장터 방문 일정 문의는 MARKET_VISIT
- 주문 진행 중이라도 사용자가 장바구니나 방문 일정을 명확하게 요청하면 해당 기능으로 전환한다.
- "그렇게 하자", "이대로 해", "응", "2개"처럼 현재 주문 문맥에 의존하는 발화는 MARKET_PURCHASE로 판단한다.
"""
        }
    ])

    return {
        "market_intent": decision.intent,
        "active_flow": "market"
    }

def route_after_market(state: AppState):  # MARKET_PURCHASE, MARKET_VISIT, MARKET_CART
    return state.get("market_intent")


# # 구매 # #
class MarketOrderItem(BaseModel):  # 주문 정보 추출 모델
    product: str
    quantity: Optional[int] = None

class MarketOrderInfo(BaseModel):
    # items: list[MarketOrderItem] = []
    items: list[MarketOrderItem] = Field(default_factory=list)

market_order_model = model.with_structured_output(MarketOrderInfo)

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

        lines = ["현재 주문 가능한 상품이에요."]

        for i, product in enumerate(products, 1):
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

            lines.append(
                f'{i}. {product["product_name"]}'
                f' - {spec_text}'
                f' / 약 {product["price_hint"]:,}원'
            )

        # [백엔드 수정] 비회원(본인 확인 전)은 상품만 볼 수 있고 주문(장바구니)은 회원 전용이다.
        # 주문 대화를 끝까지 진행한 뒤 실패하지 않도록 시작 단계에서 안내하고 주문 흐름을 열지 않는다.
        if not state.get("member_id"):
            lines.append("주문은 본인 확인을 하신 뒤에 할 수 있어요.")

            return {
                "response": "\n".join(lines),
                "action": "OPEN_MARKET_PRODUCT_LIST",
                "active_flow": None,
            }

        lines.append("어떤 상품을 주문하시겠어요?")

        return {
            "response": "\n".join(lines),
            "action": "OPEN_MARKET_PRODUCT_LIST",
            "active_flow": "market",
            "market_order_phase": "awaiting_product",
            "market_order_state": {"items": []},
        }

    # collecting 단계
    if phase == "awaiting_product":
        phase = "collecting"
    
    current_order = state.get("market_order_state", {}) or {"items": []}

    result = market_order_model.invoke([
        {"role": "system", "content": MARKET_ORDER_SYSTEM},
        {
            "role": "user",
            "content": f"""
현재 주문정보:
{current_order}

사용자 발화:
{text}
"""
        }
    ])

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
    decision: Literal["confirm", "modify", "reject"]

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
        # [백엔드 수정] 화면 이동(D-05) 뒤 프론트가 바로 조회할 수 있게
        "market_request_id": request.get("market_request_id"),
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
