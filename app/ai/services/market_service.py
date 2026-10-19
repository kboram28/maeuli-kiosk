from datetime import datetime
import re
import uuid
import requests

from app.core.config import settings
from app.ai.state import AppState  # [백엔드 수정] 261019 — market.py 에서 옮겨 온 함수들이 쓰는데 import가 빠져 있었음
# [백엔드 수정] 세션 토큰과 함께 단말 키(X-Kiosk-Key)도 보내기 위한 공통 헤더 도구
from app.ai.services.backend_client import auth_headers
from app.ai.services.list_filter import compact  # [백엔드 수정] 261019 — _find_product가 쓰는데 import가 빠져 있었음
from app.ai.mocks.mock_data import (
    MOCK_MARKET_VISIT_LIST,
    MOCK_MARKET_PRODUCT_LIST,
    MOCK_MARKET_CART,
    MOCK_MARKET_CART_ITEM,
)


def _auth_headers(session_token: str | None) -> dict:
    # [백엔드 수정] 백엔드는 세션이 발급된 단말의 키(X-Kiosk-Key)도 함께 요구한다.
    # /ai/chat 이 대화마다 설정한 세션 토큰과 단말 키(backend_client.auth_headers)를 쓰고,
    # 인자로 받은 session_token 이 있으면 그 값을 우선한다.
    headers = auth_headers()

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"

    return headers

def _get_error_message(response) -> str:
    try:
        data = response.json()
    except Exception:
        return "서비스 연결 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요."

    sentences = data.get("user_sentences")

    if isinstance(sentences, list):
        return " ".join(sentences)

    if isinstance(sentences, str):
        return sentences

    return "서비스 연결 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요."


# [AI 추가] 260926
def _unit_of(product: dict | None) -> str:  # 물건 단위
    # 수량 단위는 포장 단위(spec_package: 판·팩·포대·병 등)를 쓴다.
    # spec_count 는 포장 안의 개수(예: 계란 "30구")라서 단위로 쓰지 않는다.
    package = (product or {}).get("spec_package")
    if isinstance(package, str) and package.strip():
        return package.strip()
    return "개"  # 값이 없으면 "개".

def _product_line(i: int, product: dict) -> str:  # [AI 추가] 260929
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


# ── 상품을 말하지 않은 장보기 말 [AI 추가] 261016 ──────────────────────────
# "장터 가서 물건 좀 사고 싶다", "장 보러 왔어" 처럼 사겠다는 말만 있고 상품·수량이 없으면 주문 단계와 상관없이 전체 상품 목록을 보여준다.
# 주문 중(awaiting_product·collecting)에 이 말을 주문 추출로 보내면 아무것도 못 읽어 장바구니 확인으로 넘어가
# "장바구니가 비어 있어요" 가 나오고 상품 목록 화면으로 가지 않았다.
# 확인 질문에 대한 "살래"·"살게" 를 장보기로 잘못 읽지 않도록 장터·물건 같은 말이 함께 있을 때만 본다.
MARKET_SHOPPING_VERB_RE = re.compile(r"사고싶|사고파|살래|살게|살까|사려|사러|사야|사볼|장보|장봐|쇼핑")
MARKET_SHOPPING_ANCHOR_RE = re.compile(r"장터|시장|물건|물품|상품|장보|장봐|장을|장좀|쇼핑")
MARKET_SHOPPING_MOVE_RE = re.compile(r"(?:가서|가고|와서)$")  # "장터가서" -> "장터"
MARKET_SHOPPING_FILLER = {"가서", "가", "가고", "와서", "보러", "보고", "보려고", "볼래", "왔어", "왔다", "왔는데", "싶다", "싶어", "싶은데", "싶네", "하려고", "하고", "사고"}

def is_market_shopping_start(text: str) -> bool:
    # [백엔드 수정] 261019 — market.py 에서 옮겨 올 때 re import 와 이 두 도구(_strip_fast_ending·
    # _strip_fast_particle)·MARKET_FAST_FILLER 를 안 가져와서 서버가 아예 안 뜨던 버그.
    # market.py 가 이 함수를 쓰려고 이 파일을 먼저 import 하므로, 모듈 맨 위에서 거꾸로 가져오면
    # 순환 참조가 난다. 함수 안에서 늦게 가져오면 그때는 market.py 로딩이 끝나 있어 안전하다.
    from app.ai.nodes.market import _strip_fast_ending, _strip_fast_particle, MARKET_FAST_FILLER

    compact_text = re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")
    if not (MARKET_SHOPPING_VERB_RE.search(compact_text) and MARKET_SHOPPING_ANCHOR_RE.search(compact_text)):
        return False

    # 아는 말(장터·물건·사고 싶다…)을 지우고 남는 말이 있으면 상품이나 수량을 말한 것이다 ("장터에서 계란 사고 싶어")
    for token in re.sub(r"[^0-9A-Za-z가-힣\s]", " ", text).split():
        word = _strip_fast_ending(MARKET_SHOPPING_MOVE_RE.sub("", token))
        word = MARKET_SHOPPING_MOVE_RE.sub("", word)
        if (not word or MARKET_SHOPPING_VERB_RE.match(word)
                or {word, _strip_fast_particle(word)} & (MARKET_FAST_FILLER | MARKET_SHOPPING_FILLER)):
            continue
        return False
    return True

# # 장터 구매 # #
# 상품 불러오기
def fetch_market_product_list(session_token: str | None = None) -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [
            product.copy()
            for product in MOCK_MARKET_PRODUCT_LIST
            if product.get("is_active") is True
        ]

    # 백엔드 연동
    try:
        response = requests.get(
            f"{settings.backend_base_url}/market/products",
            # [백엔드 수정] 명세 v15: 기본 4개씩 주므로 전체 상품 목록이 필요한 모델은 limit 를 크게 보낸다
            params={"limit": 100},
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout
        )
        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        # [백엔드 수정] 명세 v15 응답은 {products: [...], next_cursor} 모양이라 상품 목록만 꺼낸다
        # [AI 수정] 260925 — [백엔드 확인] 260929: 옛 response.json()["products"] 대신 안전하게 꺼내도록 대체됨
        data = response.json()
        return data.get("products", [])

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }


# [AI 추가] 260929
# 장바구니는 백엔드에 실시간으로 저장한다 (프론트 공동구매 화면과 같다).
# 상품과 수량이 정해지는 즉시 담고, 주문 확정은 담긴 장바구니를 그대로 요청으로 보낸다.
# market_items_on_hold 에는 수량을 아직 말하지 않아 담지 못한 상품만 둔다.
def _find_product(products: list[dict], name: str) -> dict | None:
    from app.ai.nodes.market import _normalize_product_name  # [백엔드 수정] 261019 — 여기서도 쓰는데 import가 빠져 있었음
    name = _normalize_product_name(name)  # [백엔드 수정] 260930

    # 이름이 같은 상품 -> 띄어쓰기 무시하고 같은 상품 -> 이름이 들어가는 상품이 하나뿐일 때 그 상품
    exact = next((p for p in products if p.get("product_name") == name), None)
    if exact:
        return exact

    key = compact(name)
    same = next((p for p in products if compact(p.get("product_name")) == key), None)
    if same:
        return same

    partial = [p for p in products if key and key in compact(p.get("product_name"))]

    return partial[0] if len(partial) == 1 else None

def load_market_cart(state: AppState, products: list[dict]) -> dict:
    """지금 장바구니(주문 확정 전)를 읽어 줄마다 이름·수량·단위·금액을 붙여 돌려준다."""
    data = fetch_market_cart(
        member_id=state.get("member_id"),
        session_token=state.get("session_token"),
    )

    if isinstance(data, dict) and data.get("success") is False:
        return data

    lines = []
    for item in (data or {}).get("items") or []:
        product = next((p for p in products if p.get("product_id") == item.get("product_id")), None)
        quantity = item.get("quantity", 0)
        amount = item.get("expected_amount")
        if amount is None and product and product.get("price_hint") is not None:
            amount = product["price_hint"] * quantity

        lines.append({
            "cart_item_id": item.get("cart_item_id"),
            "product_id": item.get("product_id"),
            "name": (
                item.get("product_name")
                or (product or {}).get("product_name")
                or item.get("requested_name")
                or "상품"
            ),
            "quantity": quantity,
            "unit": _unit_of(product),
            "amount": amount,
        })

    return {
        "success": True,
        "cart_id": ((data or {}).get("cart") or {}).get("cart_id"),
        "lines": lines,
    }

def apply_to_market_cart(state: AppState, extracted: list["MarketOrderItem"],
                         products: list[dict], cart_lines: list[dict]) -> tuple[list[dict], list[str]]:
    """말한 상품을 장바구니에 바로 반영한다. (수량을 모르는 상품, 안내할 문제) 를 돌려준다."""
    # [백엔드 수정] 261019 — 아래 두 이름(products_keyword·MARKET_NOT_SOLD)도 market.py 에 있고
    # 여기서 더 늦게 옮겨 오지 않아서 빠져 있었음. is_market_shopping_start 와 같은 이유로 늦게 가져온다.
    from app.ai.nodes.market import products_keyword, MARKET_NOT_SOLD

    pending = list((state.get("market_items_on_hold") or {}).get("items") or [])
    problems = []

    for item in extracted:
        product = _find_product(products, item.product)
        if product is None:
            # [AI 수정] 261008 이름이 여러 상품에 맞으면 ("세제") 어느 것인지 묻고, 하나도 맞지 않으면 장터에 없다고 말한다
            _, candidates = products_keyword(item.product, products)
            if candidates:
                names = ", ".join(p["product_name"] for p in candidates)
                problems.append(f"{_with_topic(item.product)} {names} 중 어떤 걸로 하시겠어요?")
            else:
                problems.append(f"{_with_topic(item.product)} {MARKET_NOT_SOLD}")
            continue

        name = product["product_name"]
        line = next((l for l in cart_lines if l["product_id"] == product["product_id"]), None)
        pending = [p for p in pending if p["product"] != name]

        # 빼 달라는 말이거나 0개로 줄이면 장바구니에서 뺀다
        if item.remove or item.quantity == 0:
            if line:
                result = delete_market_cart_item(line["cart_item_id"], state.get("session_token"))
                if result.get("success") is False:
                    problems.append(result.get("user_message", f"{name}을 빼지 못했어요."))
            continue

        # 수량을 말하지 않았으면 담지 않고 물어본다 (이미 담긴 상품은 그대로 둔다)
        if item.quantity is None:
            if line is None:
                pending.append({"product": name, "quantity": None})
            continue

        if line:
            result = update_market_cart_item(line["cart_item_id"], item.quantity, state.get("session_token"))
        else:
            result = save_market_cart_item(
                member_id=state.get("member_id"),
                visit_id=state.get("visit_id"),
                product=product,
                quantity=item.quantity,
                session_token=state.get("session_token"),
            )

        if result.get("success") is False:
            problems.append(result.get("user_message", f"{name}을 장바구니에 담지 못했어요."))

    return pending, problems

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
                and not c.get("submitted_request_id")  # 주문 확정된 장바구니는 다시 쓰지 않는다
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

    try:
        response = requests.post(
            f"{settings.backend_base_url}/market/cart/items",
            json=payload,
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                # "error_code": response.json().get("error_code"),
                "user_message": _get_error_message(response),
            }

        return response.json()

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

# [AI 추가] 260929
# 장바구니 업데이트: 장바구니에 담긴 줄의 수량을 바꾼다 (API-MKT-18). 화면에서 수량을 바꿀 때와 같다.
def update_market_cart_item(
    cart_item_id: str,
    quantity: int,
    session_token: str | None = None
) -> dict:
    if settings.use_mock:
        item = next((i for i in MOCK_MARKET_CART_ITEM if i["cart_item_id"] == cart_item_id), None)
        if item is None:
            return {"success": False, "user_message": "찾는 내용이 없어요."}
        item["quantity"] = quantity
        return {"success": True, **item}

    try:
        response = requests.patch(
            f"{settings.backend_base_url}/market/cart/items/{cart_item_id}",
            json={"quantity": quantity},
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return {"success": True, **response.json()}

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

# [AI 추가] 260929
# 장바구니에서 물건 빼기: 장바구니에서 한 줄을 뺀다 (API-MKT-18). 화면에서 수량을 0으로 내릴 때와 같다.
def delete_market_cart_item(
    cart_item_id: str,
    session_token: str | None = None
) -> dict:
    if settings.use_mock:
        item = next((i for i in MOCK_MARKET_CART_ITEM if i["cart_item_id"] == cart_item_id), None)
        if item is None:
            return {"success": False, "user_message": "찾는 내용이 없어요."}
        MOCK_MARKET_CART_ITEM.remove(item)
        return {"success": True, "deleted": True, "cart_item_id": cart_item_id}

    try:
        response = requests.delete(
            f"{settings.backend_base_url}/market/cart/items/{cart_item_id}",
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return {"success": True, **response.json()}

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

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
            and not cart.get("submitted_request_id")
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
    # [백엔드 수정] 장바구니 주인은 세션으로 정해지므로 member_id 는 보내지 않는다.
    # 비회원이면 백엔드가 회원 전용 오류(MEMBER_ONLY)와 안내 문장("본인 확인을 하시면 이용할 수 있어요")을
    # 돌려주고, 아래 오류 처리가 그 문장을 user_message 로 전달한다.
    try:
        response = requests.get(
            f"{settings.backend_base_url}/market/cart",
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout
        )

        # 장바구니가 없는 경우
        if response.status_code == 404:
            # [AI 추가] 260925
            try:
                data = response.json()
            except ValueError:
                return None

            if data.get("user_sentences"):
                return {
                    "success": False,
                    "error_code": data.get("error_code"),
                    "user_message": _get_error_message(response),
                }

            return None

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return response.json()
    
    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

# [AI 추가] 260927
def submit_market_request(  # 장바구니 내용을 최종 주문으로 확정
    cart_id: str,
    session_token: str | None = None
):
    if settings.use_mock:
        cart = next(
            (c for c in MOCK_MARKET_CART if c["cart_id"] == cart_id),
            None
        )

        if cart is None:
            return {
                "success": False,
                "user_message": "장바구니가 없어요.",
            }

        # 같은 cart_id 로 다시 보내도 새 주문을 만들지 않는다 (백엔드와 같게)
        if not cart.get("submitted_request_id"):
            cart["submitted_request_id"] = f"mreq_{uuid.uuid4().hex[:10]}"

        items = []
        for cart_item in MOCK_MARKET_CART_ITEM:
            if cart_item["cart_id"] != cart_id:
                continue

            product = next(
                (
                    p for p in MOCK_MARKET_PRODUCT_LIST
                    if p["product_id"] == cart_item.get("product_id")
                ),
                {}
            )
            unit_price = product.get("price_hint")

            items.append({
                "product_name": product.get("product_name"),
                "requested_name": cart_item.get("requested_name"),
                "quantity": cart_item["quantity"],
                "expected_unit_price": unit_price,
                "expected_amount": (
                    unit_price * cart_item["quantity"]
                    if unit_price is not None else None
                ),
            })

        return {
            "market_request_id": cart["submitted_request_id"],
            "cart_id": cart_id,
            "items": items,
            "expected_total": {
                "amount": sum(i["expected_amount"] or 0 for i in items),
            },
        }

    payload = {
        "cart_id": cart_id,
        "confirmed": True,
    }

    try:
        response = requests.post(
            f"{settings.backend_base_url}/market/requests",
            json=payload,
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return response.json()

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": (
                "주문을 확정하는 중 문제가 발생했어요. "
                "잠시 후 다시 시도해 주세요."
            ),
        }

def _with_topic(word: str) -> str:  # [AI 추가] 261008
    last = word[-1:]
    if "가" <= last <= "힣":
        return word + ("은" if (ord(last) - ord("가")) % 28 else "는")
    return word + "은(는)"  # "떡" -> "떡은", "우유" -> "우유는"

# [AI 추가] 260927
# # 장터 주문 내역 # #
def fetch_my_market_requests(session_token: str | None = None) -> dict:
    """내 장터 주문 내역을 방문일별로 불러온다 (최근 방문일부터)."""

    if settings.use_mock:
        # 주문 확정된 장바구니를 방문일별로 묶어 명세서(API-MKT-05)와 같은 모양으로 만든다
        # 상태 이름은 백엔드(app/api/market.py)의 VISIT_STATUS_LABELS / ITEM_STATUS_LABELS 와 같게 쓴다
        visit_labels = {"OPEN": "요청 받는 중", "CLOSED": "요청 마감",
                        "DONE": "방문 완료", "CANCELLED": "방문 취소"}
        item_labels = {"REQUESTED": "요청 접수", "SENT": "마트 전달", "CANCELLED": "취소"}  # [AI 추가] 260929

        submitted = [c for c in MOCK_MARKET_CART if c.get("submitted_request_id")]
        groups: dict = {}
        for cart in submitted:
            groups.setdefault(cart.get("visit_id"), []).append(cart)

        visits = []
        for visit_id, carts in groups.items():
            visit = next(
                (v for v in MOCK_MARKET_VISIT_LIST if v["visit_id"] == visit_id),
                {}
            )

            # 백엔드와 같게, 요청 마감 시각이 지나면 방문은 요청 마감(CLOSED), 품목은 마트 전달(SENT)
            deadline_passed = False
            if visit.get("order_deadline_at"):
                deadline = datetime.fromisoformat(visit["order_deadline_at"])
                deadline_passed = deadline < datetime.now().astimezone()

            visit_code = visit.get("visit_status")
            if visit_code == "OPEN" and deadline_passed:
                visit_code = "CLOSED"
            item_code = "SENT" if deadline_passed else "REQUESTED"

            items = []
            for cart in carts:
                for cart_item in MOCK_MARKET_CART_ITEM:
                    if cart_item["cart_id"] != cart["cart_id"]:
                        continue

                    product = next(
                        (
                            p for p in MOCK_MARKET_PRODUCT_LIST
                            if p["product_id"] == cart_item.get("product_id")
                        ),
                        {}
                    )
                    unit_price = product.get("price_hint")
                    # 취소한 품목은 마감과 상관없이 취소로 보인다 (cancel_market_request_item 이 남긴 값)
                    status_code = "CANCELLED" if cart_item.get("item_status") == "CANCELLED" else item_code  # [AI 추가] 260929
                    items.append({
                        "item_id": cart_item["cart_item_id"],
                        "item_version": cart_item.get("item_version", 1),  # [AI 수정] 260929
                        "product_name": product.get("product_name"),
                        "requested_name": cart_item.get("requested_name"),
                        "quantity": cart_item["quantity"],
                        "package_unit": cart_item.get("unit_note"),
                        "expected_unit_price": unit_price,
                        "expected_amount": (
                            unit_price * cart_item["quantity"]
                            if unit_price is not None else None
                        ),
                        "status": {"code": status_code, "label": item_labels[status_code]},  # [AI 수정] 260929
                        "mart_note": None,
                    })

            visits.append({
                "visit_id": visit_id,
                "mart_name": visit.get("mart_name"),
                "visit_date": visit.get("visit_date"),
                "status": (
                    {"code": visit_code, "label": visit_labels.get(visit_code, visit_code)}
                    if visit_code else None
                ),
                "request_count": len(carts),
                "items": items,
                # 단가를 모르는 품목은 합계에서 빼고 개수만 알려 준다 (백엔드 total_of 와 같게)
                # 취소·품절 품목은 합계에서 뺀다 (백엔드 _total 과 같게) [AI 수정] 260930
                "expected_total": {
                    "amount": sum(
                        i["expected_amount"] or 0 for i in items
                        if i["status"]["code"] not in ("CANCELLED", "OUT_OF_STOCK")
                    ),
                    "label": "예상 가격",
                    "excluded_item_count": sum(
                        1 for i in items
                        if i["expected_unit_price"] is None
                        and i["status"]["code"] not in ("CANCELLED", "OUT_OF_STOCK")
                    ),
                },
            })

        visits.sort(key=lambda v: v.get("visit_date") or "", reverse=True)
        return {
            "total_request_count": len(submitted),
            "visits": visits[:4],  # 백엔드 기본 limit=4 와 같게 최근 방문일 4개까지
        }

    try:
        response = requests.get(
            f"{settings.backend_base_url}/me/market-requests",
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return response.json()

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }


# # 장터 주문 취소 # # [AI 추가] 260929
def _cancel_item_text(item: dict) -> str:
    # "9월 22일 방문 - 계란 2판"
    return (
        f"{_visit_date_text(item.get('visit_date'))} 방문 - "
        f"{item['name']} {item['quantity']}{item['unit']}"
    )

def cancel_market_request_item(
    item_id: str,
    expected_version: int,
    session_token: str | None = None
) -> dict:
    """주문한 품목 하나를 취소한다 (API-MKT-06).
    요청 마감이 지났거나(ORDER_DEADLINE_PASSED) 이미 처리된 품목(ALREADY_PROCESSED),
    그 사이 주문 내용이 바뀐 경우(VERSION_CONFLICT)에는 백엔드의 안내 문장을 user_message 로 돌려준다."""

    if settings.use_mock:
        cart_item = next(
            (i for i in MOCK_MARKET_CART_ITEM if i["cart_item_id"] == item_id),
            None
        )

        if cart_item is None:
            return {"success": False, "user_message": "찾는 내용이 없어요."}

        if cart_item.get("item_status") == "CANCELLED":
            return {"success": False, "user_message": "이미 처리된 품목이에요."}

        if cart_item.get("item_version", 1) != expected_version:
            return {"success": False, "user_message": "주문 내용이 바뀌었어요."}

        cart_item["item_status"] = "CANCELLED"
        cart_item["item_version"] = expected_version + 1
        return {"success": True, "item": {"item_id": item_id, "status": {"code": "CANCELLED", "label": "취소"}}}

    payload = {
        "expected_version": expected_version,
        "action": "cancel",
        "confirmed": True,  # 키오스크에서 "정말 취소할까요?" 에 "응" 이라고 답한 뒤에만 부른다
    }

    try:
        response = requests.patch(
            f"{settings.backend_base_url}/market/request-items/{item_id}",
            json=payload,
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout,
        )

        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        return {"success": True, **response.json()}

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "주문을 취소하는 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.",
        }


# # 장터 방문 리스트 # #
# 이동장터 방문 일정 목록 조회.
def fetch_market_visit_list(session_token: str | None = None) -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [market.copy() for market in MOCK_MARKET_VISIT_LIST]

    # 백엔드 연동
    try:
        response = requests.get(
            f"{settings.backend_base_url}/market/visits",
            headers=_auth_headers(session_token),
            timeout=settings.backend_timeout
        )
        if response.status_code >= 400:
            return {
                "success": False,
                "user_message": _get_error_message(response),
            }

        # [백엔드 수정] 명세 v15 응답은 {visits: [...], sentences: [...], products: [...]} 모양이라 방문 일정만 꺼낸다
        # [AI 수정] 260925 — [백엔드 확인] 260929: 옛 response.json()["visits"] 대신 안전하게 꺼내도록 대체됨
        data = response.json()
        return data.get("visits", [])

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }


# # 장터 주문 내역 조회 # #
def _visit_date_text(visit_date) -> str:
    # "2026-09-22" → "9월 22일"
    try:
        _, month, day = str(visit_date).split("-")
        return f"{int(month)}월 {int(day)}일"
    except ValueError:
        return "방문일 미정"

def _merge_history_items(items: list[dict]) -> list[dict]:  # [AI 추가] 260930
    # 같은 방문일에 여러 번 주문한 같은 상품을 하나로 합친다 (화면 MarketHomeScreen 의 mergeHistoryRows 와 같은 기준)
    # 상품 목록에 없는 별도 물품(가격 모름)은 같은 이름의 상품과 섞이지 않게 따로 묶는다
    merged: dict = {}

    for item in items:
        name = item.get("product_name") or item.get("requested_name") or item.get("item_id")
        is_extra = item.get("expected_unit_price") is None and not item.get("product_id")
        key = ("extra" if is_extra else "product", name)

        row = merged.get(key)
        if row is None:
            merged[key] = {**item, "quantity": item.get("quantity") or 0, "is_extra": is_extra,
                           "labels": [], "mart_notes": []}
            row = merged[key]
        else:
            row["quantity"] += item.get("quantity") or 0

        # 주문마다 상태·마트 메모가 다를 수 있으므로 겹치지 않게 모두 모은다
        # [AI 수정] 260930 "요청 접수"는 주문하면 당연한 기본 상태라 읽지 않는다 (마트 전달·품절 등 달라진 상태만 읽는다)
        status = item.get("status") or {}
        label = status.get("label")
        if status.get("code") == "REQUESTED" or label == "요청 접수":
            label = None
        if label and label not in row["labels"]:
            row["labels"].append(label)
        if item.get("mart_note") and item["mart_note"] not in row["mart_notes"]:
            row["mart_notes"].append(item["mart_note"])

    return list(merged.values())
