from datetime import datetime
import uuid

from app.ai.mocks.mock_data import (
    MOCK_MARKET_VISIT_LIST,
    MOCK_MARKET_PRODUCT_LIST,
    MOCK_MARKET_CART,
    MOCK_MARKET_CART_ITEM,
)

# # 장터 구매 # #
def fetch_market_product_list() -> list[dict]:  # 모의 데이터 사용
    return [
        product.copy()
        for product in MOCK_MARKET_PRODUCT_LIST
        if product.get("is_active") is True
    ]
# def fetch_market_product_list() -> list[dict]:  # 백엔드와 연동시
#     response = requests.get(
#         f"{BACKEND_BASE_URL}/market/products",
#         timeout=5
#     )
#     response.raise_for_status()
#     return response.json()

# 장바구니에 저장
def save_market_cart_item(member_id: str, visit_id: str, product: dict, quantity: int):  # 모의 데이터 이용
    now = datetime.now().isoformat()

    # 1. 기존 장바구니 조회
    cart = next(
        (
            c for c in MOCK_MARKET_CART
            if c["member_id"] == member_id
            and c["visit_id"] == visit_id
        ),
        None
    )

    # 2. 없으면 장바구니 생성
    if cart is None:
        cart = {
            "cart_id": f"cart_{uuid.uuid4().hex[:8]}",
            "member_id": member_id,
            "visit_id": visit_id,
            "expires_at": None,
            "submitted_request_id": None,
            "created_at": now,
            "updated_at": now,
        }

        MOCK_MARKET_CART.append(cart)
    else:
        cart["updated_at"] = now

    # 3. 같은 상품이 이미 있는지 확인
    existing_item = next(
        (
            item for item in MOCK_MARKET_CART_ITEM
            if item["cart_id"] == cart["cart_id"]
            and item.get("product_id") == product["product_id"]
        ),
        None
    )

    # 4. 있으면 수량 증가
    if existing_item:
        existing_item["quantity"] += quantity

    # 5. 없으면 새 item 저장
    else:
        MOCK_MARKET_CART_ITEM.append({
            "cart_item_id": f"cart_item_{uuid.uuid4().hex[:8]}",
            "cart_id": cart["cart_id"],
            "product_id": product["product_id"],
            "requested_name": None,
            "quantity": quantity,
            "unit_note": " / ".join(
                str(x)
                for x in [
                    product.get("spec_capacity"),
                    product.get("spec_package"),
                    product.get("spec_count"),
                ]
                if x
            ),
            "memo": None,
            "added_at": now,
        })

    return {
        "success": True,
        "cart_id": cart["cart_id"],
    }
# def save_market_cart_item(member_id: str, visit_id: str, product: dict, quantity: int):  # 백엔드 API 이용
#     payload = {
#         "member_id": member_id,
#         "visit_id": visit_id,
#         "product_id": product["product_id"],
#         "quantity": quantity,
#         "unit_note": " / ".join(
#             str(x)
#             for x in [
#                 product.get("spec_capacity"),
#                 product.get("spec_package"),
#                 product.get("spec_count"),
#             ]
#             if x
#         ),
#         "memo": None,
#     }

#     response = requests.post(
#         f"{BACKEND_BASE_URL}/market/cart/items",
#         json=payload,
#         timeout=10,
#     )

#     response.raise_for_status()

#     return response.json()
#######

def fetch_market_cart(member_id: str) -> dict | None:  # 모의 데이터 이용
    carts = [
        cart
        for cart in MOCK_MARKET_CART
        if cart.get("member_id") == member_id
    ]

    if not carts:
        return None

    cart = carts[-1]

    cart_items = [
        item
        for item in MOCK_MARKET_CART_ITEM
        if item.get("cart_id") == cart["cart_id"]
    ]

    return {
        "cart": cart.copy(),
        "items": [item.copy() for item in cart_items],
    }
# def fetch_market_cart(member_id: str, session_token: str | None = None) -> dict | None:  # 백엔드 API 이용
#     headers = {}

#     if session_token:
#         headers["Authorization"] = f"Bearer {session_token}"

#     response = requests.get(
#         f"{BACKEND_BASE_URL}/market/cart",
#         params={
#             "member_id": member_id
#         },
#         headers=headers,
#         timeout=5
#     )

#     # 장바구니가 없는 경우를 404로 주는 API라면
#     if response.status_code == 404:
#         return None

#     response.raise_for_status()

#     data = response.json()

#     return {
#         "cart": data.get("cart"),
#         "items": data.get("items", []),
#     }


# # 장터 방문 리스트 # #
# def fetch_market_visit_list():  # 백엔드 API 이용
#     response = requests.get(
#         f"{BACKEND_BASE_URL}/market/visits",
#         timeout=5
#     )
#     response.raise_for_status()
#     return response.json()
def fetch_market_visit_list() -> list[dict]:  # 모의 데이터 이용
    """
    이동장터 방문 일정 목록 조회.

    현재는 Mock 데이터를 반환한다.
    추후 Backend API 호출로 교체한다.
    """
    return [market.copy() for market in MOCK_MARKET_VISIT_LIST]