from datetime import datetime
import uuid
import requests

from app.core.config import settings
# [백엔드 수정] 세션 토큰 헤더 / 백엔드 오류 -> 사용자 문장 변환 공통 도구
from app.ai.services.backend_client import auth_headers, check_response
from app.ai.mocks.mock_data import (
    MOCK_MARKET_VISIT_LIST,
    MOCK_MARKET_PRODUCT_LIST,
    MOCK_MARKET_CART,
    MOCK_MARKET_CART_ITEM,
)

# # 장터 구매 # #
# 상품 불러오기
def fetch_market_product_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [
            product.copy()
            for product in MOCK_MARKET_PRODUCT_LIST
            if product.get("is_active") is True
        ]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/market/products",
        timeout=settings.backend_timeout
    )
    check_response(response)  # [백엔드 수정]
    return response.json()

# 장바구니에 저장
def save_market_cart_item(
    member_id: str,
    visit_id: str,
    product: dict,
    quantity: int,
    session_token: str | None = None
):
    # 모의 데이터 사용
    if settings.use_mock:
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

    # 백엔드 연동
    payload = {
        "member_id": member_id,
        "visit_id": visit_id,
        "product_id": product["product_id"],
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
    }

    # [백엔드 수정] 세션 토큰은 /ai/chat 이 설정한 현재 대화의 토큰을 사용 (session_token 인자는 하위 호환용)
    response = requests.post(
        f"{settings.backend_base_url}/market/cart/items",
        json=payload,
        headers=auth_headers(),
        timeout=settings.backend_timeout,
    )

    check_response(response)

    return response.json()

# 장바구니에 담기
def fetch_market_cart(
    member_id: str,
    session_token: str | None = None
) -> dict | None:
    # 모의 데이터 사용
    if settings.use_mock:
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

    # 백엔드 연동
    # [백엔드 수정] 비회원은 장바구니가 없다. 장바구니 주인은 세션 토큰으로 정해지므로 member_id 는 보내지 않는다.
    if not member_id:
        return None

    response = requests.get(
        f"{settings.backend_base_url}/market/cart",
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)

    data = response.json()

    return {
        "cart": data.get("cart"),
        "items": data.get("items", []),
    }


# # 장터 방문 리스트 # #
# 이동장터 방문 일정 목록 조회.
def fetch_market_visit_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [market.copy() for market in MOCK_MARKET_VISIT_LIST]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/market/visits",
        headers=auth_headers(),  # [백엔드 수정] 세션이 있으면 그 마을의 일정만 받기 위해 토큰 전달
        timeout=settings.backend_timeout
    )
    check_response(response)  # [백엔드 수정]
    return response.json()
