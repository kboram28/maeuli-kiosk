import re
from datetime import date, datetime  # [AI 수정] 261104 재구매: date 추가
from typing import Optional  # [AI 추가] 261104 재구매
import uuid
import requests

from app.core.config import settings
# [백엔드 수정] 세션 토큰과 함께 단말 키(X-Kiosk-Key)도 보내기 위한 공통 헤더 도구
from app.ai.services.backend_client import auth_headers
from app.ai.services.list_filter import compact
from app.ai.mocks.mock_data import (
    MOCK_MART_LIST,  # [AI 추가] 261115 모의 방문 일정에 마트 이름을 붙이려고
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

def _get_error_code(response) -> str | None:  # [AI 추가] 261115 백엔드 오류 코드 (VISIT_NOT_OPEN·ORDER_DEADLINE_PASSED 를 따로 안내하려고)
    try:
        return response.json().get("error_code")
    except Exception:
        return None


# [AI 추가] 261119 spec_package 에 규격 전체(「300g 1모」·「1000mL 1팩」)가 들어와도 끝의 「숫자+단위」에서 단위만 쓴다
# 그대로 쓰면 수량을 앞에 붙여 「두부 1300g 1모」·「우유 11000mL 1팩」이 됐다
PACKAGE_SPEC_RE = re.compile(r"^(?P<head>.*?)\s*\d+\s*(?P<unit>[^\d\s]+)$")
def _split_package(package) -> tuple[str, str]:  # 「300g 1모」 -> ("300g", "모") / 「1팩」 -> ("", "팩") / 「판」 -> ("", "판")
    if not isinstance(package, str) or not package.strip():
        return "", ""
    package = package.strip()
    if (m := PACKAGE_SPEC_RE.match(package)):
        return m.group("head").strip(), m.group("unit")
    return "", package

# [AI 추가] 260926
def _unit_of(product: dict | None) -> str:  # 물건 단위
    # 수량 단위는 포장 단위(spec_package: 판·팩·포대·병 등)를 쓴다.
    # spec_count 는 포장 안의 개수(예: 계란 "30구")라서 단위로 쓰지 않는다.
    _, unit = _split_package((product or {}).get("spec_package"))  # [AI 수정] 261119 규격 전체가 와도 단위만
    return unit or "개"  # [AI 수정] 261119 값이 없으면 "개".

def _capacity_of(product: dict | None) -> str:  # [AI 추가] 261113 물건 용량 (spec_capacity: 1L·300g). 없으면 빈 글자
    capacity = (product or {}).get("spec_capacity")
    if isinstance(capacity, str) and capacity.strip():
        return capacity.strip()
    head, _ = _split_package((product or {}).get("spec_package"))  # [AI 수정] 261119 용량 칸이 비고 spec_package 에 「300g 1모」가 오면 「300g」
    return head

def _amount_text(name: str, quantity, unit: str, capacity: str | None = "") -> str:  # [AI 추가] 261113
    # 「우유 1L 6팩」 (용량이 있으면 이름 뒤에 붙인다. 신청내역 화면처럼) / 「계란 2판」 (용량 없음)
    head = f"{name} {capacity}" if capacity else name
    return f"{head} {quantity}{unit}"

def _product_line(i: int, product: dict) -> str:  # [AI 추가] 260929 물건, 개수, 단위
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

# [백엔드 추가] 260930 — 실제 상품명과 겹치는 글자가 전혀 없는 구어체 표현만 여기 추가한다.
# 대부분은 실제 이름이 부분적으로 들어 있어(예: "고등어"→"생고등어") 아래 부분일치로 잡힌다.
# "생수"는 정식 명칭이라 그대로 두고, 사람들이 편하게 부르는 "물"만 별칭으로 연결한다.
PRODUCT_NAME_ALIASES = {
    "물": "생수",
}

def _normalize_product_name(name: str) -> str:
    return PRODUCT_NAME_ALIASES.get(name, name)

def _with_topic(word: str) -> str:  # [AI 추가] 261008 주어
    last = word[-1:]
    if "가" <= last <= "힣":
        return word + ("은" if (ord(last) - ord("가")) % 28 else "는")
    return word + "은(는)"  # "떡" -> "떡은", "우유" -> "우유는"

def _with_ro(word: str) -> str:  # [AI 추가] 261103 "판" -> "판으로", "포대" -> "포대로", "개" -> "개로" (받침이 없거나 ㄹ 받침이면 '로')
    last = word[-1:]
    if "가" <= last <= "힣":
        batchim = (ord(last) - ord("가")) % 28
        return word + ("으로" if batchim and batchim != 8 else "로")
    return word + "(으)로"

def _with_object(word: str) -> str:  # [AI 추가] 261103 목적어 ("쌀" -> "쌀을", "우유" -> "우유를")
    last = word[-1:]
    if "가" <= last <= "힣":
        return word + ("을" if (ord(last) - ord("가")) % 28 else "를")
    return word + "을(를)"

def _order_item_text(item: dict) -> str:  # [AI 추가] 260929 [AI 수정] 261103
    # 예: "9월 22일 방문 - 계란 2판"
    return (
        f"{_visit_date_text(item.get('visit_date'))} 방문 - "
        f"{_amount_text(item['name'], item['quantity'], item['unit'], item.get('capacity'))}"  # [AI 수정] 261113 용량 붙이기
    )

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

# # 장터 재구매 # # [AI 추가] 261104
def _is_cancelled_item(item: dict) -> bool:  # 주문 내역 화면(isCancelledHistoryItem)과 같은 기준
    status = item.get("status") or {}
    return status.get("code") == "CANCELLED" or status.get("label") == "취소"

def _visit_day(visit: dict) -> Optional[date]:  # "2026-10-31" -> date. 
    try:
        return date.fromisoformat(str(visit.get("visit_date"))[:10])
    except ValueError:  # 방문일이 없거나 읽을 수 없으면
        return None

def last_past_market_visit(visits: list[dict], today: date) -> Optional[dict]:  # 이미 지난 방문 중 산 물건(취소하지 않은 품목)이 있는 가장 최근 방문 1건
    past = [
        v for v in visits or []
        if (day := _visit_day(v)) is not None and day < today
        and any(not _is_cancelled_item(item) for item in v.get("items") or [])
    ]
    return max(past, key=_visit_day, default=None)

def market_reorder_lines(visit: dict, products: list[dict]) -> tuple[list[dict], list[str]]:  # 지난번 방문에서 다시 담을 물건 [{product, quantity}] 과 이번 상품 목록에 없는 물건 이름을 반환
    # 취소한 물건·별도 물품은 뺀다. 품절이었던 물건은 주민이 고른 것이라 넣는다.
    # [AI 수정] 261105 별도 물품은 product_name 이 없는 것(requested_name 만 있음)으로 본다.
    # (예전 내 주문 응답에는 product_id 가 없어 상품까지 모두 별도 물품으로 빠졌다. 응답에 product_id 를 넣었어도 없을 때를 대비한다)
    # 지금 상품 목록에서 product_id 로 먼저 찾고, 없으면 이름으로 찾는다. 같은 상품으로 찾아진 줄은 수량을 합친다.
    lines: dict = {}  # product_id -> {"product", "quantity"}
    missing: list[str] = []

    for item in visit.get("items") or []:
        name = item.get("product_name")
        if _is_cancelled_item(item) or not name:
            continue

        product = (
            (item.get("product_id") and next((p for p in products if p.get("product_id") == item["product_id"]), None))
            or _find_product(products, name)  # 이름이 같은 상품 -> 띄어쓰기만 다른 상품 -> 이름이 들어가는 상품이 하나뿐일 때
        )
        if product is None:
            if name not in missing:
                missing.append(name)
            continue

        row = lines.setdefault(product["product_id"], {"product": product, "quantity": 0})
        row["quantity"] += item.get("quantity") or 0

    return [row for row in lines.values() if row["quantity"] > 0], missing

def _reorder_items_text(added: list[dict]) -> str:  # 「계란 1판, 대파 2단 외 2가지」 (3가지 이상이면 줄여 말한다. 화면 장바구니에 다 보인다)
    names = [  # [AI 수정] 261113 용량 붙이기 (「우유 1L 6팩」)
        _amount_text(row['product']['product_name'], row['quantity'], _unit_of(row['product']), _capacity_of(row['product']))
        for row in added
    ]
    if len(names) > 2:
        return f"{', '.join(names[:2])} 외 {len(names) - 2}가지"
    return ", ".join(names)


# # 장바구니 # #
def save_market_cart_item(  # 장바구니에 저장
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
                # [백엔드 수정] 261123 FE 지적(신동윤): 용량(spec_capacity, 예 "300g")이 들어가면
                # 관리자 화면에서 수량과 붙어 "2300g"처럼 보여 숫자로 오인된다. package_unit에는
                # 세는 단위(포장 단위·개수)만 남기고 용량은 빼서 "2모"처럼 읽히게 한다.
                "unit_note": " / ".join(
                    str(x)
                    for x in [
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
        # [백엔드 수정] 261123 FE 지적(신동윤): 용량(spec_capacity)이 들어가면 관리자 화면에서
        # 수량과 붙어 "2300g"처럼 숫자로 오인된다. 세는 단위만 남긴다(위 mock 분기와 동일).
        "unit_note": " / ".join(
            str(x)
            for x in [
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
                "error_code": _get_error_code(response),  # [AI 수정] 261115
                "user_message": _get_error_message(response),
            }

        return response.json()

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

def update_market_cart_item(  # [AI 추가] 260929 장바구니 업데이트: 장바구니에 담긴 줄의 수량을 바꾼다 (API-MKT-18). 화면에서 수량을 바꿀 때와 같다.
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
                "error_code": _get_error_code(response),  # [AI 추가] 261115
                "user_message": _get_error_message(response),
            }

        return {"success": True, **response.json()}

    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "장터 서비스에 연결할 수 없어요. 잠시 후 다시 이용해 주세요.",
        }

def delete_market_cart_item(  # [AI 추가] 260929 장바구니에서 물건 빼기: 장바구니에서 한 줄을 뺀다 (API-MKT-18). 화면에서 수량을 0으로 내릴 때와 같다.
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

def fetch_market_cart(  # 장바구니에 담기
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

def submit_market_request(  # [AI 추가] 260927 장바구니 내용을 최종 주문으로 확정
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


# # 장터 주문 내역 # # [AI 추가] 260927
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


# # 장터 주문 수정 # # [AI 추가] 261103
def change_market_request_item_quantity(
    item_id: str, quantity: int,
    expected_version: int,
    session_token: str | None = None
) -> dict:
    """주문한 품목 하나의 수량을 quantity 로 바꾼다 (API-MKT-06 change_quantity).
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

        # 상태(요청 접수)는 그대로 두고 수량만 바꾼다 (주문 내역의 상태 목록에 '수정' 상태는 없다)
        cart_item["quantity"] = quantity
        cart_item["item_version"] = expected_version + 1

        return {"success": True, "item": {"item_id": item_id, "item_version": expected_version + 1, "quantity": quantity}}

    payload = {
        "expected_version": expected_version,
        "action": "change_quantity",  # 백엔드는 "change_quantity" | "cancel" 만 받는다 (app/api/market_request.py RequestItemPatchIn)
        "quantity": quantity,
        "confirmed": True,  # 키오스크에서 "수량을 바꿀까요?" 에 "응" 이라고 답한 뒤에만 부른다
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
    except requests.RequestException:
        return {
            "success": False,
            "error_code": "BACKEND_UNAVAILABLE",
            "user_message": "주문 수량을 바꾸는 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.",
        }

    return {"success": True, **response.json()}


# # 장터 방문 리스트 # #
# 이동장터 방문 일정 목록 조회.
def fetch_market_visit_list(session_token: str | None = None) -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        names = {m["mart_id"]: m["mart_name"] for m in MOCK_MART_LIST}  # [AI 수정] 261115 백엔드처럼 mart_name 을 붙인다
        return [{**market, "mart_name": names.get(market["mart_id"])} for market in MOCK_MARKET_VISIT_LIST]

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
