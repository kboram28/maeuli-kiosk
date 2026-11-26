import re
from app.ai.state import AppState
from app.core.time import now_kst  # [AI 추가] 261104 재구매: 「오늘」은 한국 시간
from datetime import date, datetime  # [AI 추가] 261115 방문 일정 날짜·마감
from app.ai.services.list_filter import WEEKDAYS  # [AI 추가] 261115 「화요일」
from typing import NamedTuple, Optional
from pydantic import BaseModel, Field
from langchain_typesafe import Choice, TypeSafeClassifier  # [AI 추가] 261007

from app.ai.llm import model
from app.ai.services.list_filter import compact  # 목록 검색 공통 도구 [AI 추가] 260929
from app.ai.nodes.fast_words import (  # 품앗이·장터 공통 fast path 도구 [AI 수정] 261016
    fast_text, _fast_words, parse_order, pick_by_order, is_plain_request, _fast_alternation, 
    SELECT_COMMON_WORDS, CANCEL_STOP_RE
)
from app.ai.services.market_service import (
    _unit_of, _product_line, _normalize_product_name, _find_product, _with_topic,
    _capacity_of, _amount_text,  # [AI 추가] 261113 「우유 1L 6팩」처럼 용량 붙이기
    fetch_market_product_list, 
    fetch_market_visit_list, 
    last_past_market_visit, market_reorder_lines, _reorder_items_text,  # [AI 추가] 261104
    _visit_day,  # [AI 추가] 261112 주문 내역: 오늘 이후 방문만 읽기
    save_market_cart_item, fetch_market_cart, update_market_cart_item, delete_market_cart_item,  # [AI 추가] 260929
    submit_market_request, fetch_my_market_requests, 
    _order_item_text, 
    _with_ro, _with_object,  # [AI 추가] 261103
    cancel_market_request_item,  # 장터 주문 취소 [AI 추가] 260929
    change_market_request_item_quantity,  # 장터 주문 수정 [AI 추가] 261103
    _visit_date_text, _merge_history_items, 
)
from app.ai.prompts.prompts_market import MARKET_ORDER_SYSTEM, MARKET_PRODUCT_FILTER_SYSTEM


# # 장터 닫힌 선택지 분류 (Jev) # # [AI 추가] 261007
# 정해진 선택지 중 하나를 고르는 판단은 GPT structured output 대신 TypeSafeClassifier 로 한다 (supervisor 와 같은 방식).
market_classifier = TypeSafeClassifier()

def classify_market_choice(tag: str, choice: Choice, state: dict) -> str:
    print(f"[장터 선택지 분류] (JEV) {tag}")  # [AI 수정] 261105 [market-jev]
    decision = market_classifier.invoke({"state": state, "questions": {tag: choice}})
    answer = decision.choices[tag]
    print(f"[장터 선택지 분류] (JEV) {tag} ->", {"choice": answer.choice, "confidence": answer.confidence})  # [AI 수정] 261105 [market-jev]

    return answer.choice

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
            "capacity": _capacity_of(product),  # [AI 추가] 261113
            "amount": amount,
        })

    return {
        "success": True,
        "cart_id": ((data or {}).get("cart") or {}).get("cart_id"),
        "lines": lines,
    }

def pause_market_order(state: AppState) -> dict:  # [AI 추가] 260929 주문하다가 잠시 다른 기능을 쓰러 갈 때
    """
    담은 물건은 백엔드 장바구니에 이미 있고, 수량을 묻던 상품(market_items_on_hold)도 그대로 둔다.
    "주문하시겠어요?" 확인 단계만 담는 단계로 되돌린다.
    확인 단계를 남겨 두면 다른 질문에 한 "응"이 주문을 확정해 버리기 때문이다.
    돌아와서 "응"이라고 하면 장바구니를 보여주며 확인 질문을 다시 한다.
    """
    if state.get("market_order_phase") is None:
        return {}

    return {
        "market_order_phase": "collecting", 
        "market_confirm": None
    }

# [AI 추가] 261103 끝난 품목 (서버 PATCH 도 이 상태는 마감 전이어도 거절한다: app/api/market_request.py)
MARKET_ITEM_FINISHED = ("CANCELLED", "OUT_OF_STOCK", "RECEIVED", "NOT_RECEIVED")

def _market_item_state(visit: dict, item: dict) -> str:  # "open" (고칠 수 있음) | "closed" (마감돼 고칠 수 없음) | "done" (끝남) [AI 추가] 261103
    """FE 요청(261103): '마감됐다' 를 품목 상태가 아니라 방문의 마감 시각으로 판단한다 (서버·키오스크 화면과 같게).
    주문 내역 API 에는 마감 시각이 없지만, 방문 상태를 서버가 마감 시각으로 계산해 준다
    (요청 받는 중 OPEN 이어도 마감 시각이 지나면 CLOSED: app/api/market.py visit_status).
    그래서 마트가 마감 전에 미리 준비 완료(READY)·마트 전달(SENT)로 바꾼 품목도 마감 전이면 고칠 수 있다."""
    item_code = (item.get("status") or {}).get("code")
    if item_code in MARKET_ITEM_FINISHED:
        return "done"

    visit_code = (visit.get("status") or {}).get("code")
    if visit_code is None:  # 방문 상태가 없으면 (예전 응답·테스트) 예전처럼 품목 상태로 본다
        return "open" if item_code == "REQUESTED" else "closed" if item_code == "SENT" else "done"
    if visit_code == "OPEN":
        return "open"
    if visit_code == "CLOSED":  # 마감됐지만 아직 받지 않은 방문 -> 받는 날 마트 직원에게
        return "closed"
    return "done"  # 방문 완료(DONE)·방문 취소(CANCELLED)

def my_open_market_items(session_token: str | None) -> dict:  # [AI 수정] 261103 취소/수정할 수 있는 내 주문 품목
    """취소·수량 변경을 할 수 있는 내 주문 품목 = 마감 전 방문의, 끝나지 않은 품목 (_market_item_state 가 open).
    마감이 지난 방문의 품목은 키오스크에서 고칠 수 없어 (받는 날 마트 직원에게) closed_items 에 따로 모은다.
    [AI 수정] 261103 FE 요청: 같은 물건이 마감된 방문에도 있으면 짚어 말하려고 개수(sent_count) 대신 이름·방문일을 남긴다."""
    data = fetch_my_market_requests(session_token)
    if data.get("success") is False:
        return data

    products = fetch_market_product_list(session_token)
    if not isinstance(products, list):
        products = []

    # [AI 수정] 260930 주문 내역(_merge_history_items)과 같은 기준으로, 같은 방문일의 같은 상품은 한 줄로 합친다.
    # 취소는 품목(item_id)마다 따로 보내야 하므로 합쳐진 주문들을 parts 에 모아 둔다.
    merged: dict = {}
    closed: dict = {}  # [AI 수정] 261103 마감돼 고칠 수 없는 품목 {name, visit_date, visit_id} (같은 방문의 같은 물건은 한 줄)

    for visit in data.get("visits") or []:
        for item in visit.get("items") or []:
            state = _market_item_state(visit, item)
            name = item.get("product_name") or item.get("requested_name") or "상품"

            if state == "closed":
                key = (visit.get("visit_id") or visit.get("visit_date"), name)
                closed.setdefault(key, {"name": name, "visit_date": visit.get("visit_date"), "visit_id": visit.get("visit_id")})
            if state != "open":
                continue

            is_extra = item.get("expected_unit_price") is None and not item.get("product_id")
            key = (visit.get("visit_id") or visit.get("visit_date"), "extra" if is_extra else "product", name)
            quantity = item.get("quantity") or 0
            part = {
                "item_id": item.get("item_id"),
                "item_version": item.get("item_version", 1),
                "quantity": quantity,
            }

            row = merged.get(key)
            if row is None:
                product = next(
                    (p for p in products if p.get("product_name") == item.get("product_name")),
                    None
                )
                merged[key] = {
                    "item_id": item.get("item_id"),  # 목록에서 이 줄을 고를 때 쓰는 ID (합쳐진 첫 주문의 ID)
                    "name": name + (" (별도 물품)" if is_extra else ""),
                    "quantity": quantity,
                    "unit": _unit_of(product),
                    "capacity": _capacity_of(product),  # [AI 추가] 261113
                    "expected_amount": item.get("expected_amount"),
                    "visit_date": visit.get("visit_date"),
                    "visit_id": visit.get("visit_id"),  # [백엔드 추가] 261028 FE 회신: 취소 후보 목록에 필요
                    "mart_name": visit.get("mart_name"),
                    "parts": [part],
                }
                continue

            row["quantity"] += quantity
            row["parts"].append(part)
            if item.get("expected_amount") is not None:
                row["expected_amount"] = (row["expected_amount"] or 0) + item["expected_amount"]

    return {"success": True, "data": list(merged.values()), "closed_items": list(closed.values())}  # [AI 수정] 261103


# # 장터 라우팅 # #
MARKET_ROUTE_CHOICE = Choice(  # [AI 수정] 261007 GPT MarketDecision -> Jev
    instructions=(
        "농촌 고령자용 키오스크의 이동장터 기능에서 사용자 발화를 어느 세부 기능으로 보낼지 하나만 고른다. "
        "현재 주문 진행 상태(market_order_phase)를 함께 고려한다. "
        "주문 진행 중이라도 장바구니나 방문 일정을 명확하게 요청하면 그 기능을 고른다."
    ),
    criteria={
        "MARKET_PURCHASE": (
            "물건 주문, 구매, 수량 입력·변경, 장보기 요청, 파는 상품을 찾거나 추려 보는 요청 "
            "(예: 라면 있어?, 세제 종류만 보여줘, 계란 두 판 줘). 주문 확인 질문에 대한 답도 포함한다. "
            "'그렇게 하자', '이대로 해', '응', '2개'처럼 현재 주문 문맥에 의존하는 발화도 여기다. "
            "장바구니에 담은 것을 주문하겠다는 말('주문할게', '이대로 주문해줘')도 여기다. "  # [AI 추가] 261028
            "현재 주문 진행 상태가 confirming 일 때 '취소해', '안 살래'는 지금 확인 중인 주문을 하지 않겠다는 답이므로 여기다. "
            "아직 주문 확정 전 장바구니에 물건을 담고, 빼고, 수량을 바꾸는 말은 모두 여기다 "  # [AI 수정] 261123
            "(예: 두부 빼줘, 휴지는 빼자, 휴지 빼는 게 좋겠다, 계란 하나 더, 생수는 1묶음만 할게). "  # [AI 수정] 261123
            "'주문'이라는 말이 있어도 언제 받는지·언제 오는지를 묻는 말은 MARKET_DELIVERY_DATE 다."  # [AI 추가] 261125
        ),
        "MARKET_VISIT": "이동장터 방문 일정 전체를 보는 말 (예: 장터 언제 와?, 이번 달 장터 일정 알려줘)",
        "MARKET_DELIVERY_DATE": (  # [AI 추가] 261125 지금 주문하면 받는 날 하나만
            "지금 주문하면 물건을 언제 받는지, 물건이 언제 오는지·도착하는지 묻는 말. "
            "'주문'이라는 말이 있어도 받는 날을 묻는 것이면 여기다 "
            "(예: 지금 주문하면 언제 받을 수 있어?, 시킨 거 언제 와?, 언제 도착해?, 오늘 주문하면 언제 와?)."
        ),
        "MARKET_CART": (  # [AI 수정] 261123
            "주문 확정 전 장바구니를 보기만 하는 말 (예: 장바구니 보여줘, 담은 거 뭐 있어?). "
            "장바구니 물건을 빼거나 수량을 바꾸는 말은 MARKET_PURCHASE 다."
        ),
        "MARKET_HISTORY": "이미 신청한 주문 내역 확인 (예: 내가 뭐 주문했지, 주문 내역 알려줘)",
        "MARKET_REORDER": (  # [AI 추가] 261104
            "지난번에 산 물건을 그대로 다시 장바구니에 담기 (예: 지난번이랑 똑같이 줘, 저번처럼 주세요, 늘 사던 거 줘). "
            "지난번 주문을 보여 달라는 말은 MARKET_HISTORY, 취소하는 말은 MARKET_CANCEL 이다."
        ),
        "MARKET_CANCEL": (
            "이미 신청한 주문 중 물건을 취소 (예: 계란 주문한 거 취소해줘, 시킨 거 하나 빼줘, 주문 취소할래). "
            "'주문한·시킨·신청한'처럼 이미 주문한 것을 가리키거나 '주문 취소'라고 말할 때만 여기다. "  # [AI 추가] 261123
            "그런 말 없이 '휴지 빼자', '두부 빼줘'처럼 물건만 빼는 말은 장바구니 빼기이므로 MARKET_PURCHASE 다. "  # [AI 추가] 261123
            "단, 주문 확인 중(confirming)에 확인 중인 주문을 하지 않겠다는 답은 MARKET_PURCHASE 다."
        ),
        "MARKET_EDIT": (
            "이미 신청한 주문 중 물건의 개수를 수정 (예: 계란 주문한 거 개수 수정해줘, 시킨 거 개수 바꿔줘, 주문 개수 수정할래). "
            "단, 아직 주문 확정 전인 장바구니 물건의 수량 변경은 MARKET_PURCHASE 다."
        ),
    },
)

# [AI 추가] 261119 「계란은 몇 판 주문하시겠어요?」 뒤의 수량 대답 (「한 판」「두 개 줘」「셋」)
# 전에는 주문 추출 LLM 이 수량만 들은 말로 읽어 「어떤 물건을 한 판 주문하시겠어요?」로 상품을 다시 물었다 (12번 중 11번)
# 주문 수정의 「몇 개로 바꿀까요?」(market_edit_quantity)처럼 대답을 기다리다가 규칙으로 받는다
QUANTITY_ANSWER_TAIL = r"(?:이요|요|입니다|만|씩)?(?:주문할게요|주문할게|주문해줘|주세요|줘요|줘|할게요|할게|살게요|살게|담아줘)?"
DETERMINER_ONLY = {"한", "두", "세", "네", "스무"}  # 단위가 있어야 수가 되는 말 (「네」는 대답일 수 있다)

def quantity_waiting_item(state: AppState) -> Optional[dict]:  # 수량을 묻고 기다리는 상품이 하나면 그 상품 ({"product", "quantity": None})
    if state.get("action") != "market_order_missing_info" or state.get("market_missing_fields") != ["quantity"]:
        return None
    waiting = [item for item in (state.get("market_items_on_hold") or {}).get("items") or [] if not item.get("quantity")]
    return waiting[0] if len(waiting) == 1 else None  # 여럿이면 어느 상품인지 모르므로 LLM 에 맡긴다

def read_quantity_answer(text: str, unit: str) -> Optional[int]:  # 수량만 말한 대답 -> 수. 상품 이름 등 다른 말이 있으면 None
    from app.ai.services.korean_number import KOREAN_NUMBER_PATTERN, normalize_korean_number

    units = "|".join(map(re.escape, sorted({unit, "개"}, key=len, reverse=True)))
    m = re.fullmatch(rf"(?P<num>\d+|{KOREAN_NUMBER_PATTERN})(?P<unit>{units})?{QUANTITY_ANSWER_TAIL}", fast_text(text))
    if not m:
        return None
    if not m.group("unit") and not m.group("num").isdigit() and m.group("num") in DETERMINER_ONLY:
        return None
    count = int(m.group("num")) if m.group("num").isdigit() else normalize_korean_number(m.group("num"))
    return count if count and count > 0 else None

def quantity_answer(state: AppState, text: str, products=None) -> Optional[tuple[dict, int]]:  # 수량 질문의 대답이면 (그 상품, 수)
    item = quantity_waiting_item(state)
    if item is None:
        return None
    if products is None:
        products = fetch_market_product_list(state.get("session_token"))
    products = products if isinstance(products, list) else []
    count = read_quantity_answer(text, _unit_of(_find_product(products, item["product"])))
    return (item, count) if count else None


# # 장터 에이전트 # #
def market_node(state: AppState):
    text = state.get("user_message", "").strip()
    phase = state.get("market_order_phase")

    # [AI 추가] 261119 수량을 물었고 수량만 대답했으면 분류 없이 구매로 (market_purchase_node 가 그 상품에 담는다)
    if quantity_answer(state, text):
        print("[장터 구매] 수량 질문에 대한 대답 (rule-based)")
        return {
            "market_intent": "MARKET_PURCHASE",
            "active_flow": "market"
        }

    # # 주문 취소로 분류 (분류가 필요없는것 먼저 처리해야 속도가 빨라짐)
    if state.get("action") == "market_cancel_selection":  # 취소할 물건을 고르는 단계 ("계란" 같은 답이 구매로 가지 않도록 가장 먼저 본다) [AI 추가] 260929 [AI 수정] 261019
        return {
            "market_intent": "MARKET_CANCEL",
            "active_flow": "market"
        }

    if state.get("action") == "market_cancel_confirm":  # 정말 취소할 것인지 확인받기 [AI 추가] 260929
        selected = state.get("selected_market_cancel") or {}  # [AI 추가] 261102 확인 중인 물건
        decision = classify_market_choice("cancel_confirm", MARKET_CANCEL_CONFIRM_CHOICE, {  # [AI 수정] 261007
            "user_message": text,
            "cancel_target": _order_item_text(selected) if selected else "없음",  # [AI 추가] 261102 다른 물건을 말했는지 알 수 있게
        })

        # [AI 추가] 261102 동의로 분류돼도 취소 목록의 다른 물건을 말했으면 대상을 바꾸는 말이다 ("아니, 11월 7일 계란 취소해줘", "우유 말고 계란")
        # (확인 중인 물건만 다시 말했거나 물건 이름이 없으면 그대로 동의로 둔다. 다시 찾을 때 여러 개면 다시 묻는다)
        if decision == "confirm" and selected:
            mentioned = find_cancel_candidates(read_cancel_mentions(text), state.get("market_cancel_list") or [])
            if any(item["item_id"] != selected.get("item_id") for item in mentioned):
                print("[장터 주문 취소] 확인 중에 다른 물건을 말함: confirm -> modify (rule-based)")  # [AI 수정] 261105 market-cancel
                decision = "modify"

        return {
            "market_intent": "MARKET_CANCEL",
            "market_cancel_confirm": decision,
            "active_flow": "market"
        }

    # # 주문 수정으로 분류 (분류가 필요없는것 먼저 처리해야 속도가 빨라짐) [AI 추가] 261103
    # 새 수량을 묻는 단계도 함께 본다 ("몇 판으로 바꿀까요?" 에 대한 "세 판" 이 구매로 분류되어 장바구니에 담기지 않도록)
    if state.get("action") in ("market_edit_selection", "market_edit_quantity"):  # 수정할 물건을 고르는 단계 ("계란" 같은 답이 구매로 가지 않도록 가장 먼저 본다) [AI 추가] 260929 [AI 수정] 261019
        return {
            "market_intent": "MARKET_EDIT",
            "active_flow": "market"
        }

    if state.get("action") == "market_edit_confirm":  # 정말 수정할 것인지 확인받기
        selected = state.get("selected_market_edit") or {}  # 확인 중인 물건
        decision = classify_market_choice("edit_confirm", MARKET_EDIT_CONFIRM_CHOICE, {
            "user_message": text,
            "edit_target": _order_item_text(selected) if selected else "없음",  # 다른 물건을 말했는지 알 수 있게
        })

        # 동의로 분류돼도 수정 목록의 다른 물건을 말했으면 대상을 바꾸는 말이다 ("아니 계란 개수 바꿔줘") (취소와 같게)
        # (말한 물건에 확인 중인 물건이 들어 있으면 동의로 둔다: 같은 이름이 다른 날짜에도 있어 "응 쌀 세 개로" 가 둘 다에 맞는 경우.
        #  물건 이름이 없어도 동의로 둔다. "N개로" 는 새 수량이라 대상을 줄이는 데 쓰지 않는다)
        if decision == "confirm" and selected:
            mentions, new_quantity = read_edit_mentions(text)
            mentioned = find_cancel_candidates(mentions, state.get("market_edit_list") or [])
            if mentioned and all(item["item_id"] != selected.get("item_id") for item in mentioned):
                print("[장터 주문 수정] 확인 중에 다른 물건을 말함: confirm -> modify (rule-based)")  # [AI 수정] 261105 [market-edit]
                decision = "modify"
            # 확인 중인 것과 다른 수량을 말하면 ("쌀 두 개로 해줘" 인데 3포대로 확인 중) 확인 중이던 수량으로 바꾸지 않고 다시 찾는다
            elif new_quantity is not None and new_quantity != selected.get("new_quantity"):
                print("[장터 주문 수정] 확인 중에 다른 수량을 말함: confirm -> modify (rule-based)")  # [AI 수정] 261105 [market-edit]
                decision = "modify"

        return {
            "market_intent": "MARKET_EDIT",
            "market_edit_confirm": decision,
            "active_flow": "market"
        }

    # [AI 추가] 261104 재구매로 분류 「지난번이랑 똑같이 줘」는 분류 없이 바로 재구매로 보낸다
    # (구매로 가면 주문 추출 LLM 이 「지난번」을 상품 이름으로 읽는다. 확인 중(confirming)에 해도 재구매로 담고 다시 묻는다)
    if is_market_reorder(text):
        print("[장터 재주문] (rule-based)")  # [AI 수정] 261105 market-fastpath (라우팅 없이)
        return {
            "market_intent": "MARKET_REORDER",
            "active_flow": "market"
        }

    # # 구매로 분류
    # "장터 물건 보여줘" 처럼 상품 목록만 보는 말은 분류할 것 없이 구매(목록)로 보낸다 [AI 추가] 261007
    # [AI 수정] 261016 "장터 가서 물건 사고 싶어" 처럼 상품을 말하지 않은 장보기 말도 구매(목록)로 보낸다
    if parse_market_search(text) == MARKET_BROWSE or is_market_shopping_start(text):
        print("[장터 목록 확인] 상품 목록 (rule-based)")  # [AI 수정] 261105 [market-fastpath] generic product browse (route skipped) : 규칙으로 처리, 라우팅 생략
        return {
            "market_intent": "MARKET_PURCHASE",
            "active_flow": "market"
        }

    intent = classify_market_choice("route", MARKET_ROUTE_CHOICE, {  # [AI 수정] 261007 의도 분류
        "user_message": text,
        "market_order_phase": phase or "없음",
    })

    # [AI 추가] 261016 장바구니·담은 물건을 말하지 않았으면 장바구니로 보내지 않고 구매로 본다
    if intent == "MARKET_CART" and not MARKET_CART_WORD_RE.search(re.sub(r"\s", "", text)):
        print("[장터 라우팅] 장바구니·담은 물건을 말하지 않음 -> 구매로 취급 (rule-based)")  # [AI 수정] 261105 [market-route] MARKET_CART without cart words -> MARKET_PURCHASE
        intent = "MARKET_PURCHASE"


    # 구매가 아닌 기능(취소·주문 내역·장바구니·장터 방문 일정)을 잠시 쓰러 가도 담아 둔 물건은 남긴다.
    if intent != "MARKET_PURCHASE":  # [AI 추가] 260929
        return {
            **pause_market_order(state),
            "market_intent": intent,
            "active_flow": "market"
        }

    return {
        "market_intent": intent,  # 장터 의도 분류
        "active_flow": "market"
    }

def route_after_market(state: AppState):  # MARKET_PURCHASE, MARKET_VISIT, MARKET_DELIVERY_DATE, MARKET_CART
    return state.get("market_intent")


# # 구매 # #
class MarketOrderItem(BaseModel):  # 주문 정보 추출 모델
    product: str
    quantity: Optional[int] = None  # 사용자가 말한 수량 (이미 담긴 상품이면 set_total 이 아닐 때 그만큼 더한다) [AI 수정] 261028
    # [AI 수정] 261126 remove(bool) -> remove_quantity: 빼는 말도 더하는 말과 같이 수량으로 받는다 ("한 개 빼줘" -> 1)
    # 수량 없이 "빼줘"·"전부 빼줘"는 0개로 맞추는 말이라 quantity=0, set_total=true 로 받는다
    remove_quantity: Optional[int] = None  # 장바구니에서 이만큼 뺀다 (장바구니 수량에서 빼는 계산은 코드가 한다)
    set_total: bool = False  # True: 최종 수량을 정해 주는 말 ("3개로 바꿔줘", "1개로 줄여줘", "0개로 해줘") [AI 추가] 261028

class MarketOrderInfo(BaseModel):
    items: list[MarketOrderItem] = Field(default_factory=list)
    wants_search: bool = False  # [AI 추가] 260929 True: 주문이 아니라 상품을 찾거나 목록을 추려 달라는 말
    wants_confirm: bool = False  # [AI 추가] 261028 True: 상품을 말하지 않고 담은 것을 주문·확정하겠다는 말 ("주문할게"); LLM 판단
    missing_product_quantity: Optional[str] = None  # [AI 추가] 261031 상품 없이 수량만 말했을 때 들은 수량 ("한 묶음 주문해줘" -> "한 묶음")

market_order_model = model.with_structured_output(MarketOrderInfo)

# [AI 추가] 261115 FE 요청(261109 2번): 방문 일정 문제로 담기를 거절당하면 상품 문제가 아니므로 따로 안내한다 (D-01 안내 창과 같은 말)
MARKET_VISIT_CLOSED_CODES = ("VISIT_NOT_OPEN", "ORDER_DEADLINE_PASSED")  # 요청 받는 방문 없음 / 마감 지남

def market_visit_closed_response(**extra) -> dict:  # [AI 추가] 261115 ai.py 이동표에서 D-01
    return {**extra, "action": "MARKET_VISIT_CLOSED", "response": "지금은 신청 받는 날이 없어요. 다음 방문이 정해지면 담을 수 있어요."}  # 신청 받는 방문이 없거나 마감이 지나서 장바구니에 담지 못했을 때 보내는 답

def has_open_market_visit(session_token: str | None) -> bool:  # [AI 추가] 261116 신청 받는 방문(OPEN, 마감 전)이 있는지
    # 서버 방문 상태(status.code: 마감 시각이 지나면 CLOSED)로 본다.
    # 일정을 못 불러왔거나 상태가 없는 방문이 있으면 (모의 데이터) 막지 않는다 — 담을 때 백엔드가 다시 확인한다.
    visits = fetch_market_visit_list(session_token)
    if not isinstance(visits, list):
        return True
    codes = [(v.get("status") or {}).get("code") for v in visits]
    return any(code in ("OPEN", None) for code in codes)

def apply_to_market_cart(state: AppState, extracted: list[MarketOrderItem], products: list[dict], cart_lines: list[dict]) -> tuple[list[dict], list[str], bool, list[str]]:
    # 말한 상품을 장바구니에 바로 반영한다. (수량을 모르는 상품, 안내할 문제, 방문 일정이 닫혀 못 담았는지, 뺀 상품 이름) 를 돌려준다.  # [AI 수정] 261115 세 번째 값 [AI 수정] 261123 네 번째 값
    pending = list((state.get("market_items_on_hold") or {}).get("items") or [])  # 수량을 아직 몰라 담지 못하고 기다리는 상품 목록 ({"product", "quantity": None})
    problems = []  # 사용자에게 알릴 문제 목록 (장터에 없는 상품, 어느 상품인지 다시 묻는 말, 담기·빼기 실패)
    removed_from_cart = []  # [AI 추가] 261123 장바구니에서 뺀 상품 목록 (「휴지를 뺐어요」라고 말하기 위해)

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
        current = (line["quantity"] or 0) if line else 0  # [AI 추가] 261126 지금 장바구니 수량

        # [AI 수정] 261126 목표 수량을 정한다: 빼기(기존 - n) / 맞추기(n, 0개로 포함) / 더하기(기존 + n)
        if item.remove_quantity:  # 「한 개 빼줘」「2개 줄여줘」
            if line is None:
                problems.append(f"{_with_topic(name)} 장바구니에 없어요.")
                continue
            quantity = current - item.remove_quantity

        # 수량을 말하지 않았으면 담지 않고 물어본다 (이미 담긴 상품은 그대로 둔다)
        elif item.quantity is None:
            if line is None:
                pending.append({"product": name, "quantity": None})
            continue

        elif item.set_total:  # 「5개로 해줘」「0개로 해줘」「빼줘」(= 0개로)
            quantity = item.quantity

        else:  # [AI 수정] 261028 「하나 더」「3개 늘려줘」: 그만큼 더한다 (새 상품이면 current 가 0 이라 그 수량을 담는다)
            quantity = current + item.quantity

        # [AI 수정] 261126 0개 이하가 되면 장바구니에서 뺀다 (「0개로 해줘」「빼줘」, 담긴 것보다 많이 빼기). 장바구니에 없으면 할 일 없음
        if quantity <= 0:
            if line:
                result = delete_market_cart_item(line["cart_item_id"], state.get("session_token"))
                if result.get("success") is False:
                    problems.append(result.get("user_message", f"{name}을 빼지 못했어요."))
                else:
                    removed_from_cart.append(name)  # [AI 추가] 261123
            continue

        if line:
            result = update_market_cart_item(line["cart_item_id"], quantity, state.get("session_token"))
        else:
            result = save_market_cart_item(
                member_id=state.get("member_id"),
                visit_id=state.get("visit_id"),
                product=product,
                quantity=quantity,  # [AI 수정] 261126 item.quantity -> quantity
                session_token=state.get("session_token"),
            )

        if result.get("success") is False:
            if result.get("error_code") in MARKET_VISIT_CLOSED_CODES:  # [AI 추가] 261115 다른 상품도 똑같이 막히므로 더 담아 보지 않는다
                return pending, problems, True, removed_from_cart
            problems.append(result.get("user_message", f"{name}을 장바구니에 담지 못했어요."))

    return pending, problems, False, removed_from_cart  # [AI 수정] 261115 [AI 수정] 261123 removed_from_cart

def market_removed_text(removed: list[str]) -> str:  # [AI 추가] 261123 ["휴지", "두부"] -> "휴지, 두부를 뺐어요." (뺀 것이 없으면 그냥 빈칸 "")
    return f"{_with_object(', '.join(removed))} 뺐어요." if removed else ""

# 상품 검색 [AI 추가] 260929
class MarketProductFilter(BaseModel):
    keywords: list[str] = Field(default_factory=list)  # 하나라도 상품 이름에 들어가면 보여준다

market_product_filter_model = model.with_structured_output(MarketProductFilter)
def extract_market_product_filter(text: str, products: list[dict]) -> MarketProductFilter:
    names = ", ".join(p.get("product_name", "") for p in products)
    print("[상품 검색] 상품 목록에서 검색어 추출 (LLM)")  # [AI 추가] 261007 [AI 수정] 261021 semantic product filter fallback [AI 수정] 261105 (이름으로 못 찾아 LLM 사용)
    found = market_product_filter_model.invoke([
        {"role": "system", "content": MARKET_PRODUCT_FILTER_SYSTEM},
        {"role": "user", "content": f"[파는 상품]\n{names}\n\n사용자 발화: {text}"},
    ])
    found.keywords = [k.strip() for k in found.keywords if k and k.strip()]
    return found

def matches_market_product_filter(product: dict, f: MarketProductFilter) -> bool:
    text = compact(product.get("product_name")) + compact(product.get("category")) + compact(product.get("spec_note"))
    # [백엔드 수정] 260930 — "물 있어?"처럼 화면 표시명과 겹치는 글자가 없는 구어체로 찾아도 되게 별칭 적용
    return any(compact(_normalize_product_name(keyword)) in text for keyword in f.keywords)

def market_product_list_response(state: AppState, shown: list[dict], heading: str) -> dict:  # [AI 추가] 261007 [AI 수정] 261016
    lines = [heading]
    lines.extend(_product_line(i, product) for i, product in enumerate(shown, 1))
    # [AI 수정] 261016 마지막 안내 문장은 소리로도 읽어야 해서 따로 둔다
    closing = "어떤 상품을 주문하시겠어요?" if state.get("member_id") else "주문은 본인 확인을 하신 뒤에 할 수 있어요."
    lines.append(closing)

    return {
        "response": "\n".join(lines),  # 화면·자막·테스트에는 상품 목록까지 전부 보여준다
        "speech": [heading, closing],  # [AI 추가] 261016 소리로는 첫 문장과 마지막 질문만 읽는다 (상품 목록은 화면에 보인다)
        "action": "OPEN_MARKET_PRODUCT_LIST",
        "market_product_list": shown,
    }

MARKET_NOT_SOLD = "장터에 들어와있지 않아요."  # [AI 추가] 261008

def search_market_products(state: AppState, products: list[dict], text: str) -> dict:
    # 찾는 상품이 있으면 추린 목록을, 장터에 없으면 없다는 안내를, 찾는 상품을 말하지 않았으면 전체 목록을 보여준다.
    # [AI 수정] 261007 상품 이름으로 찾을 수 있으면 rule-based로 찾고, "마실 거"처럼 뜻으로 묶은 말만 LLM 으로 읽는다.
    # [AI 추가] 261125 FE 회신: 화면(isPricedProduct)에 안 나오는 가격 미정 상품은 읽지 않는다 (읽은 번호 = 화면 번호)
    # 서버는 expected_unit_price 를 price_hint 로 채우고(app/api/market.py), 모의 데이터에는 price_hint 만 있다. _product_line 도 price_hint 가 없으면 오류가 난다
    products = [p for p in products if p.get("price_hint") is not None]  # 가격이 없는 물건은 제외
    products_found = find_market_products(text, products)
    if products_found == MARKET_BROWSE:
        print("[장터] 상품 찾기 (rule-based)")  # [AI 수정] 261105 [market-fastpath] generic product browse
        return market_product_list_response(state, products, "현재 주문 가능한 상품이에요.")

    if products_found is not None and products_found.products:
        print("[장터] 상품 이름 검색 (rule-based)", products_found.keywords)  # [AI 수정] 261105 [market-fastpath] exact product search
        keywords = products_found.keywords
    else:
        keywords = extract_market_product_filter(text, products).keywords  # [AI 수정] 261008
        # [AI 수정] 261008 상품을 묻는 말인데 LLM 이 검색어를 비우면 사용자가 말한 말로 찾는다 ("떡 있나?" -> "떡")
        if not keywords and products_found is not None:
            keywords = products_found.keywords
        if not keywords:
            return market_product_list_response(state, products, "현재 주문 가능한 상품이에요.")

    # [AI 추가] 261008
    found_by_keyword = {k: [p for p in products if matches_market_product_filter(p, MarketProductFilter(keywords=[k]))] for k in keywords}
    found_ids = {id(p) for matched in found_by_keyword.values() for p in matched}
    found = [p for p in products if id(p) in found_ids]
    missing = [k for k, matched in found_by_keyword.items() if not matched]

    # 찾는 물건이 장터에 하나도 없으면 없다고 말한다 [AI 수정] 261008
    if not found:
        return {
            "response": f"해당 물건은 {MARKET_NOT_SOLD}",
            "action": "OPEN_MARKET_PRODUCT_LIST",
            "market_product_list": [],
            "searched_product_ids": [],  # [AI 추가] 261125 찾았는데 0건 -> D-01 "찾는 물건이 없어요"
        }

    condition = "·".join(k for k in keywords if k not in missing)
    response = market_product_list_response(state, found, f"'{condition}'에 맞는 상품이에요.")
    response["searched_product_ids"] = [p["product_id"] for p in found]  # [AI 추가] 261125 읽어 준 번호 순서 그대로 -> D-01 이 그 상품만 보여 준다
    if missing:  # 일부만 있으면 없는 물건을 먼저 알려 준다 ("떡이랑 라면 있어?")
        not_sold = f"{_with_topic(', '.join(missing))} {MARKET_NOT_SOLD}"  # [AI 수정] 261016 화면 문장과 읽기 문장에 같이 쓰려고 따로 둔다
        response["response"] = f"{not_sold}\n" + response["response"]
        response["speech"] = [not_sold, *response["speech"]]  # [AI 추가] 261016 없는 물건 안내도 소리로 읽는다
    return response

# ── 장터 상품 fast path [AI 추가] 261007 ──────────────────────────
# 목록·상품 검색은 상품 API 결과를 Python 으로 추리기만 하면 되므로 LLM 을 부르지 않는다.
# 아는 말(장터·물건·보여줘·있어…)을 지우고 남은 말이 없으면 전체 목록, 남은 말이 모두 상품 이름에 맞으면 그 상품.
# 수량·주문하는 말이 있으면 None (주문 추출 LLM 이 읽는다). 상품 이름에 없는 말("마실 거")이 남으면 LLM 검색으로 넘긴다.
MARKET_BROWSE = "browse"

class MarketSearch(NamedTuple):
    keywords: list[str]  # 사용자가 찾은 상품 말 ("라면", "세제")
    products: list[dict]  # Python 으로 찾은 상품. 하나라도 못 찾은 말이 있으면 [] (LLM 검색으로 넘긴다)

def products_keyword(keyword: str, products: list[dict]) -> tuple[str, list[dict]]:
    # 말 그대로 먼저 찾고, 없으면 조사를 떼고 찾는다 ("라면이랑" -> "라면"). 별칭("물" -> "생수")은 matches_market_product_filter 가 적용한다
    for candidate in dict.fromkeys((keyword, _strip_particle(keyword))):
        list_filter = MarketProductFilter(keywords=[candidate])
        found = [p for p in products if matches_market_product_filter(p, list_filter)]
        if found:
            return candidate, found
    return keyword, []

def find_market_products(text: str, products: list[dict]) -> str | MarketSearch | None:
    parsed = parse_market_search(text)
    if parsed is None or parsed == MARKET_BROWSE:
        return parsed

    keywords, found_ids = [], set()
    for keyword in parsed:
        keyword, matched = products_keyword(keyword, products)
        if not matched:  # 상품 이름에 없는 말 ("마실", "생활용품") -> 뜻으로 찾아야 하므로 LLM 검색으로
            return MarketSearch(keywords=parsed, products=[])
        keywords.append(keyword)
        found_ids.update(id(p) for p in matched)

    return MarketSearch(keywords=keywords, products=[p for p in products if id(p) in found_ids])  # 상품 목록 순서대로

MARKET_COUNT_WORDS = ("하나", "둘", "셋", "넷", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열")
MARKET_UNITS = ("개", "판", "팩", "병", "봉지", "봉", "묶음", "박스", "포대", "포", "마리", "통", "캔", "롤", "용기", "근", "키로", "kg")
MARKET_ORDER_HINT_RE = re.compile(  # 수량이나 주문·변경을 말하면 검색이 아니다 (공백을 뺀 발화에 쓴다)
    r"\d"
    rf"|(?:{_fast_alternation(MARKET_COUNT_WORDS)})(?:{_fast_alternation(MARKET_UNITS)})"
    r"|하나|둘|셋|더|주문|살래|살게|사줘|사고싶|시킬|시켜|구매|구입|담아|담을|넣어|추가|빼|바꿔|줄여|늘려"
    r"|(?<!보여)(?<!알려)(?<!찾아)(?:줘|주세요|줄래|주라)"
)
MARKET_SEARCH_MARKER_RE = re.compile(r"있|없|보여|알려|찾아|뭐|무엇|무슨|어떤|목록|종류|파는|팔|판매|들어왔|들어온")
MARKET_ENDING_RE = re.compile("(?:" + _fast_alternation((  # 말 끝에 붙는 서술어
    "보여줘봐", "보여주세요", "보여줘요", "보여줄래", "보여줘", "보여봐", "보여",
    "알려주세요", "알려줘요", "알려줄래", "알려줘", "찾아줘", "찾아봐",
    "있어요", "있나요", "있습니까", "있는지", "있는가", "있을까", "있어", "있나", "있니", "있냐", "있지", "있음", "있는",
    "없어요", "없나요", "없어", "없나", "없니", "없냐",
    "들어왔는지", "들어왔어", "들어왔나", "들어온", "봐", "요", "좀",
)) + ")$")
MARKET_PARTICLE_RE = re.compile("(?:" + _fast_alternation((
    "이랑", "하고", "에서", "에는", "에도", "은", "는", "이", "가", "을", "를", "도", "만", "에", "랑", "과", "와", "들",
)) + ")$")
MARKET_FILLER = {  # 상품 목록 요청에서 찾는 상품이 아닌 말
    "오늘", "지금", "현재", "요즘", "이번", "우리", "마을", "여기", "혹시", "한번", "그럼", "그러면", "그리고", "또",
    "장터", "이동장터", "시장", "장", "상품", "물건", "물품", "제품", "목록", "종류", "전체", "전부", "다", "모두",
    "뭐", "뭐가", "뭐뭐", "무엇", "뭔지", "뭔가", "무슨", "어떤", "어떤거", "어떤게", "거", "것", "게", "건",
    "파는", "팔고", "파나", "팔아", "판매", "판매하는", "새로", "새로운", "살", "수", "살수", "들어온", "좀",
}

def _strip_ending(word: str) -> str:
    while word and (m := MARKET_ENDING_RE.search(word)):
        word = word[:m.start()]
    return word

def _strip_particle(word: str) -> str:
    stripped = MARKET_PARTICLE_RE.sub("", word)
    return stripped or word

# ── 상품을 말하지 않은 장보기 말 [AI 추가] 261016 ──────────────────────────
# "장터 가서 물건 좀 사고 싶다", "장 보러 왔어" 처럼 사겠다는 말만 있고 상품·수량이 없으면 주문 단계와 상관없이 전체 상품 목록을 보여준다.
# 주문 중(awaiting_product·collecting)에 이 말을 주문 추출로 보내면 아무것도 못 읽어 장바구니 확인으로 넘어가
# "장바구니가 비어 있어요" 가 나오고 상품 목록 화면으로 가지 않았다.
# 확인 질문에 대한 "살래"·"살게" 를 장보기로 잘못 읽지 않도록 장터·물건 같은 말이 함께 있을 때만 본다.
MARKET_SHOPPING_VERB_RE = re.compile(r"사고싶|사고파|살래|살게|살까|사려|사러|사야|사볼|장보|장봐|쇼핑")
MARKET_SHOPPING_ANCHOR_RE = re.compile(r"장터|시장|물건|물품|상품|장보|장봐|장을|장좀|쇼핑")
MARKET_SHOPPING_MOVE_RE = re.compile(r"(?:가서|가고|와서)$")  # "장터가서" -> "장터"
MARKET_SHOPPING_FILLER = {"가서", "가", "가고", "와서", "보러", "보고", "보려고", "볼래", "왔어", "왔다", "왔는데", "싶다", "싶어", "싶은데", "싶네", "하려고", "하고", "사고"}

MARKET_CART_WORD_RE = re.compile(r"바구니|카트|담은|담긴|담았|담아둔|담아놓|담아놨|고른|골라둔|골라놓")  # 장바구니는 장바구니·담은 물건을 말했을 때만 보여준다 [AI 추가] 261016

# ── 「지난번과 같아요」 재구매 말 [AI 추가] 261104 ──────────────────────────
# 「지난번이랑 똑같이 줘」 「저번처럼 주세요」 「지난번 거 그대로」 「늘 사던 거 줘」 「지난번에 산 거 또 살래」
# 「전에 말한 대로 해줘」 같은 주문 중의 말이 걸리지 않도록 「전에」는 산·시킨·주문한 과 붙을 때만 본다.
MARKET_REORDER_RE = re.compile(
    r"(인전|모냐침|모냐참|아연치|아연시|아연새|얼마전|개핏방|개핏밤|엊그제|지난번|저번|전번|전에산|전에샀|전에시킨|전에시켰|전에주문|전에구매)\S*(똑같|같아|같이|같게|같은|그대로|또|다시|처럼)"  # [AI 추가] 261105 수정
    r"|(늘|매번|맨날|항상|자주)(사던|샀던|시키던|주문하던)"
)
# 「지난번 주문 보여 줘」(주문 내역) 「지난번 거 취소해 줘」(취소)는 지금 흐름 그대로 둔다
MARKET_REORDER_STOP_RE = re.compile(r"보여|알려|내역|뭐였|뭐샀|뭐시켰|확인|취소|빼|공지|소식|품앗이|일손")

def is_market_reorder(text: str) -> bool:
    compact_text = re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")
    return bool(MARKET_REORDER_RE.search(compact_text)) and not MARKET_REORDER_STOP_RE.search(compact_text)

def is_market_shopping_start(text: str) -> bool:
    compact_text = re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")
    if not (MARKET_SHOPPING_VERB_RE.search(compact_text) and MARKET_SHOPPING_ANCHOR_RE.search(compact_text)):
        return False

    # 아는 말(장터·물건·사고 싶다…)을 지우고 남는 말이 있으면 상품이나 수량을 말한 것이다 ("장터에서 계란 사고 싶어")
    for token in re.sub(r"[^0-9A-Za-z가-힣\s]", " ", text).split():
        word = _strip_ending(MARKET_SHOPPING_MOVE_RE.sub("", token))
        word = MARKET_SHOPPING_MOVE_RE.sub("", word)
        if (not word or MARKET_SHOPPING_VERB_RE.match(word)
                or {word, _strip_particle(word)} & (MARKET_FILLER | MARKET_SHOPPING_FILLER)):
            continue
        return False
    return True

def parse_market_search(text: str) -> str | list[str] | None:
    # MARKET_BROWSE (전체 목록) / 찾는 상품 말 목록 (상품 검색) / None (주문이거나 알 수 없음)
    compact_text = re.sub(r"[^0-9A-Za-z가-힣]", "", text or "")
    if not compact_text or MARKET_ORDER_HINT_RE.search(compact_text):
        return None
    if not MARKET_SEARCH_MARKER_RE.search(compact_text):  # 묻거나 보여 달라는 말이 없으면 검색인지 알 수 없다
        return None

    keywords = []
    for token in re.sub(r"[^0-9A-Za-z가-힣\s]", " ", text).split():
        word = _strip_ending(token)
        if not word or word in MARKET_FILLER or _strip_particle(word) in MARKET_FILLER:
            continue
        keywords.append(word)

    return keywords or MARKET_BROWSE

def collect_market_order(  # [AI 수정] 260930, 261007
    state: AppState, products: list[dict], text: str, shown: list[dict], first_turn: bool = False,
    extracted: Optional["MarketOrderInfo"] = None  # [AI 추가] 261119 extracted: 규칙으로 이미 읽었으면 LLM 을 부르지 않는다
) -> dict | None:
    # 발화에서 상품과 수량을 읽어 장바구니에 반영한다.
    # first_turn=True (장보기 첫마디) 일 때는 장터에서 파는 상품을 하나도 말하지 않았으면 None 을 돌려주고, 부른 쪽이 평소처럼 상품 목록을 보여준다.
    current_order = state.get("market_items_on_hold", {}) or {"items": []}

    # 지금 장바구니 (담긴 상품의 수량 변경·빼기를 알아듣기 위해) [AI 추가] 260929
    cart = load_market_cart(state, products)

    if cart.get("success") is False:  # 장바구니를 불러오지 못함
        if first_turn:
            return None

        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": cart.get("user_message", "장바구니를 불러오지 못했어요."),
            "market_order_phase": "awaiting_product",
        }

    current_cart = "\n".join(  # [AI 수정] 261021
        f'- {line["name"]} {line["quantity"]}{line["unit"]}' for line in cart["lines"]
    ) or "(비어 있음)"

    # 화면에 번호를 붙여 보여준 상품 ("2번 두 개" 를 알아듣기 위해) [AI 추가] 260929
    # 첫마디에는 아직 보여준 목록이 없으므로 전체 상품을 준다 ("물" 을 "생수" 로 알아듣기 위해) [AI 수정] 260930
    shown_text = "\n".join(
        f'{i}번: {p.get("product_name", "")}'
        for i, p in enumerate(shown, 1)
    ) or "(없음)"

    if extracted is not None:  # [AI 추가] 261119
        result = extracted
    else:
        print("[장터 주문] 사용자 발화에서 주문할 물건·수량 정보 추출 (LLM)")  # [AI 추가] 261007 [AI 수정] 261021 order extraction : LLM으로 추출 (규칙으로 못찾음)
        result = market_order_model.invoke([
            {"role": "system", "content": MARKET_ORDER_SYSTEM},
            {
                "role": "user",
                "content": f"""
[장바구니]
{current_cart}

수량을 아직 말하지 않은 상품:
{current_order}

사용자에게 번호를 붙여 보여준 상품:
{shown_text}

사용자 발화:
{text}
"""  # [AI 수정] 260929
            }
        ])

    # [AI 추가] 261028 상품 없이 "주문할게" 라고 하면 담지 않고 장바구니 확정 질문으로 간다 (route_after_market_purchase -> confirm)
    if result.wants_confirm and not result.items:  # 확정하려고 하고, 상품이 없음
        return {
            "active_flow": "market",
            "market_items_on_hold": current_order,  # 수량을 말하지 않은 현재 물간
            "market_order_phase": "checkout_requested",  # 장바구니 확정 질문으로
        }

    # [AI 추가] 261031 상품 없이 수량만 말하면 ("한 묶음 주문해줘", STT 가 앞의 "생수" 를 놓친 경우) 짐작하지 않고 물건을 묻는다
    # (전에는 이 말을 "주문할게" 로 보고 확정 질문이나 "장바구니가 비어 있어요" 로 넘어가는 문제 해결)
    if result.missing_product_quantity and not result.items and not result.wants_search:  # 상품없이 수량만 말함, 물건이 없음, 물건을 찾으려는 목적이 아님
        return {
            **({"active_flow": "market", "market_product_list": shown, "market_opened": True} if first_turn else {}),  # [AI 수정] 261115 market_opened
            # 다음 말이(수량만 말하고 나서) "생수" 뿐이어도 들은 수량으로 담도록 넘긴다 (다음 턴에 {"items": ...} 로 덮여 사라진다)
            "market_items_on_hold": {**current_order, "quantity_without_product": result.missing_product_quantity.strip()},
            "market_order_phase": "awaiting_product",  # 다음 말에서 물건을 받아 담는다
            "action": "market_order_missing_info",
            "response": f"어떤 물건을 {result.missing_product_quantity.strip()} 주문하시겠어요?",
        }

    if first_turn:
        # 상품을 하나도 말하지 않았으면 ("장보고 싶어") 목록부터 보여준다.
        # [AI 수정] 261007 "계란 살래" 처럼 상품만 말했으면 수량을 추측하지 않고 check_order 에서 몇 개인지 묻는다
        # [AI 수정] 261008 장터에 없는 상품 ("떡 두 개 줘") 은 apply_to_market_cart 가 없다고 안내한다
        if not result.wants_search and not result.items:
            return None

    # 주문이 아니라 상품을 찾는 말이면 ("세제만 보여줘") 담아 둔 주문은 그대로 두고 목록을 추려 보여준다 [AI 추가] 260929
    if result.wants_search:
        return {  # [AI 수정] 261008
            **search_market_products(state, products, text),
            **({"active_flow": "market", "market_items_on_hold": {"items": []}} if first_turn else {}),  # [AI 추가] 261007
            "market_order_phase": "awaiting_product",
        }

    # 상품과 수량이 정해진 것은 바로 장바구니에 담는다 [AI 수정] 260929
    pending, problems, visit_closed, removed = apply_to_market_cart(state, result.items, products, cart["lines"])  # [AI 수정] 261115 visit_closed [AI 수정] 261123 removed

    # 첫마디에 바로 담은 경우 주문 흐름을 연다 [AI 추가] 260930
    # [AI 수정] 261115 market_opened: 이번 턴에 공동구매를 막 열었다는 표시. 화면이 정해지지 않은 답(수량 묻기 등)이면 ai.py 가 D-01 로 보낸다 (FE 요청 261109 1번)
    opened = {"active_flow": "market", "market_product_list": shown, "market_opened": True} if first_turn else {}

    # [AI 추가] 261115 방문 일정이 없거나 마감이라 못 담았으면 「다른 상품을 말씀해 주세요」 없이 일정 문제만 말한다 (FE 요청 261109 2번)
    if visit_closed:
        return market_visit_closed_response(**opened, market_items_on_hold={"items": pending}, market_order_phase="awaiting_product")

    # 담지 못한 상품이 있으면 알려 주고 다음 말을 기다린다 (담은 것은 장바구니에 남아 있다)
    if problems:
        return {
            **opened,
            "market_items_on_hold": {"items": pending},
            "market_order_phase": "awaiting_product",
            "action": "market_order_missing_info",
            "response": "\n".join(
                ([market_removed_text(removed)] if removed else [])  # [AI 추가] 261123 같이 뺀 것이 있으면 먼저 말한다
                + problems + ([] if problems[-1].endswith("?") else ["다른 상품을 말씀해 주세요."])
            ),  # [AI 수정] 261008 이미 묻고 있으면 덧붙이지 않는다
        }

    return {
        **opened,
        "market_items_on_hold": {"items": pending},  # [AI 수정] 260929
        "market_order_phase": "collecting",
        "market_removed_items": removed,  # [AI 추가] 261123 check_market_purchase_node 가 「~를 뺐어요」라고 말한다
        "action": None,
        "response": "",
    }

# 상품 주문 노드
def market_purchase_node(state: AppState):  # [AI 수정] 261017
    text = state.get("user_message", "").strip()
    phase = state.get("market_order_phase")

    session_token = state.get("session_token")
    shopping = is_market_shopping_start(text)  # [AI 추가] 261016 상품을 말하지 않은 장보기 말이면 늘 전체 상품 목록

    if phase == "confirming" and not shopping:  # [AI 수정] 261016 확인 중이어도 장보기 말이면 아래에서 목록을 다시 보여준다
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

        # [AI 추가] 261116 FE 회신(dfbe91a): 
        # 회원이 장을 보려는데 ("우유 사고 싶어", "장 보러 왔어") 신청 받는 방문이 없으면 "몇 개?"로 묻지 않고 바로 안내한다. (D-01 의 "신청 받는 날이 없어요" 창과 말을 맞춘다)
        # 상품 찾기("라면 있어?")는 그대로 답한다
        if state.get("member_id") and parse_market_search(text) is None and not has_open_market_visit(session_token):
            return market_visit_closed_response(active_flow=None)

        # [AI 추가] 261016 상품을 말하지 않은 장보기 말은 주문 추출 LLM 없이 바로 전체 목록
        if shopping:
            listing = None

        # [AI 수정] 261007 목록·상품 검색 ("장터 물건 보여줘", "라면 있어?") 은 주문 추출 LLM 을 부르지 않는다
        elif parse_market_search(text) is not None:
            listing = search_market_products(state, products, text)

        # [AI 추가] 260930 첫마디에 상품과 수량을 같이 말했으면 ("계란 하나, 우유 하나 시킬래")
        # 목록만 보여주고 다시 묻지 않고 바로 장바구니에 담는다. 주문은 회원만 할 수 있다.
        elif state.get("member_id"):
            ordered = collect_market_order(state, products, text, shown=products, first_turn=True)
            if ordered is not None:
                return ordered
            listing = None  # 주문할 상품을 말하지 않았다 ("장 보러 왔어") -> 전체 목록

        # 비회원이 상품을 말했으면 ("계란 두 판 살래") 추린 목록으로 시작한다 [AI 추가] 260929
        else:
            listing = search_market_products(state, products, text)

        listing = listing or market_product_list_response(state, products, "현재 주문 가능한 상품이에요.")  # [AI 수정] 261007

        # [백엔드 수정] 비회원(본인 확인 전)은 상품만 볼 수 있고 주문(장바구니)은 회원 전용이다.
        # 주문 대화를 끝까지 진행한 뒤 실패하지 않도록 시작 단계에서 안내하고 주문 흐름을 열지 않는다.
        if not state.get("member_id"):
            return {
                **listing,
                "active_flow": None,
            }

        return {
            **listing,
            "active_flow": "market",
            "market_order_phase": "awaiting_product",
            "market_items_on_hold": {"items": []},
        }

    # collecting 단계
    products = fetch_market_product_list(session_token)
    if isinstance(products, dict) and products.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": products.get("user_message", "장터 상품 정보를 불러오지 못했어요."),
            "market_order_phase": "awaiting_product",
        }
    
    # [AI 추가] 261016 주문 중에 다시 "장터 가서 물건 사고 싶어" 라고 하면 담아 둔 주문은 그대로 두고 전체 상품 목록을 보여준다
    # (주문 추출로 보내면 아무것도 못 읽어 장바구니 확인으로 넘어가 "장바구니가 비어 있어요" 가 나왔다)
    if shopping:
        return {
            **market_product_list_response(state, products, "현재 주문 가능한 상품이에요."),
            "market_order_phase": "awaiting_product",
            "market_confirm": None,  # 확인 중이었으면 확인 단계를 풀어 다음 "응" 이 주문을 확정하지 않게 한다
        }

    # [AI 추가] 261119 「계란은 몇 판?」의 수량 대답이면 LLM 없이 그 상품에 담는다 (뒤는 평소처럼 collect_market_order 가 담고 안내한다)
    if answered := quantity_answer(state, text, products):
        item, count = answered
        return collect_market_order(
            state, products, text, shown=state.get("market_product_list") or [],
            extracted=MarketOrderInfo(items=[MarketOrderItem(product=item["product"], quantity=count)])
        )

    # 주문하다가 목록·상품을 찾으면 ("세제 있어?") 담아 둔 주문은 그대로 두고 추린 목록을 보여준다 [AI 추가] 261007
    if parse_market_search(text) is not None:
        return {  # [AI 수정] 261008
            **search_market_products(state, products, text),
            "market_order_phase": "awaiting_product",
        }

    return collect_market_order(state, products, text, shown=state.get("market_product_list") or [])

# 주문 정보 확인 노드
def check_market_purchase_node(state: AppState):  # 주문정보가(물건 이름, 개수) 다 모였는지 검증하는 노드  [AI 수정] 261017
    order = state.get("market_items_on_hold", {}) or {}  # [AI 수정] 260929
    items = order.get("items", [])
    removed_line = market_removed_text(state.get("market_removed_items") or [])  # [AI 추가] 261123 이번 말로 뺀 상품 (「휴지를 뺐어요.」)

    # 수량을 말하지 않아 아직 담지 못한 상품 [AI 수정] 260929
    missing_items = [
        item["product"]
        for item in items
        if not item.get("quantity")
    ]

    # 모두 담았으면 장바구니가 비어 있는지 본다 (빼 달라고 해서 비었을 수도 있다) [AI 수정] 260929
    if not missing_items:
        products = fetch_market_product_list(state.get("session_token"))
        cart = load_market_cart(state, products if isinstance(products, list) else [])

        if cart.get("success") is False:
            return {
                "market_missing_fields": ["items"],
                "response": cart.get("user_message", "장바구니를 불러오지 못했어요."),
                "action": "MARKET_SERVICE_ERROR",
                "market_order_phase": "collecting",
            }

        if not cart["lines"]:
            return {
                "market_missing_fields": ["items"],
                "response": " ".join(filter(None, [removed_line, "장바구니가 비어 있어요. 어떤 상품을 주문하시겠어요?"])),  # [AI 수정] 261123 「휴지를 뺐어요. 장바구니가 비어 있어요. ...」
                "action": "market_order_missing_info",
                "market_order_phase": "collecting",
            }

    if missing_items:
        # [AI 수정] 261113 「몇 개」 대신 상품 단위로 묻는다 (「신라면은 몇 봉」 「계란은 몇 판」). 조사도 받침에 맞춘다 (전엔 「은」 고정)
        # 상품은 담을 때와 같은 방법(_find_product)으로 찾는다. 못 찾으면 _unit_of 가 「개」로 둔다
        products = fetch_market_product_list(state.get("session_token"))
        products = products if isinstance(products, list) else []
        asks = ", ".join(
            f"{_with_topic(name)} 몇 {_unit_of(_find_product(products, name))}"
            for name in missing_items
        )

        return {
            "market_missing_fields": ["quantity"],  # 개수를 말하지 않음
            "response": " ".join(filter(None, [removed_line, f"{asks} 주문하시겠어요?"])),  # [AI 수정] 261123 「휴지 빼고 계란 줘」면 뺀 것도 말한다
            "action": "market_order_missing_info",
            "market_order_phase": "collecting",
        }

    # [AI 수정] 261028 다 담았으면 바로 확정 질문을 하지 않고 담은 내용만 알려 준다
    # (같은 물건을 다시 말해도 확정으로 넘어가지 않게. 확정 질문은 '주문할게' 라고 할 때만)
    # [AI 수정] 261123 뺐으면 뺀 것을 먼저 말하고 남은 물건을 보여준다 (전에는 뺀 것을 말하지 않고 담긴 물건만 읽었다)
    lines = [removed_line, "장바구니에 남은 물건이에요."] if removed_line else ["장바구니에 담긴 물건이에요."]
    lines += [f"- {_amount_text(line['name'], line['quantity'], line['unit'], line.get('capacity'))}" for line in cart["lines"]]  # [AI 수정] 261113 용량
    lines.append("더 담으시거나, 주문하시려면 '주문할게'라고 말씀해 주세요.")

    return {
        "market_missing_fields": [],
        "response": "\n".join(lines),
        "action": "OPEN_MARKET_CART",
        "market_order_phase": "awaiting_product",
    }

def check_order_required_fields(state: AppState):  # 라우팅 함수: 정보가 충분한지 불충분한지 결정
    missing_fields = state.get("market_missing_fields", [])

    if missing_fields:
        return "missing"

    return "enough"

def route_after_market_purchase(state: AppState):  # 라우팅 함수: 주문 확정할지 계속 구매할지 결정  [AI 수정] 261017
    phase = state.get("market_order_phase")

    # [AI 수정] 261028 확정 답을 기다리는 중이거나, 방금 "주문할게" 라고 했으면 확정 노드로
    if phase in ("confirming", "checkout_requested"):
        return "confirm"

    # 최초 구매 진입 → 상품 목록만 보여주고 사용자 선택을 기다림
    if phase == "awaiting_product":
        return "wait"
    
    # 사용자가 상품/수량을 입력한 뒤에는 주문정보 검증
    if phase == "collecting":
        return "check"

    return "wait"

# 주문 확정
# [AI 수정] 261007 GPT MarketConfirmDecision -> Jev
MARKET_CONFIRM_CHOICE = Choice(
    instructions=(
        "이동장터 장바구니를 보여주고 '이대로 주문할까요?'라고 물은 뒤의 사용자 응답을 분류한다. "
        "주문해 달라는 뜻이 분명할 때만 confirm 이다. 물어보는 말은 confirm 이 아니다. "
        "상품 이름이나 수량이 들어간 말은 confirm 이 아니라 modify 다."  # [AI 수정] 261028
    ),
    criteria={
        "confirm": "상품 이름 없이 현재 주문 내용을 그대로 확정. 예: 네, 응, 그래, 그렇게 해, 이대로 주문해줘, 확정해줘",  # [AI 수정] 261028
        "modify": (  # [AI 수정] 261028
            "상품이나 수량을 변경하거나 더 담기. 상품 이름이 들어가면 '주문해줘'로 끝나도 여기다. "
            "예: 3개로 바꿔줘, 1개로 줄여줘, 사과 말고 배로 해줘, 두부 빼줘, 휴지는 빼자, 휴지 빼는 게 좋겠다, 우유 하나 더, 생수 한 묶음 주문해줘"  # [AI 수정] 261123
        ),
        "reject": "주문 자체를 하지 않음. 예: 안 할래, 안 살래, 취소해줘",
        "search": (  # [AI 추가] 260929
            "주문을 확정하는 말이 아니라, 파는 상품을 찾거나 다른 상품이 있는지 묻는 말. "
            "예: 마실 거 있나?, 세제 종류도 보여줘, 라면도 있어?"
        ),
    },
)

def mentions_market_product(text: str, products: list[dict]) -> bool:  # [AI 추가] 261031 주문 확정 단계용: 발화에 상품 이름이 언급되어있는지
    text = compact(text)
    return any((name := compact(p.get("product_name"))) and name in text for p in products)

# 구매 확정 노드
def confirm_market_purchase_node(state: AppState):  # [AI 수정] 260929
    phase = state.get("market_order_phase")
    session_token = state.get("session_token")

    # 아직 확인 질문을 하지 않은 상태
    if phase != "confirming":
        products = fetch_market_product_list(session_token)

        if isinstance(products, dict) and products.get("success") is False:
            return {
                "action": "MARKET_SERVICE_ERROR",
                "response": products.get(
                    "user_message",
                    "장터 상품 정보를 불러오지 못했어요."
                )
            }

        # 주문하면 장바구니 전체가 요청으로 가므로, 화면에서 담은 물건까지 장바구니 기준으로 보여준다 [AI 수정] 260929
        cart = load_market_cart(state, products)

        if cart.get("success") is False:
            return {
                "action": "MARKET_SERVICE_ERROR",
                "response": cart.get("user_message", "장바구니를 불러오지 못했어요.")
            }

        # [AI 추가] 261028 빈 장바구니로 "주문할게" 라고 하면 확정 질문 대신 상품을 묻는다
        if not cart["lines"]:  # 장바구니가 비어있으면
            return {
                "response": "장바구니가 비어 있어요. 어떤 상품을 주문하시겠어요?",  # 상품을 묻는다.
                "action": "market_order_missing_info",
                "market_order_phase": "awaiting_product",
                "market_confirm": None,
            }

        lines = ["장바구니에 담긴 물건이에요."]
        total_price = 0

        # [AI 수정] 260929
        for line in cart["lines"]:
            text_line = f"- {_amount_text(line['name'], line['quantity'], line['unit'], line.get('capacity'))}"  # [AI 수정] 260926 [AI 수정] 261113 용량
            if line["amount"] is not None:
                total_price += line["amount"]
                text_line += f" (약 {line['amount']:,}원)"
            lines.append(text_line)

        if total_price:
            lines.append(f"예상 합계는 약 {total_price:,}원이에요.")

        lines.append(  # [AI 수정] 260929
            "이대로 주문하시려면 '그래'라고 말씀하시고, "
            "더 담거나 바꾸실 내용이 있으면 말씀해 주세요."
        )

        return {
            "response": "\n".join(lines),
            "action": "market_confirm",
            "market_order_phase": "confirming",
            "market_confirm": None,
        }

    # 확인 응답 분류
    text = state.get("user_message", "").strip()

    decision = classify_market_choice("confirm", MARKET_CONFIRM_CHOICE, {"user_message": text})  # [AI 수정] 261007

    # [AI 추가] 261031 주문 확정 단계용: 발화에 파는 상품 이름이 들어 있는지 (확정하는 말이 아니라 물건 이야기인지 가르는 데 쓴다)
    # (서버 테스트에서 분류기가 이 말을 confirm 으로 골라, 담지 않고 바로 주문을 확정하려 했다)
    if decision == "confirm":  # 사용자가 주문을 확정하겠다고 말한 상태
        products = fetch_market_product_list(session_token)
        if isinstance(products, list) and mentions_market_product(text, products):  # 확정 대답이 아닌 물건 이름이 들어간 대답이면
            print("[장터 구매] 장바구니에 물건이 들어 있는 상태에서 주문 확정을 지으려는 단계에서 물건을 또 추가: confirm -> modify (rule-based)")
            decision = "modify"  # 장바구니 내용을 변경하는 것이기 때문

    # 확인 질문 중에 상품을 찾으면 주문은 확정하지 않고, 담아 둔 품목은 둔 채 추린 목록을 보여준다 [AI 추가] 260929
    if decision == "search":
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

    # 주문하지 않겠다는 답: 주문만 하지 않고 장바구니는 그대로 둔다 (화면에서 나가도 장바구니가 남는 것과 같다) [AI 수정] 260929
    if decision == "reject":
        return {
            "response": "알겠어요. 주문은 하지 않았어요. 담아 두신 물건은 장바구니에 그대로 있어요.",
            "action": "MARKET_ORDER_KEPT_IN_CART",
            "market_order_phase": "collecting",  # 이어서 더 담거나 "주문해줘"라고 하면 다시 확인한다
            "market_confirm": "reject",
        }

    # 바꿔 달라는 답: 같은 말을 market_order 에서 다시 읽어 장바구니에 반영한다 [AI 수정] 260929
    # (확인 단계를 벗어나야 market_order 가 말을 처리한다. 그대로 두면 confirm_market_purchase <-> market_purchase 가 끝없이 돈다)
    if decision == "modify":
        return {
            "market_order_phase": "collecting",
            "market_confirm": "modify",
        }

    return {
        "market_confirm": decision
    }

def route_confirm_market_purchase(state: AppState):  # 라우팅 함수: 사용자가 주문 내용을 최종 확정할지 말지 결정
    decision = state.get("market_confirm")
    print("사용자 주문 최종 검토 (Langraph 라우팅)")

    if decision == "confirm":
        return "confirm"  # 최종 승인: connect_backend 노드로

    if decision == "modify":  # [AI 수정] 260929
        return "modify"  # 수정: market_order 노드로 복귀해 장바구니에 반영 / 거절: 장바구니는 두고 종료

    if decision == "reject":
        return "reject"  # 거절

    return "wait"

# 주문 정보 백엔드에 전달하는 노드
def connect_backend_market_node(state: AppState):
    member_id = state.get("member_id")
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

    if not member_id:  # if not member_id or not visit_id:
        # [백엔드 수정] 비회원이면 원인을 알 수 있게 안내 (회원 전용 기능)
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": "주문은 본인 확인을 하신 뒤에 할 수 있어요."
        }

    # 물건은 고를 때마다 이미 장바구니에 담았으므로, 확정은 지금 장바구니를 요청으로 보내기만 한다 [AI 수정] 260929
    cart = load_market_cart(state, products)

    if cart.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": cart.get("user_message", "장바구니를 불러오지 못했어요."),
            "market_confirm": None,
        }

    if not cart["lines"] or not cart.get("cart_id"):
        return {
            "action": "MARKET_ORDER_FAILED",
            "response": "장바구니에 담긴 물건이 없어요. 어떤 상품을 주문하시겠어요?",
            "market_order_phase": "collecting",
            "market_confirm": None,
        }

    saved_items = [_amount_text(line['name'], line['quantity'], line['unit'], line.get('capacity')) for line in cart["lines"]]  # [AI 수정] 261113 용량
    cart_id = cart["cart_id"]

    # [AI 추가] 260927 확인 질문에 "응"이라고 답했으므로 담은 장바구니를 바로 주문으로 확정한다
    # 확정되면 백엔드가 장바구니를 닫는다. 다음에 담으면 새 장바구니가 생기고, 주문한 물건은 "내 신청내역"에서 본다.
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
            "market_items_on_hold": {},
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
        ordered_items.append(_amount_text(name, ordered.get('quantity', 0), _unit_of(product), _capacity_of(product)))  # [AI 수정] 261113 용량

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
        "market_items_on_hold": {},  # [AI 수정] 261017
        "market_confirm": None,
    }


# # 장터 재구매 # # [AI 추가] 261104
# FE 요청(261104 「지난번과 같아요」 말로 다시 담기): 화면 노란 칸 버튼과 같은 물건·같은 수량을 담는다.
# 「지난번」 = 이미 지난 방문(방문일 < 오늘, 한국 시간) 중 가장 최근 1건. 아직 오지 않은 방문(오늘 포함)·모두 취소한 방문·방문일 없는 묶음은 뺀다.
# (아직 오지 않은 방문을 쓰면 지금 신청 중인 주문을 또 담아 같은 주문이 두 번 들어간다)
# confirm_market_purchase_node, route_confirm_market_purchase, connect_backend_purchase_node 그대로 사용

# 상품 재주문 노드
def market_reorder_node(state: AppState):
    session_token = state.get("session_token")

    # 1. 상품 목록을 불러옴
    products = fetch_market_product_list(session_token)
    if isinstance(products, dict) and products.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": products.get("user_message", "장터 상품 정보를 불러오지 못했어요."),
        }
    if not isinstance(products, list):
        products = []

    # 1-1. 비회원: 말로 주문할 때(market_purchase_node 최초 진입)와 같게 상품 목록 + 본인 확인 안내, 주문 흐름은 열지 않는다
    if not state.get("member_id"):
        return {
            **market_product_list_response(state, products, "현재 주문 가능한 상품이에요."),
            "active_flow": None,
        }

    # 2. 주문 내역을 불러와서 지난 방문 중 가장 최근 1건 고르기 (오늘 포함 아직 오지 않은 방문, 모두 취소한 방문, 방문일이 없는 방문은 제외)
    data = fetch_my_market_requests(session_token)

    if data.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": data.get("user_message", "주문 내역을 불러오지 못했어요."),
        }

    no_reorder = {  # 장바구니는 바꾸지 않고 상품 목록을 보여 준다 (담아 둔 주문은 그대로)
        **market_product_list_response(state, products, ""),
        "active_flow": "market",
        "market_order_phase": "awaiting_product",
        "market_confirm": None,
    }

    visit = last_past_market_visit(data.get("visits") or [], now_kst().date())  # 지난번 방문 가장 최근 1건
    if visit is None:  # 지난 방문 주문이 없음
        message = "지난번에 신청하신 내역이 없어요. 사실 물건을 말씀해 주세요."
        return {**no_reorder, "response": message, "speech": [message]}

    # 3. 담을 물건 고르기: 취소한 물건·별도 물품은 빼고 품절은 넣는다. 지금 상품 목록에 없는 물건은 missing 으로 따로 모은다
    added, missing = market_reorder_lines(visit, products)
    if not added:  # 지난번 물건이 이번에 하나도 없음
        message = "지난번에 사신 물건이 이번에는 없어요. 사실 물건을 말씀해 주세요."
        return {**no_reorder, "response": message, "speech": [message]}

    # 4. 장바구니에 담기: 이미 같은 물건이 있으면 둘 중 큰 수량 (줄이지 않는다). 다른 물건은 그대로 둔다
    cart = load_market_cart(state, products)
    if cart.get("success") is False:
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": cart.get("user_message", "장바구니를 불러오지 못했어요."),
        }

    saved, problems = [], []
    for row in added:
        product = row["product"]
        line = next((l for l in cart["lines"] if l["product_id"] == product["product_id"]), None)

        if line and (line["quantity"] or 0) >= row["quantity"]:
            saved.append(row)  # 이미 같거나 더 많이 담겨 있다
            continue

        if line:
            result = update_market_cart_item(line["cart_item_id"], row["quantity"], session_token)
        else:
            result = save_market_cart_item(
                member_id=state.get("member_id"),
                visit_id=state.get("visit_id"),
                product=product,
                quantity=row["quantity"],
                session_token=session_token,
            )

        if result.get("success") is False:
            if result.get("error_code") in MARKET_VISIT_CLOSED_CODES and not saved:  # [AI 추가] 261115 방문 일정이 닫혀 하나도 못 담음
                return market_visit_closed_response()
            problems.append(result.get("user_message", f"{product['product_name']}을 장바구니에 담지 못했어요."))
        else:
            saved.append(row)

    if not saved:  # 하나도 담지 못함: 확인 단계로 넘어가지 않는다
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": problems[0] if problems else "장바구니에 담지 못했어요.",
        }

    # 5. 대답: 담은 물건을 알리고 지금의 주문 확인 단계로 넘긴다 (다음 말 「응」/「아니」/「계란은 빼 줘」는 confirm_market_purchase 가 받는다)
    sentences = [f"지난번 {_visit_date_text(visit.get('visit_date'))}에 사신 {_with_object(_reorder_items_text(saved))} 장바구니에 담았어요."]  # [AI 수정] 261113 「6팩를」 -> 「6팩을」 (받침 따라 을/를)
    if missing:  # 이번 상품 목록에 없는 물건이 있으면 함께 알린다
        sentences.append(f"지난번 물건 중 {_with_topic(', '.join(missing))} 이번에 없어요.")
    sentences += problems
    sentences.append("이대로 신청할까요?")

    return {
        "response": " ".join(sentences),
        "action": "market_confirm",
        "active_flow": "market",
        "market_order_phase": "confirming",
        "market_confirm": None,
        "market_reorder": {  # (선택) 장바구니 팝업에 「지난번과 같은 물건을 담았어요」·「n개는 이번에 없어요」 줄을 띄우는 데 쓴다
            "visit_date": visit.get("visit_date"),
            "added": [
                {"product_id": row["product"]["product_id"], "name": row["product"]["product_name"], "quantity": row["quantity"]}
                for row in saved
            ],
            "missing": missing,
        },
    }


# # 장터 방문 리스트 # #
def _visit_day_text(visit_date) -> str:  # [AI 추가] 261115 "2026-11-10" -> "11월 10일 화요일"
    try:
        d = date.fromisoformat(str(visit_date)[:10])
    except ValueError:
        return "방문일 미정"
    return f"{d.month}월 {d.day}일 {WEEKDAYS[d.weekday()]}요일"

def _visit_state_text(market: dict) -> str | None:  # [AI 추가] 261115 신청을 받을 수 없는 방문이면 그 까닭
    """서버가 준 방문 상태(status.code: 마감 시각이 지나면 CLOSED)를 먼저 보고, 없으면 (모의 데이터) 마감 시각·visit_status 로 본다."""
    server_code = (market.get("status") or {}).get("code")
    code = server_code or market.get("visit_status")
    if code == "OPEN" and not server_code:
        try:
            if datetime.fromisoformat(market["order_deadline_at"]) < now_kst():
                code = "CLOSED"
        except (KeyError, TypeError, ValueError):
            pass
    return {"CLOSED": "신청은 마감됐어요", "CLOSE": "신청은 마감됐어요", "CANCELLED": "방문이 취소됐어요"}.get(code)

def _clock_text(t: datetime) -> str:  # [AI 추가] 261125 18:00 -> "저녁 6시", 09:30 -> "오전 9시 30분"
    h = t.hour
    if h < 12:
        text = f"오전 {h}시"
    elif h == 12:
        text = "낮 12시"
    elif h < 18:
        text = f"오후 {h - 12}시"
    else:
        text = f"저녁 {h - 12}시"
    
    return f"{text} {t.minute}분" if t.minute else text

def next_orderable_visit(markets: list[dict]) -> dict | None:  # [AI 추가] 261125 지금 주문하면 받는 방문: 신청을 받는(마감 전) 방문 중 가장 빠른 날
    today = now_kst().date()
    open_visits = [m for m in markets if _visit_state_text(m) is None and str(m.get("visit_date") or "")[:10] >= today.isoformat()]

    return min(open_visits, key=lambda m: str(m["visit_date"])[:10], default=None)

def delivery_date_text(visit: dict) -> str:  # [AI 추가] 261125 「11월 28일 (금)에 받아요. 주문 마감은 26일 저녁 6시예요.」
    d = date.fromisoformat(str(visit["visit_date"])[:10])
    text = f"{d.month}월 {d.day}일 ({WEEKDAYS[d.weekday()]})에 받아요."
    try:
        deadline = datetime.fromisoformat(visit["order_deadline_at"])
        month = f"{deadline.month}월 " if deadline.month != d.month else ""
        text += f" 주문 마감은 {month}{deadline.day}일 {_clock_text(deadline)}예요."
    except (KeyError, TypeError, ValueError):
        pass
    
    return text

# 방문 장터 확인 노드
def market_visit_node(state: AppState):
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

    # [AI 추가] 261125 「지금 주문하면 언제 받아?」 -> 전체 일정이 아니라 지금 주문하면 받는 방문 하나만 말한다
    if state.get("market_intent") == "MARKET_DELIVERY_DATE":
        visit = next_orderable_visit(markets or [])
        if visit is None:
            return {
                "market_visit_list": [],
                "action": "MARKET_DELIVERY_DATE",  # [AI 수정] 261125 OPEN_MARKET_VISIT_LIST -> MARKET_DELIVERY_DATE
                "response": "지금은 신청 받는 날이 없어요. 다음 방문이 정해지면 주문할 수 있어요."
            }
        return {
            "market_visit_list": [visit],
            "action": "MARKET_DELIVERY_DATE",  # [AI 수정] 261125 OPEN_MARKET_VISIT_LIST -> MARKET_DELIVERY_DATE
            "response": delivery_date_text(visit)
        }

    if not markets:
        return {
            "market_visit_list": [],
            "action": "OPEN_MARKET_VISIT_LIST",
            "response": "현재 예정된 이동장터 방문 일정이 없어요."
        }

    lines = ["예정된 이동장터 방문 일정이에요."]

    # [AI 수정] 261115 FE 요청(261109 3번): 마트 코드 대신 마트 이름, 「11월 10일 화요일」, 마감이 지났으면 말하기, 줄 끝 쉼표 빼기
    for i, market in enumerate(markets, 1):
        line = f'{i}. {market.get("mart_name") or "이동장터"} {_visit_day_text(market.get("visit_date"))}'
        if market.get("arrival_time_text"):
            line += f' {market["arrival_time_text"]}'
        state_text = _visit_state_text(market)
        if state_text:
            line += f'. {state_text}'
        lines.append(line)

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
                f"{i}. {' '.join(x for x in [product_name, _capacity_of(product)] if x)} - {quantity}{_unit_of(product)} "  # [AI 수정] 260926 [AI 수정] 261113 용량 (「1. 우유 1L - 6팩」)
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


# # 장터 주문 내역 조회 # # [AI 추가] 260927
def market_history_node(state: AppState):  # 주문 내역 확인 노드
    session_token = state.get("session_token")

    if not state.get("member_id"):  # 로그인을 안하면 주문 내역 조회 불가
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": "주문 내역은 본인 확인을 하신 뒤에 볼 수 있어요."
        }

    data = fetch_my_market_requests(session_token)  # 장터 주문 내역

    if data.get("success") is False:  # 주문 내역을 불러오지 못함
        # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다
        return {
            "action": "MARKET_SERVICE_ERROR",
            "response": data.get(
                "user_message",
                "주문 내역을 불러오지 못했어요."
            )
        }

    visits = [v for v in data.get("visits") or [] if v.get("items")]  # 방문: 주문/신청 내역

    # [AI 추가] 261112 화면 신청내역(pickThisNextVisits)처럼 오늘(한국 날짜) 이후 방문만 읽는다. 지난 방문은 뺀다.
    # 서버는 최근 방문일부터(내림차순) 주므로, 화면 탭 순서(이번 방문 → 다음 방문)대로 가까운 날부터 다시 정렬한다
    today = now_kst().date()
    visits = sorted(
        (v for v in visits if (day := _visit_day(v)) is not None and day >= today),
        key=_visit_day,
    )

    if not visits:  # 오늘 이후로 주문/신청 내역 없으면 그냥 표시안하는 것이니
        return {
            "action": "MARKET_HISTORY_EMPTY",
            "response": "이번 방문에 신청하신 물건이 없어요."  # [AI 수정] 261112 "아직 장터에 주문하신 내역이 없어요." -> "이번 방문에 신청하신 물건이 없어요.
        }

    # 단위(판·팩 등)는 상품 목록의 spec_package 로 찾는다. 못 불러오면 "개"로 읽는다.
    products = fetch_market_product_list(session_token)
    if not isinstance(products, list):
        products = []

    lines = ["장터 주문 내역이에요."]
    has_extra = False  # 별도 물품이 하나라도 있으면 마지막에 화면과 같은 안내를 한 번 읽는다 [AI 추가] 260930

    for visit in visits:  # 모든 방문 내역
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

        # [AI 수정] 260930 화면(isCancelledHistoryItem)과 같게 취소 품목만 조용히 뺀다.
        # 품절 품목은 화면처럼 "품절 — 요청 취소" 상태를 붙여 읽는다
        live_items = [
            item for item in visit["items"]
            if (item.get("status") or {}).get("code") != "CANCELLED"
            and (item.get("status") or {}).get("label") != "취소"
        ]

        if not live_items:
            lines.append("이 날 주문한 물건은 모두 취소되었어요.")
            continue

        for item in _merge_history_items(live_items):  # [AI 수정] 260930 같은 상품은 합쳐서 읽는다
            name = item.get("product_name") or item.get("requested_name") or "상품"
            if item["is_extra"]:
                name += " (별도 물품)"  # 화면 historyItemName 과 같게 표시 [AI 추가] 260930
                has_extra = True  # [AI 추가] 260930
            product = next(
                (p for p in products if p.get("product_name") == item.get("product_name")),
                None
            )
            line = f"- {_amount_text(name, item['quantity'], _unit_of(product), _capacity_of(product))}"  # [AI 수정] 261113 용량
            if item["labels"]:
                line += f" ({', '.join(item['labels'])})"
            if item["mart_notes"]:
                line += f" - 마트 메모: {' / '.join(item['mart_notes'])}"
            lines.append(line)

        # 취소·품절 품목은 백엔드가 합계에서 이미 뺐다 (화면은 품절 품목도 더하지만, 음성은 백엔드 합계를 따른다)
        expected_total = visit.get("expected_total") or {}
        total_amount = expected_total.get("amount")
        if total_amount:
            lines.append(f"예상 합계는 약 {total_amount:,}원이에요.\n")

    # [AI 수정] 260930 "가격을 모르는 N개 품목" 대신 화면 안내 문구를 그대로 읽는다
    if has_extra:
        lines.append("별도 물품은 가격 합계에서 빠져요.")

    return {
        "action": "OPEN_MARKET_HISTORY",
        "response": "\n".join(lines),
        "speech": [lines[0]],  # [AI 추가] 261112 목록은 화면(신청내역)에 보이므로 소리로는 첫 문장("장터 주문 내역이에요.")만 읽는다
    }


# # 구매 취소 # # [AI 추가] 260929 공동구매 화면에서 주문 취소 의사를 밝히면 공동구매 신청내역을 열고 무엇을 취소할지 묻는다 (한번에 1개만 선택 가능)
class MarketCancelSelectDecision(BaseModel):
    item_id: Optional[str] = None  # 목록에서 지목한 주문 품목의 ID. 못 찾으면 None
    no_cancel: bool = False  # 취소를 그만두겠다는 뜻이면 True
    not_found: bool = False  # [AI 추가] 261031 물건을 말했는데 목록에 맞는 항목이 없으면 True (예: "라면"이 이미 취소되었거나 원래 없는데 "라면 취소할래"하고 말할 경우)

market_cancel_select_model = model.with_structured_output(MarketCancelSelectDecision)

# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "주문한 거 취소할래" -> market_cancel (취소할 수 있는 주문 품목 목록 표시, action=market_cancel_selection)
# 2턴: "계란" / "첫 번째" -> market_cancel (선택) -> check_market_cancel (정말 취소할지 질문, action=market_cancel_confirm)
# 3턴: "응" / "아니" -> market_node 에서 confirm/reject 분류 -> market_cancel -> check_market_cancel -> confirm: connect_backend_market_cancel / reject: 취소하지 않고 끝
# 1턴에서 이미 물건을 말했으면 ("계란 주문한 거 취소해줘") 목록 없이 바로 확인 질문으로 간다.

MARKET_CANCEL_CONFIRM_CHOICE = Choice(  # [AI 수정] 261007 GPT MarketCancelConfirmDecision -> Jev
    instructions=(
        "'이 물건 주문을 정말 취소할까요?'라는 질문에 대한 사용자 응답을 분류한다. "
        "지금 확인 중인 물건(cancel_target)과 다른 물건이나 날짜를 말했으면 confirm 이 아니다."  # [AI 추가] 261102
    ),
    criteria={
        "confirm": "확인 중인 물건의 취소에 동의한다. 예: 응, 그래, 취소해, 빼줘, 안 살래, (확인 중인 물건을 다시 말하며) 우유 취소해줘",
        "reject": "취소하지 않고 주문을 그대로 둔다. 예: 아니, 그냥 둬, 살게, 안 취소해, 됐어",
        # [AI 추가] 261102 확인 중에 대상을 바꾸는 말 (전에는 "아니, 계란 취소해줘" 가 confirm 이 되어 확인 중이던 우유가 취소됐다)
        "modify": (
            "확인 중인 물건 대신 다른 물건이나 다른 날짜의 주문을 취소하겠다는 말. "
            "예: 아니 계란 취소해줘, 우유 말고 계란, 계란 취소하는 게 낫겠다, 11월 5일 거 취소할래"
        ),
        # [AI 추가] 261102 확인 중인 물건에 더해 다른 물건도 취소하겠다는 말 (지금은 한 번에 하나만 취소한다)
        "add": "확인 중인 물건과 함께 다른 물건도 취소하겠다는 말. 예: 계란도 취소할래, 추가로 두부도 빼줘",
    },
)

# 취소 요청에 붙는, 대상이 아닌 말 ("주문한 거 취소할래", "시킨 거 하나 빼줘") [AI 추가] 261016
MARKET_CANCEL_WORDS = (
    "장터", "공동구매", "주문한", "시킨", "산", "구매한", "신청한", "주문", "구매", "신청", "물건", "상품", "품목", "내역", "목록",
    "좀", "거", "것", "꺼", "걸", "그", "요", "한", "하나", "한개", "내가", "제가", "내", "제",
    "취소하고싶어", "취소할래요", "취소할래", "취소할게요", "취소할게", "취소해줘", "취소해주세요", "취소해", "취소할수있는",
    "취소하려고", "취소", "빼줘", "뺄래", "안살래", "안살게",
    "보여주세요", "보여줘", "알려줘", "줘", "주세요",
)
MARKET_CANCEL_RE = _fast_words(*MARKET_CANCEL_WORDS)
MARKET_CANCEL_SELECT_RE = _fast_words(*SELECT_COMMON_WORDS, *MARKET_CANCEL_WORDS)

# [AI 추가] 261028
class CancelMentions(NamedTuple):  # 취소 발화에서 추출한 정보
    core: str  # 날짜·수량·아는 말을 지우고 붙여 쓴 남은 취소할 물건 이름으로 보이는 핵심 ("샴푸취소" 처럼 STT 가 붙여 쓴 경우용). 단, 아는 말만 지우고 남은거라 "방문한"처럼 이름이 아닌 말이 섞일 수도
    words: list  # 날짜·수량을 뗀 뒤 띄어쓰기로 나눈 낱말 (끝의 조사를 뗀 것, 2글자 이상)
    dates: list  # 말한 방문일 [(월 또는 None, 일 또는 None)]
    counts: list  # 말한 수량 [int]

def read_cancel_mentions(text: str) -> CancelMentions:  # 날짜·수량을 먼저 떼어 낸 뒤 물건 이름을 본다.
    # ("11월 2일에 샴푸 취소" 를 통째로 이름과 맞추면 "에샴푸" 가 남아 "A샴푸" 와 맞지 않았다 -> 낱말로도 맞춘다)
    from app.ai.keywords import DATE_RE, QUANTITY_RE, _quantity  # keywords 가 이 파일을 불러오므로 여기서 부른다

    text = text or ""
    spans, dates, counts = [], [], []

    for m in DATE_RE.finditer(text):
        md = re.fullmatch(r"(?:\d{4}\s*년\s*)?(?:(\d{1,2})\s*월)?\s*(?:(\d{1,2})\s*일)?", m.group())
        if md and (md.group(1) or md.group(2)):  # "오늘", "지난주" 같은 말은 날짜로 맞추지 않는다 (GPT 가 본다)
            dates.append((int(md.group(1)) if md.group(1) else None, int(md.group(2)) if md.group(2) else None))
            spans.append((m.start(), m.end()))

    for m in QUANTITY_RE.finditer(text):
        if q := _quantity(m):
            counts.append(int(re.match(r"\d+", q["value"]).group()))
            spans.append((q["start"], q["end"]))

    rest = "".join(" " if any(s <= i < e for s, e in spans) else ch for i, ch in enumerate(text))
    words = [w for w in (_strip_particle(fast_text(token)) for token in rest.split()) if len(w) >= 2]
    return CancelMentions(MARKET_CANCEL_SELECT_RE.sub("", fast_text(rest)), words, dates, counts)

def _cancel_name_matches(name: str, mentions: CancelMentions) -> bool:  # 말한 낱말이 이름에 들어가거나, 붙여 쓴 말과 이름이 겹친다
    core = mentions.core
    # [AI 수정] 261101 이름과 똑같으면 한 글자여도 맞다 ("쌀")
    return any(word in name for word in mentions.words) or core == name or (len(core) >= 2 and (core in name or name in core))

def _same_visit_date(item: dict, month: Optional[int], day: Optional[int]) -> bool:
    try:
        _, item_month, item_day = map(int, str(item.get("visit_date")).split("-"))
    except ValueError:
        return False
    return (month is None or month == item_month) and (day is None or day == item_day)

def narrow_cancel_items(items: list[dict], mentions: CancelMentions) -> list[dict]:  # 말한 날짜·수량에 맞는 항목만 남긴다.
    # 하나도 맞지 않으면 줄이지 않는다 (없는 날짜를 말했으면 다시 묻는다).
    if mentions.dates:
        items = [i for i in items if any(_same_visit_date(i, m, d) for m, d in mentions.dates)] or items
    if mentions.counts:
        items = [i for i in items if i.get("quantity") in mentions.counts] or items
    return items

def find_cancel_candidates(mentions: CancelMentions, cancel_list: list[dict]) -> list[dict]:  # 주문한 물건 취소를 위해 맞는 항목을 모두 돌려준다.
    # 이름이 맞는 항목 (같은 물건의 여러 방문일, "샴푸" 에 맞는 A샴푸·B샴푸) 을 모으고, 말한 날짜·수량으로 줄인다.
    # 이름과 똑같이 말했으면 ("A샴푸") 그 상품만 남긴다. 이름 없이 날짜·수량만 말했으면 전체 목록에서 줄인다.
    matches = [
        item for item in cancel_list
        if (name := compact(item.get("name"))) and _cancel_name_matches(name, mentions)
    ]
    if matches:
        exact = [item for item in matches if compact(item.get("name")) in (*mentions.words, mentions.core)]
        matches = exact or matches
    elif mentions.core:  # [AI 추가] 261031 물건을 말했는데 맞는 게 없으면 날짜만으로 다른 물건을 고르지 않는다 (LLM이 확인) [AI 수정] 261101 한 글자 물건도 이름으로 본다 ("11월 7일 떡")
        return []   # 엉뚱한 물건이 선택되지 않도록 빈 리스트 반환 (예: "11월 2일자 신라면" 에 신라면이 없어 11월 2일 생수가 골라지는 등)
    elif mentions.dates or mentions.counts:
        matches = cancel_list
    else:
        return []

    return narrow_cancel_items(matches, mentions)

# 같은 물건이 마감된 방문에도 있을 때 짚어 말하기  # [AI 추가] 261103 FE 요청 (261103_FE→AI_공동구매말로취소_마감된방문같은물건안내요청.md)
# "우유 취소해줘" 에 11월 2일(마감)·11월 7일(진행 중) 우유가 있으면, 주민이 11월 2일 우유를 말한 것일 수도 있어 확인 팝업의 날짜를 못 보고 11월 7일 우유를 취소하지 않도록 "11월 2일 우유는 마감돼서 취소할 수 없어요." 를 먼저 말한다.
def _named_matches(mentions: CancelMentions, items: list[dict]) -> list[dict]:  # 물건 이름이 맞고, 날짜를 말했으면 날짜도 맞는 항목
    # 이름 없이 날짜·수량만 말했으면 아무것도 고르지 않는다 (마감된 물건을 짚을 근거가 없다)
    # find_cancel_candidates 와 달리 말한 날짜에 맞는 게 없을 때 전체로 되돌리지 않는다 ("11월 2일 우유" 가 11월 7일 우유가 되지 않게)
    named = [item for item in items if (name := compact(item.get("name"))) and _cancel_name_matches(name, mentions)]
    if mentions.dates:
        named = [item for item in named if any(_same_visit_date(item, m, d) for m, d in mentions.dates)]
    return named

def closed_market_notice(mentions: CancelMentions, open_list: list[dict], closed_items: list[dict], verb: str) -> tuple[Optional[str], bool]:
    """(안내 문장, 마감된 방문에만 있는지). 짚을 마감 품목이 없으면 (None, False).
    verb: "취소할" | "바꿀". 마감된 방문이 여러 날이면 날짜를 모두 말한다 ("11월 2일·11월 4일 우유는 …")."""
    hits = _named_matches(mentions, closed_items)
    if not hits:
        return None, False

    dates_by_name: dict = {}
    for item in hits:
        dates = dates_by_name.setdefault(item["name"], [])
        if (date := _visit_date_text(item.get("visit_date"))) not in dates:
            dates.append(date)
    notice = " ".join(f"{'·'.join(dates)} {_with_topic(name)} 마감돼서 {verb} 수 없어요." for name, dates in dates_by_name.items())

    # 같은 이름(날짜를 말했으면 그 날짜까지)이 진행 중인 방문에 없으면 마감된 방문에만 있는 것이다 (경우 ③)
    only_closed = not _named_matches(mentions, open_list)
    return notice, only_closed

MARKET_CLOSED_TELL_STAFF = "받는 날 마트 직원에게 말씀해 주세요."

# 규칙으로 정해지면 (결과, 후보) 를, 정해지지 않으면 None (그때만 GPT). 품앗이 parse_fast_cancel_target 과 같은 순서. [AI 추가] 261016
def parse_market_cancel_target(text: str, cancel_list: list[dict], selecting: bool) -> Optional[tuple[MarketCancelSelectDecision, list[dict]]]:
    # selecting: 목록을 보여준 뒤 고르는 단계 (이때만 '됐어' 를 취소 중단으로 본다)
    # 후보: 하나로 정하지 못해 다시 물어볼 항목들 (2개 이상일 때만) [AI 수정] 261028
    order = parse_order(text, MARKET_CANCEL_SELECT_RE)

    # 1) 취소 자체를 그만두는 말
    if selecting and order is None and CANCEL_STOP_RE.search(fast_text(text)):
        return MarketCancelSelectDecision(no_cancel=True), []

    # 2) 번호·서수 (목록 밖 번호면 대상 없음)
    if order is not None:
        picked = pick_by_order(order, cancel_list)
        return MarketCancelSelectDecision(item_id=picked["item_id"] if picked else None), []

    # 3) 물건 이름·방문일·수량으로 맞는 항목 (하나면 그 항목, 여럿이면 후보를 다시 묻는다) [AI 수정] 261028
    candidates = find_cancel_candidates(read_cancel_mentions(text), cancel_list)
    if len(candidates) == 1:
        return MarketCancelSelectDecision(item_id=candidates[0]["item_id"]), []
    if candidates:
        return MarketCancelSelectDecision(), candidates

    # 대상 없이 취소하고 싶다고만 말함 ("주문한 거 취소할래") -> 목록을 보여준다
    if not selecting and is_plain_request(text, MARKET_CANCEL_RE):
        return MarketCancelSelectDecision(), []

    return None

# (결과, 다시 물어볼 후보) 를 돌려준다. 후보는 하나로 정하지 못했을 때만 채워진다. [AI 수정] 261028
def select_market_cancel_target(text: str, cancel_list: list[dict], selecting: bool = True) -> tuple[MarketCancelSelectDecision, list[dict]]:
    fast = parse_market_cancel_target(text, cancel_list, selecting)  # [AI 추가] 261016
    if fast is not None:
        print("[장터 주문 취소] 주문 취소할 물건 (rule-based)", fast[0].model_dump(), "candidates", len(fast[1]))  # [AI 수정] 261105 [market-fastpath]
        return fast

    # 4) 이름이 목록에 그대로 없을 때만 GPT 의미 매칭 ("마실 거 시킨 거 취소") [AI 수정] 261028
    item_list = "\n".join(
        f"{i}. {item['item_id']}: {_order_item_text(item)}"
        for i, item in enumerate(cancel_list, start=1)
    )

    prompt = f"""
사용자가 장터에 주문한 물건 중 취소할 것을 하나 고르고 있다.

사용자 발화:
{text}

주문한 물건 (번호. ID: 내용):
{item_list}

판단:
1. 사용자가 번호("첫 번째", "2번")나 물건 이름·방문 날짜로 목록의 항목 하나를 지목하면 그 항목의 item_id 를 반환한다.
2. 같은 물건이 여러 날짜에 있어서 어느 것인지 알 수 없거나, 어느 항목인지 알 수 없으면 item_id=null.
3. 물건 이름 없이 "주문 취소할래"처럼 취소 의사만 밝힌 경우도 item_id=null.
4. 취소를 그만두겠다는 뜻("됐어", "그냥 둘래", "안 취소할래")이면 no_cancel=true.
5. 물건 이름을 말했는데 목록에 그 물건이 없으면 item_id=null, not_found=true.
   물건 이름과 날짜를 함께 말했으면 둘 다 맞는 항목만 고른다. 그 날짜에 그 물건이 없으면 다른 물건을 고르지 말고 not_found=true.
   물건 이름 없이 취소 의사만 밝혔거나 번호만 말한 경우는 not_found=false.
"""  # [AI 수정] 261031
    print("[장터 주문 취소] 취소할 주문 물건 선택 (LLM)")  # [AI 추가] 261007 [AI 추가] 261021 [market-llm] cancel target selection : (규칙으로 못 골라 LLM 사용)

    decision = market_cancel_select_model.invoke(prompt)

    # [AI 추가] 261028 GPT 가 골라도 같은 물건이 다른 방문일에도 있으면, 말한 날짜·수량으로 하나로 정해질 때만 믿는다
    # (서버 테스트에서 "생수 주문 취소해줘" 에 GPT 가 다른 방문일의 생수를 골랐다)
    picked = next((item for item in cancel_list if item["item_id"] == decision.item_id), None)
    if picked is not None:
        same = [item for item in cancel_list if item.get("name") == picked.get("name")]
        same = narrow_cancel_items(same, read_cancel_mentions(text))
        if len(same) > 1:
            return MarketCancelSelectDecision(), same

    return decision, []

MARKET_CANCEL_SEVERAL = "취소하실 수 있는 주문이 여러 개 있어요."  # [AI 추가] 261028
MARKET_CANCEL_SPEAK_MAX = 3  # [AI 추가] 261031 후보가 이만큼 이하면 ("생수" 가 두 방문일에) 소리로도 목록을 읽는다

def ask_market_cancel_target(cancel_list: list[dict], heading: str) -> dict:  # 취소할 물건을 번호를 붙여 묻는다 [AI 추가] 261028
    lines = [heading]
    lines.extend(
        f"{i}. {_order_item_text(item)}"
        for i, item in enumerate(cancel_list, start=1)
    )
    closing = "어떤 물건을 취소하시겠어요? 한 번에 하나씩 취소할 수 있어요."  # [AI 수정] 261031 소리로도 읽어야 해서 따로 둔다
    lines.append(closing)

    return {
        "market_cancel_list": cancel_list,  # 다음 턴의 "1번" 은 이 목록의 1번이다
        "selected_market_cancel": None,
        "response": "\n".join(lines),  # 화면·자막에는 목록까지 전부 보여준다
        # [AI 추가] 261031 목록이 길면 소리로는 첫 문장과 마지막 질문만 읽는다 (주문 목록은 D-06 화면에 보인다)
        "speech": [heading, closing],
        "action": "market_cancel_selection"  # [AI 수정] 261019
    }

def market_cancel_node(state: AppState):  # 구매 취소 노드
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
    if action == "market_cancel_selection":  # [AI 수정] 261019
        cancel_list = state.get("market_cancel_list") or []
        decision, candidates = select_market_cancel_target(text, cancel_list)

        if decision.no_cancel:
            return {
                "response": "알겠어요. 주문은 그대로 둘게요.",
                "action": "MARKET_CANCEL_KEPT",
                "market_cancel_list": [],
                "selected_market_cancel": None
            }

        # 또 여러 개에 맞으면 ("생수") 맞는 것만 다시 묻는다 [AI 추가] 261028
        if candidates:
            return ask_market_cancel_target(candidates, MARKET_CANCEL_SEVERAL)

        # [AI 수정] 261031 고르던 목록에 없는 물건을 말하면 ("생수" 후보를 띄운 뒤 화면에서 신라면을 주문하고 "신라면 취소할래") 예전 목록이 아니라 지금 주문 내역을 다시 불러와 아래 1턴처럼 처음부터 찾는다
        if not decision.not_found:
            selected = next(
                (item for item in cancel_list if item["item_id"] == decision.item_id),
                None
            )
            if selected is None:
                return {
                    "response": "어떤 물건을 취소할지 잘 모르겠어요. 목록에서 번호나 물건 이름으로 말씀해 주세요.",
                    "action": "market_cancel_selection"  # [AI 수정] 261019
                }

            return {
                "selected_market_cancel": selected,
                "action": "MARKET_CANCEL_SELECTED"
            }

    # 1턴: 취소 의사를 밝힌 경우 -> 취소할 수 있는 주문 품목 목록
    result = my_open_market_items(session_token)
    if result.get("success") is False:
        return {
            "response": result.get("user_message", "주문 내역을 불러오지 못했어요."),
            "action": "MARKET_SERVICE_ERROR"
        }

    cancel_list = result["data"]
    closed_items = result.get("closed_items") or []  # [AI 추가] 261103 마감돼 취소할 수 없는 품목

    # [AI 추가] 261103 FE 요청: 말한 물건이 마감된 방문에도 있으면 먼저 짚는다
    closed_notice, only_closed = closed_market_notice(read_cancel_mentions(text), cancel_list, closed_items, "취소할")
    if closed_notice and only_closed:  # ③ 마감된 방문에만 있음 (또는 마감된 날짜를 콕 집어 말함)
        return {
            "market_cancel_list": cancel_list,  # 다음 말도 지금 주문 내역에서 찾는다 (not_found 와 같게)
            "selected_market_cancel": None,
            "response": f"{closed_notice} {MARKET_CLOSED_TELL_STAFF}",
            "action": "market_cancel_selection" if cancel_list else "MARKET_CANCEL_EMPTY"
        }

    if not cancel_list:  # 취소하려는 물건이 없으면
        response = "지금 취소할 수 있는 주문이 없어요."
        if closed_items:  # [AI 수정] 261103 sent_count -> closed_items
            # 마감이 지난 주문은 키오스크에서 취소할 수 없다
            response += "\n요청 마감이 지난 주문은 방문일에 마트 직원에게 말씀해 주세요."

        return {
            "response": response,
            "action": "MARKET_CANCEL_EMPTY",  # 취소할 수 있는 물건 없음
            "market_cancel_list": [],
            "selected_market_cancel": None
        }

    # 발화에서 이미 물건을 지목했다면 목록 없이 바로 확인 질문으로 간다 ("계란 주문한 거 취소해줘")
    # [AI 수정] 261016 대상 없이 취소하고 싶다고만 말하면 GPT 없이 바로 목록을 보여준다
    decision, candidates = select_market_cancel_target(text, cancel_list, selecting=False)

    # [AI 추가] 261028 여러 개에 맞으면 ("생수" 가 두 방문일에, "샴푸" 가 A샴푸·B샴푸) 맞는 것만 모두 보여 주고 묻는다
    if candidates:  # [AI 수정] 261103 ② 마감된 방문에도 있으면 안내를 앞에 붙인다
        return ask_market_cancel_target(candidates, f"{closed_notice} {MARKET_CANCEL_SEVERAL}" if closed_notice else MARKET_CANCEL_SEVERAL)

    selected = next(
        (item for item in cancel_list if item["item_id"] == decision.item_id),
        None
    )
    if selected is not None:
        return {
            "market_cancel_list": cancel_list,
            # [AI 수정] 261103 ① 마감된 방문에도 있으면 확인 질문(check_market_cancel) 맨 위에 안내를 붙이도록 함께 넘긴다
            "selected_market_cancel": {**selected, "closed_notice": closed_notice} if closed_notice else selected,
            "action": "MARKET_CANCEL_SELECTED"
        }

    # [AI 추가] 261031 말한 물건이 취소할 수 있는 주문에 없으면 전체 목록 대신 그렇다고 알리고 다시 묻는다
    if decision.not_found:
        return {
            "market_cancel_list": cancel_list,  # 다음 말도 지금 주문 내역에서 찾는다
            "selected_market_cancel": None,
            "response": (
                "말씀하신 물건은 지금 취소할 수 있는 주문에 없어요. 이미 취소했거나 요청 마감이 지났을 수 있어요.\n"
                "취소하실 물건을 다시 말씀해 주세요."
            ),
            "action": "market_cancel_selection"
        }

    return ask_market_cancel_target(cancel_list, "주문하신 물건이에요.")

def route_after_market_cancel(state: AppState):  # (라우팅 함수) 구매 취소를 위해 우선 구매 내역 보여줌
    if state.get("action") in ("MARKET_CANCEL_SELECTED", "market_cancel_confirm"):  # 취소할 물건이 정해졌거나 확인 답이 왔으면
        return "check"  # check_market_cancel

    return "end"

def ask_market_cancel_confirm(selected: dict, heading: str | None = None) -> dict:  # 고른 물건을 정말 취소할지 묻는다 [AI 추가] 261102
    heading = heading or selected.get("closed_notice")  # [AI 추가] 261103 "11월 2일 우유는 마감돼서 취소할 수 없어요." (마지막 질문 문장은 팝업 인식 때문에 그대로)
    lines = [heading] if heading else []
    lines.append(f"{_order_item_text (selected)}")
    if selected.get("expected_amount"):
        lines.append(f"(약 {selected['expected_amount']:,}원)")
    lines.append("이 주문을 정말 취소할까요?")  # 프론트가 이 문장으로 확인 팝업을 알아보기도 한다 (marketCancel.js)

    return {
        "response": "\n".join(lines),
        "action": "market_cancel_confirm",
        "market_cancel_confirm": None
    }

def check_market_cancel_node(state: AppState):  # 다시한번 해당 물건을 취소할지 묻는 노드
    selected = state.get("selected_market_cancel")

    if not selected:
        return {
            "response": "취소할 물건을 확인할 수 없어요.",
            "action": "MARKET_CANCEL_FAILED",
            "market_cancel_confirm": None
        }

    # 3턴: 확인 질문에 대한 답
    if state.get("action") == "market_cancel_confirm":
        decision = state.get("market_cancel_confirm")  # [AI 추가] 261102

        if decision == "reject":  # [AI 수정] 261102 거절
            return {
                "response": f"알겠어요. {selected['name']} 주문은 취소하지 않을게요.",
                "action": "MARKET_CANCEL_KEPT",
                "market_cancel_list": [],
                "selected_market_cancel": None
            }

        # [AI 추가] 261102 다른 물건을 말하면 확인 중이던 물건은 두고, market_cancel 에서 그 말로 다시 찾아 다시 확인한다
        if decision == "modify":
            return {
                "action": "market_cancel_change",  # route_confirm_market_cancel -> modify -> market_cancel (1턴처럼 새로 찾는다)
                "selected_market_cancel": None,
                "market_cancel_confirm": None
            }

        # [AI 추가] 261102 "계란도 취소할래": 지금은 한 번에 하나만 취소하므로 확인 중인 물건부터 다시 묻는다
        if decision == "add":
            return ask_market_cancel_confirm(selected, "한 번에 하나씩 취소할 수 있어요. 이 주문부터 정리할게요.")

        return {}  # confirm -> connect_backend_market_cancel

    # 2턴: 확인 질문
    return ask_market_cancel_confirm(selected)

def route_confirm_market_cancel(state: AppState):  # (라우팅 함수) 취소 확정 / 거절 / 답 대기
    if state.get("action") == "market_cancel_confirm" and state.get("market_cancel_confirm") == "confirm":  # 취소 확정
        return "confirm"

    if state.get("action") == "MARKET_CANCEL_KEPT":  # 그냥 취소 안하기로
        return "reject"
    
    if state.get("action") == "market_cancel_change":  # 다른 물건 취소 수정할 것
        return "modify"

    return "wait"  # 확인 질문을 막 한 경우 -> 사용자 답을 기다린다

def connect_backend_market_cancel_node(state: AppState):  # 취소를 확정할 떄에 대한 노드 
    selected = state.get("selected_market_cancel")
    clear = {
        "market_cancel_list": [],
        "selected_market_cancel": None,
        "market_cancel_confirm": None
    }

    # [AI 수정] 260930 한 줄로 합쳐 보여준 주문은 합쳐진 품목을 모두 취소한다
    cancelled_quantity = 0

    for part in selected["parts"]:
        result = cancel_market_request_item(
            item_id=part["item_id"],
            expected_version=part["item_version"],
            session_token=state.get("session_token"),
        )

        if result.get("success") is False:
            # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다 (예: 요청 마감이 지난 경우)
            response = result.get("user_message", "주문을 취소하지 못했어요.")
            if cancelled_quantity:
                response = (
                    f"{_amount_text(selected['name'], cancelled_quantity, selected['unit'], selected.get('capacity'))}만 취소했고, "  # [AI 수정] 261113 용량
                    f"나머지는 취소하지 못했어요.\n{response}"
                )

            return {
                **clear,
                "response": response,
                "action": "MARKET_CANCEL_FAILED"
            }

        cancelled_quantity += part["quantity"]

    return {
        **clear,
        "response": f"{_amount_text(selected['name'], selected['quantity'], selected['unit'], selected.get('capacity'))} 주문을 취소했어요.",  # [AI 수정] 261113 용량
        "action": "MARKET_CANCEL_COMPLETED"
    }


# # 구매 수정 # # [AI 추가] 260929 261019 261103 구매한 물건의 개수 변경하고 싶을 때 (한번에 1개만 선택 가능)
# 수량 바꿀 물건 고르기
# 취소와 다른 점: 취소에서 말한 수량("계란 2판 취소")은 지금 주문된 수량이라 대상을 줄이는 데 쓰지만,
# 수정에서 "N개로" 처럼 '로/으로' 가 붙은 수량은 바꿀 새 수량이다. 이것으로 대상을 줄이면 "쌀 두 개로 바꿔줘" 에 이미 2포대인 다른 날짜의 쌀이 골라진다.
class MarketEditSelectDecision(BaseModel):
    item_id: Optional[str] = None  # 목록에서 지목한 주문 품목의 ID. 못 찾으면 None
    new_quantity: Optional[int] = None  # 바꿀 최종 수량 ("두 개로" -> 2). 말하지 않았으면 None
    change: Optional[int] = None  # 지금 수량에서 늘리거나 줄일 만큼 ("하나 더" -> 1, "두 개 줄여" -> -2). 최종 수량은 파이썬이 계산한다
    no_edit: bool = False  # 수정을 그만두겠다는 뜻이면 True
    not_found: bool = False  # 물건을 말했는데 목록에 맞는 항목이 없으면 True

market_edit_select_model = model.with_structured_output(MarketEditSelectDecision)

# 흐름 (턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다)
# 1턴: "주문한 거 취소할래" -> market_cancel (취소할 수 있는 주문 품목 목록 표시, action=market_cancel_selection)
# 2턴: "계란" / "첫 번째" -> market_cancel (선택) -> check_market_cancel (정말 취소할지 질문, action=market_cancel_confirm)
# 3턴: "응" / "아니" -> market_node 에서 confirm/reject 분류 -> market_cancel -> check_market_cancel -> confirm: connect_backend_market_cancel / reject: 취소하지 않고 끝
# 1턴에서 이미 물건을 말했으면 ("계란 주문한 거 취소해줘") 목록 없이 바로 확인 질문으로 간다.

MARKET_EDIT_CONFIRM_CHOICE = Choice(
    instructions=(
        # 확인 질문 문장이 바뀌어도 맞도록 질문의 뜻으로 적는다
        "이미 주문한 물건 하나의 수량을 바꿀지 묻는 질문('쌀을 2포대로 바꿀까요?', '이 주문의 개수를 정말 수정할까요?')에 대한 사용자 응답을 분류한다. "
        "지금 확인 중인 물건(edit_target)과 다른 물건이나 날짜를 말했으면 confirm 이 아니다."
    ),
    criteria={
        "confirm": "확인 중인 물건의 수량 변경에 동의한다. 예: 응, 그래, 바꿔줘, 수정해, 그렇게 해, (확인 중인 물건을 다시 말하며) 우유 개수 바꿔줘",
        # 수정 확인 중의 "취소해" 는 수정을 그만두는 말로 본다 (주문 자체를 빼려면 따로 '주문 취소할래' 라고 말한다)
        "reject": "수량을 바꾸지 않고 주문을 그대로 둔다. 예: 아니, 그냥 둬, 그대로 둘래, 안 바꿀래, 바꾸지 마, 수정 안 할래, 됐어, 취소해",
        "modify": (
            "확인 중인 물건 대신 다른 물건이나 다른 날짜에 주문한 물건의 수량을 바꾸겠다는 말. "
            "예: 아니 계란 개수 바꿔줘, 우유 말고 계란, 계란을 바꾸는 게 낫겠다, 11월 5일 거 바꿀래"  # [AI 수정] 261103 취소 문장 예시를 수정 문장으로
        ),
        "add": "확인 중인 물건과 함께 다른 물건의 수량도 바꾸겠다는 말. 예: 계란 개수도 바꿀래, 추가로 두부도 개수 바꿔줘",
    },
)

# 수정 요청에 붙는, 대상이 아닌 말 ("주문한 거 개수 바꿀래", "쌀 두 개로 바꿔줘")
# 한 글자 말은 물건 이름("쌀", "떡")을 지울 수 있어 취소 목록에 이미 있는 것만 쓴다
MARKET_EDIT_WORDS = (
    "장터", "공동구매", "주문한", "시킨", "산", "구매한", "신청한", "주문", "구매", "신청", "물건", "상품", "품목", "내역", "목록",
    "좀", "거", "것", "꺼", "걸", "그", "요", "내가", "제가", "내", "제",
    "개수", "갯수", "수량", "몇개",
    "바꾸고싶어", "바꿔주세요", "바꿔줘", "바꿀래요", "바꿀래", "바꿀게요", "바꿀게", "바꾸려고", "바꿔", "바꿀",
    "수정하고싶어", "수정해주세요", "수정해줘", "수정할래", "수정할게", "수정",
    "변경해주세요", "변경해줘", "변경할래", "변경할게", "변경",
    "고쳐주세요", "고쳐줘", "고칠래", "늘려주세요", "늘려줘", "늘릴래", "줄여주세요", "줄여줘", "줄일래",
    "해주세요", "해줘", "할래", "할게", "보여주세요", "보여줘", "알려줘", "줘", "주세요",
)
MARKET_EDIT_RE = _fast_words(*MARKET_EDIT_WORDS)
MARKET_EDIT_SELECT_RE = _fast_words(*SELECT_COMMON_WORDS, *MARKET_EDIT_WORDS)

# 수정을 그만두는 말 (취소를 그만두는 말 + "안 바꿀래", "수정 안 할래"). 수정 중의 "취소할래" 도 그만두는 말로 본다
MARKET_EDIT_STOP_RE = re.compile(
    CANCEL_STOP_RE.pattern
    + r"|안바꿀|안바꿔|바꾸지말|바꾸지않|수정안|안수정|수정하지말|변경안|안변경|그만할래|^취소|취소할래|취소해"
)
# 지금 수량에서 늘리거나 줄이는 말. 새 수량("N개로")이 없으면 규칙으로 계산하지 않고 GPT 에 맡긴다
MARKET_EDIT_RELATIVE_RE = re.compile(r"더|늘려|늘릴|줄여|줄일|빼")

def read_edit_mentions(text: str) -> tuple[CancelMentions, Optional[int]]:  # (대상 찾기용 정보, 새 수량)
    """'로/으로' 가 붙은 수량은 새 수량으로 떼고, 나머지 수량("1포대를 3포대로" 의 1포대)만 지금 수량으로 대상을 줄인다.
    날짜·물건 이름은 취소와 같이 읽는다 (find_cancel_candidates 를 그대로 쓰려고 CancelMentions 로 돌려준다)."""
    from app.ai.keywords import DATE_RE, QUANTITY_RE, _quantity  # keywords 가 이 파일을 불러오므로 여기서 부른다

    text = text or ""
    base = read_cancel_mentions(text)

    new_quantity, current_counts, spans = None, [], []
    for m in DATE_RE.finditer(text):  # 취소와 같게 "11월 2일" 처럼 숫자로 된 날짜만 뗀다 ("오늘" 은 남겨 GPT 가 본다)
        md = re.fullmatch(r"(?:\d{4}\s*년\s*)?(?:(\d{1,2})\s*월)?\s*(?:(\d{1,2})\s*일)?", m.group())
        if md and (md.group(1) or md.group(2)):
            spans.append((m.start(), m.end()))

    for m in QUANTITY_RE.finditer(text):
        if not (q := _quantity(m)):
            continue
        count = int(re.match(r"\d+", q["value"]).group())
        spans.append((q["start"], q["end"]))
        if re.match(r"\s*(?:으로|로)", text[q["end"]:]):
            new_quantity = count  # 여러 번 말했으면 마지막 것 ("두 개, 아니 세 개로")
        else:
            current_counts.append(count)

    # 이름 핵심(core)은 수정용 말로 다시 지운다 (취소용 말로 지우면 "로바꿔줘" 가 남아 이름과 맞지 않는다)
    rest = "".join(" " if any(s <= i < e for s, e in spans) else ch for i, ch in enumerate(text))
    core = MARKET_EDIT_SELECT_RE.sub("", fast_text(rest))
    words = [w for w in base.words if not MARKET_EDIT_SELECT_RE.fullmatch(w)]

    return CancelMentions(core, words, base.dates, current_counts), new_quantity

# 규칙으로 정해지면 (결과, 후보) 를, 정해지지 않으면 None (그때만 GPT). parse_market_cancel_target 과 같은 순서.
def parse_market_edit_target(text: str, edit_list: list[dict], selecting: bool) -> Optional[tuple[MarketEditSelectDecision, list[dict]]]:
    # selecting: 목록을 보여준 뒤 고르는 단계 (이때만 '됐어' 를 수정 중단으로 본다)
    mentions, new_quantity = read_edit_mentions(text)

    # 새 수량 없이 늘리거나 줄이는 말 ("쌀 하나 더 늘려줘") 은 얼마나 바꿀지 GPT 가 읽는다
    if new_quantity is None and MARKET_EDIT_RELATIVE_RE.search(fast_text(text)):
        return None

    order = parse_order(text, MARKET_EDIT_SELECT_RE)

    # 1) 수정 자체를 그만두는 말
    if selecting and order is None and MARKET_EDIT_STOP_RE.search(fast_text(text)):
        return MarketEditSelectDecision(no_edit=True), []

    # 2) 번호·서수 (목록 밖 번호면 대상 없음)
    if order is not None:
        picked = pick_by_order(order, edit_list)
        return MarketEditSelectDecision(item_id=picked["item_id"] if picked else None, new_quantity=new_quantity), []

    # 3) 물건 이름·방문일·지금 수량으로 맞는 항목 (하나면 그 항목, 여럿이면 후보를 다시 묻는다)
    candidates = find_cancel_candidates(mentions, edit_list)
    if len(candidates) == 1:
        return MarketEditSelectDecision(item_id=candidates[0]["item_id"], new_quantity=new_quantity), []
    if candidates:
        return MarketEditSelectDecision(new_quantity=new_quantity), candidates  # 고른 뒤에도 새 수량을 쓸 수 있게 남긴다

    # 대상 없이 수정하고 싶다고만 말함 ("주문한 거 개수 바꿀래") -> 목록을 보여준다
    if not selecting and is_plain_request(text, MARKET_EDIT_RE):
        return MarketEditSelectDecision(new_quantity=new_quantity), []

    return None

# (결과, 다시 물어볼 후보) 를 돌려준다. 후보는 하나로 정하지 못했을 때만 채워진다.
# 결과의 new_quantity 가 None 이면 호출하는 쪽에서 "몇 개로 바꿀까요?" 를 묻는다. 0 이하는 호출하는 쪽에서 거른다.
def select_market_edit_target(text: str, edit_list: list[dict], selecting: bool = True) -> tuple[MarketEditSelectDecision, list[dict]]:
    market_edit_target = parse_market_edit_target(text, edit_list, selecting)
    if market_edit_target is not None:
        print("[장터 주문 수정] 주문 수량 바꿀 물건 (rule-based)", market_edit_target[0].model_dump(), "candidates", len(market_edit_target[1]))  # [market-fastpath]
        return market_edit_target

    # 이름이 목록에 그대로 없거나, 늘리고 줄이는 만큼을 말했을 때만 GPT
    item_list = "\n".join(
        f"{i}. {item['item_id']}: {_order_item_text(item)}"
        for i, item in enumerate(edit_list, start=1)
    )

    prompt = f"""
사용자가 장터에 주문한 물건 중 수량을 바꿀 것을 하나 고르고, 바꿀 수량을 말하고 있다.

사용자 발화:
{text}

주문한 물건 (번호. ID: 내용 — 내용의 수량은 지금 주문된 수량이다):
{item_list}

판단:
1. 사용자가 번호("첫 번째", "2번")나 물건 이름·방문 날짜로 목록의 항목 하나를 지목하면 그 항목의 item_id 를 반환한다.
2. 같은 물건이 여러 날짜에 있어서 어느 것인지 알 수 없거나, 어느 항목인지 알 수 없으면 item_id=null.
3. 물건 이름 없이 "주문 개수 바꿀래"처럼 수정 의사만 밝힌 경우도 item_id=null.
4. 바꾼 뒤의 수량을 말하면("세 개로", "2포대로 해줘") new_quantity 에 그 숫자를 넣는다. change 는 null.
5. 지금 수량에서 늘리거나 줄일 만큼을 말하면("하나 더", "두 개 줄여줘") change 에 늘리면 양수, 줄이면 음수를 넣는다.
   new_quantity 는 null 로 두고 직접 더하거나 빼서 계산하지 않는다.
6. 수량을 말하지 않았으면 new_quantity=null, change=null.
7. 수정을 그만두겠다는 뜻("됐어", "그냥 둘래", "안 바꿀래")이면 no_edit=true.
8. 물건 이름을 말했는데 목록에 그 물건이 없으면 item_id=null, not_found=true.
   물건 이름과 날짜를 함께 말했으면 둘 다 맞는 항목만 고른다. 그 날짜에 그 물건이 없으면 다른 물건을 고르지 말고 not_found=true.
   물건 이름 없이 수정 의사만 밝혔거나 번호만 말한 경우는 not_found=false.
"""
    print("[장터 주문 수정] 수량 바꿀 주문 물건 선택 (LLM)")  # [AI 수정] 261105 [market-llm] (규칙으로 못 골라 LLM 사용)

    decision = market_edit_select_model.invoke(prompt)
    picked = next((item for item in edit_list if item["item_id"] == decision.item_id), None)

    # GPT 가 골라도 같은 물건이 다른 방문일에도 있으면, 말한 날짜·지금 수량으로 하나로 정해질 때만 믿는다 (취소와 같은 이유)
    if picked is not None:
        same = [item for item in edit_list if item.get("name") == picked.get("name")]
        same = narrow_cancel_items(same, read_edit_mentions(text)[0])
        if len(same) > 1:
            # 어느 줄인지 몰라 상대 수량은 아직 계산할 수 없다 -> 고른 뒤에 계산하도록 change 를 남긴다
            return MarketEditSelectDecision(new_quantity=decision.new_quantity, change=decision.change), same

    # 늘리고 줄이는 말은 파이썬이 지금 수량에 더해 최종 수량으로 바꾼다 (GPT 에 계산을 맡기지 않는다)
    if decision.new_quantity is None and decision.change is not None and picked is not None:
        decision = decision.model_copy(update={"new_quantity": picked["quantity"] + decision.change, "change": None})

    return decision, []

MARKET_EDIT_SEVERAL = "수량을 바꾸실 수 있는 주문이 여러 개 있어요."  # [AI 추가] 261103

def ask_market_edit_target(edit_list: list[dict], heading: str, pending: Optional[dict] = None) -> dict:  # 수량 바꿀 물건을 번호를 붙여 묻는다 [AI 추가] 261103
    lines = [heading]
    lines.extend(
        f"{i}. {_order_item_text(item)}"
        for i, item in enumerate(edit_list, start=1)
    )
    closing = "어떤 물건의 수량을 바꾸시겠어요? 한 번에 하나씩 바꿀 수 있어요."
    lines.append(closing)

    return {
        "market_edit_list": edit_list,  # 다음 턴의 "1번" 은 이 목록의 1번이다
        "selected_market_edit": None,
        # "쌀 두 개로" 에 쌀이 여럿이면, 고른 뒤 새 수량을 다시 묻지 않도록 남긴다 (들은 수량이 없으면 None)
        "market_edit_pending": pending if pending and any(v is not None for v in pending.values()) else None,
        "response": "\n".join(lines),
        "speech": [heading, closing],  # 목록이 길면 소리로는 첫 문장과 마지막 질문만 읽는다 (취소와 같게)
        "action": "market_edit_selection"
    }

def read_edit_quantity_answer(text: str) -> tuple[Optional[int], Optional[int]]:  # "몇 개로 바꿀까요?" 의 답 -> (새 수량, 늘리거나 줄일 만큼) [AI 추가] 261103
    from app.ai.services.korean_number import normalize_korean_number

    mentions, new_quantity = read_edit_mentions(text)
    if new_quantity is not None:  # "세 개로"
        return new_quantity, None

    count = mentions.counts[-1] if mentions.counts else None  # "세 개", "3포대"
    if count is None:  # 단위 없이 "3", "셋", "세 개요" 처럼 수만 말한 경우
        bare = re.sub(r"(?:개|요|으로|로|이요|입니다|할게|해줘|줘|주세요)+$", "", fast_text(text))
        if bare.isdigit():
            count = int(bare)
        elif bare and (n := normalize_korean_number(bare)):
            count = int(n)
    if count is None:
        return None, None

    relative = MARKET_EDIT_RELATIVE_RE.search(fast_text(text))  # "하나 더", "두 개 줄여줘"
    if relative:
        return None, -count if relative.group() in ("줄여", "줄일", "빼") else count
    return count, None

def apply_market_edit_quantity(selected: dict, new_quantity: Optional[int], change: Optional[int], edit_list: list[dict]) -> dict:  # [AI 추가] 261103
    """고른 물건에 새 수량을 붙여 확인 질문(check_market_edit)으로 보낸다. 수량을 모르거나 바꿀 수 없는 수량이면 다시 묻는다."""
    unit = selected.get("unit") or "개"
    if new_quantity is None and change is not None:  # 늘리고 줄이는 말은 지금 수량에 더해 계산한다
        new_quantity = selected["quantity"] + change

    ask = {
        "market_edit_list": edit_list,
        "selected_market_edit": selected,
        "market_edit_pending": None,
        "action": "market_edit_quantity",  # 다음 말은 수량 답으로 읽는다
    }
    if new_quantity is None:
        return {**ask, "response": f"{_order_item_text(selected)}\n몇 {_with_ro(unit)} 바꿀까요?"}
    if new_quantity <= 0:  # 0개로 바꾸는 건 수정이 아니라 취소다 (백엔드도 수량 변경으로 0 을 받지 않는다)
        return {**ask, "response": f"수량은 1{unit} 이상으로 말씀해 주세요. 주문을 빼시려면 '주문 취소할래'라고 말씀해 주세요."}
    if new_quantity == selected["quantity"]:
        return {**ask, "response": f"지금도 {selected['name']} {new_quantity}{_with_ro(unit)} 주문되어 있어요. 몇 {_with_ro(unit)} 바꿀까요?"}

    return {
        "market_edit_list": edit_list,
        "selected_market_edit": {**selected, "new_quantity": new_quantity},  # check_market_edit·connect_backend_market_edit 에서 쓴다
        "market_edit_pending": None,
        "action": "MARKET_EDIT_SELECTED"
    }

# 흐름 (취소와 같은 모양, 턴마다 START 에서 다시 시작하므로 action 으로 단계를 이어간다) [AI 추가] 261103
# 1턴: "주문한 거 개수 바꿀래" -> market_edit (바꿀 수 있는 주문 목록 표시, action=market_edit_selection)
#      "쌀 두 개로 바꿔줘" 처럼 물건과 새 수량을 같이 말했으면 목록 없이 바로 확인 질문으로 간다.
# 2턴: "쌀" / "첫 번째" -> market_edit (선택) -> 새 수량을 모르면 "몇 포대로 바꿀까요?" (action=market_edit_quantity)
#      "세 포대" -> market_edit (수량) -> check_market_edit (정말 바꿀지 질문, action=market_edit_confirm)
# 3턴: "응" / "아니" -> market_node 에서 confirm/reject 분류 -> market_edit -> check_market_edit -> confirm: connect_backend_market_edit
def market_edit_node(state: AppState):
    text = state.get("user_message", "").strip()
    action = state.get("action")
    session_token = state.get("session_token")

    if not state.get("member_id"):
        return {
            "response": "주문한 물건 개수 수정은 본인 확인을 하신 뒤에 할 수 있어요.",
            "action": "MARKET_EDIT_MEMBER_ONLY"
        }

    # 3턴: "수량을 바꿀까요?" 에 대한 답이 들어온 경우 -> check_market_edit 에서 처리
    if action == "market_edit_confirm":
        return {}

    # 고른 물건의 새 수량을 물은 뒤의 답 ("세 포대", "하나 더")
    if action == "market_edit_quantity" and state.get("selected_market_edit"):
        selected = state["selected_market_edit"]
        edit_list = state.get("market_edit_list") or []

        if MARKET_EDIT_STOP_RE.search(fast_text(text)):
            return {
                "response": "알겠어요. 주문은 그대로 둘게요.",
                "action": "MARKET_EDIT_KEPT",
                "market_edit_list": [],
                "selected_market_edit": None,
                "market_edit_pending": None
            }

        new_quantity, change = read_edit_quantity_answer(text)
        if new_quantity is not None or change is not None:
            return apply_market_edit_quantity(selected, new_quantity, change, edit_list)

        # 수량이 아닌 말: 다른 물건을 말했으면 아래 1턴처럼 처음부터 찾고, 아니면 수량을 다시 묻는다
        mentioned = find_cancel_candidates(read_edit_mentions(text)[0], edit_list)
        if not any(item["item_id"] != selected["item_id"] for item in mentioned):
            return apply_market_edit_quantity(selected, None, None, edit_list)

    # 2턴: 목록을 보여준 뒤 사용자가 수량 바꿀 물건을 고르는 경우
    elif action == "market_edit_selection":
        edit_list = state.get("market_edit_list") or []
        pending = state.get("market_edit_pending") or {}
        decision, candidates = select_market_edit_target(text, edit_list)
        # 이번 말에 수량이 없으면 앞에서 들은 수량을 쓴다 ("쌀 두 개로" -> 후보 -> "1번")
        new_quantity = decision.new_quantity if decision.new_quantity is not None else pending.get("new_quantity")
        change = decision.change if decision.change is not None else pending.get("change")

        if decision.no_edit:
            return {
                "response": "알겠어요. 주문은 그대로 둘게요.",
                "action": "MARKET_EDIT_KEPT",
                "market_edit_list": [],
                "selected_market_edit": None,
                "market_edit_pending": None
            }

        # 또 여러 개에 맞으면 맞는 것만 다시 묻는다
        if candidates:
            return ask_market_edit_target(candidates, MARKET_EDIT_SEVERAL, {"new_quantity": new_quantity, "change": change})

        # 고르던 목록에 없는 물건을 말하면 지금 주문 내역을 다시 불러와 아래 1턴처럼 처음부터 찾는다 (취소와 같게)
        if not decision.not_found:
            selected = next((item for item in edit_list if item["item_id"] == decision.item_id), None)
            if selected is None:
                return {
                    "response": "어떤 물건의 수량을 바꿀지 잘 모르겠어요. 목록에서 번호나 물건 이름으로 말씀해 주세요.",
                    "action": "market_edit_selection"
                }
            return apply_market_edit_quantity(selected, new_quantity, change, edit_list)

    # 1턴: 수량을 바꾸고 싶다고 말한 경우 (확인 중에 다른 물건을 말한 market_edit_change 도 여기서 새로 찾는다)
    result = my_open_market_items(session_token)
    if result.get("success") is False:
        return {
            "response": result.get("user_message", "주문 내역을 불러오지 못했어요."),
            "action": "MARKET_SERVICE_ERROR"
        }

    edit_list = result["data"]
    closed_items = result.get("closed_items") or []  # [AI 추가] 261103 마감돼 바꿀 수 없는 품목

    # [AI 추가] 261103 FE 요청(취소와 같게): 말한 물건이 마감된 방문에도 있으면 먼저 짚는다
    closed_notice, only_closed = closed_market_notice(read_edit_mentions(text)[0], edit_list, closed_items, "바꿀")
    if closed_notice and only_closed:  # 마감된 방문에만 있음 (또는 마감된 날짜를 콕 집어 말함)
        return {
            "market_edit_list": edit_list,
            "selected_market_edit": None,
            "market_edit_pending": None,
            "response": f"{closed_notice} {MARKET_CLOSED_TELL_STAFF}",
            "action": "market_edit_selection" if edit_list else "MARKET_EDIT_EMPTY"
        }

    if not edit_list:
        response = "지금 수량을 바꿀 수 있는 주문이 없어요."
        if closed_items:  # [AI 수정] 261103 sent_count -> closed_items
            # 마감이 지난 주문은 키오스크에서 바꿀 수 없다
            response += "\n요청 마감이 지난 주문은 방문일에 마트 직원에게 말씀해 주세요."
        return {
            "response": response,
            "action": "MARKET_EDIT_EMPTY",  # 바꿀 수 있는 주문 없음
            "market_edit_list": [],
            "selected_market_edit": None,
            "market_edit_pending": None
        }

    # 발화에서 이미 물건을 지목했다면 목록 없이 바로 수량 확인으로 간다 ("쌀 두 개로 바꿔줘")
    decision, candidates = select_market_edit_target(text, edit_list, selecting=False)

    # 여러 개에 맞으면 ("쌀" 이 두 방문일에) 맞는 것만 보여 주고 묻는다. 들은 수량은 남긴다
    if candidates:  # [AI 수정] 261103 마감된 방문에도 있으면 안내를 앞에 붙인다
        heading = f"{closed_notice} {MARKET_EDIT_SEVERAL}" if closed_notice else MARKET_EDIT_SEVERAL
        return ask_market_edit_target(candidates, heading, {"new_quantity": decision.new_quantity, "change": decision.change})

    selected = next((item for item in edit_list if item["item_id"] == decision.item_id), None)
    if selected is not None:
        out = apply_market_edit_quantity(selected, decision.new_quantity, decision.change, edit_list)
        if closed_notice:  # [AI 추가] 261103 마감된 방문에도 있으면: 수량을 물을 때는 질문 앞에, 확인 질문(check_market_edit)에는 맨 위에 붙인다
            if out.get("response"):
                out["response"] = f"{closed_notice}\n{out['response']}"
            out["selected_market_edit"] = {**out["selected_market_edit"], "closed_notice": closed_notice}
        return out

    # 말한 물건이 바꿀 수 있는 주문에 없으면 전체 목록 대신 그렇다고 알리고 다시 묻는다
    if decision.not_found:
        return {
            "market_edit_list": edit_list,  # 다음 말도 지금 주문 내역에서 찾는다
            "selected_market_edit": None,
            "market_edit_pending": None,
            "response": (
                "말씀하신 물건은 지금 수량을 바꿀 수 있는 주문에 없어요. 취소했거나 요청 마감이 지났을 수 있어요.\n"
                "수량을 바꾸실 물건을 다시 말씀해 주세요."
            ),
            "action": "market_edit_selection"
        }

    return ask_market_edit_target(edit_list, "주문하신 물건이에요.", {"new_quantity": decision.new_quantity, "change": decision.change})

def route_after_market_edit(state: AppState):  # (라우팅 함수) 구매 수정을 위해 우선 구매 내역 보여줌
    if state.get("action") in ("MARKET_EDIT_SELECTED", "market_edit_confirm"):  # 개수 수정할 물건이 정해졌거나 확인 답이 왔으면
        return "check"  # check_market_edit

    return "end"

def ask_market_edit_confirm(selected: dict, heading: str | None = None) -> dict:  # 고른 물건의 개수를 정말 수정할지 묻는다
    heading = heading or selected.get("closed_notice")  # [AI 추가] 261103 "11월 2일 쌀은 마감돼서 바꿀 수 없어요." (취소와 같게)
    lines = [heading] if heading else []
    lines.append(f"{_order_item_text(selected)}")  # 지금 주문 ("11월 5일 방문 - 쌀 1포대")

    # 바꾼 뒤의 예상 금액을 보여준다 (합쳐진 줄도 단가는 같으므로 지금 금액 / 지금 수량 = 단가)
    new_quantity = selected["new_quantity"]
    if selected.get("expected_amount") and selected.get("quantity"):
        new_amount = round(selected["expected_amount"] / selected["quantity"] * new_quantity)
        lines.append(f"(바꾸면 약 {new_amount:,}원)")
    
    # 몇으로 바뀌는지 질문에 넣는다. 프론트가 이 문장으로 확인 팝업을 알아보기도 한다 (프론트 담당자에게 문장 공유 필요)
    lines.append(f"{_with_object(selected['name'])} {new_quantity}{_with_ro(selected.get('unit') or '개')} 바꿀까요?")

    return {
        "response": "\n".join(lines),
        "action": "market_edit_confirm",
        "market_edit_confirm": None
    }

def check_market_edit_node(state: AppState):  # 다시한번 해당 물건의 개수를 수정할지 묻는 노드
    selected = state.get("selected_market_edit")

    if not selected:
        return {
            "response": "수정할 물건을 확인할 수 없어요.",
            "action": "MARKET_EDIT_FAILED",
            "selected_market_edit": None
        }
    
    # 3턴: 확인 질문에 대한 답
    if state.get("action") == "market_edit_confirm":
        decision = state.get("market_edit_confirm")

        if decision == "reject":
            return {
                "response": f"알겠어요. {selected['name']} 주문은 수정하지 않을게요.",
                "action": "MARKET_EDIT_KEPT",
                "market_edit_list": [],
                "selected_market_edit": None
            }

        # 다른 물건을 말하면 확인 중이던 물건은 두고, market_edit 에서 그 말로 다시 찾아 다시 확인한다
        if decision == "modify":
            return {
                "action": "market_edit_change",  # route_confirm_market_edit -> modify -> market_edit (1턴처럼 새로 찾는다)
                "selected_market_edit": None,
                "market_edit_confirm": None
            }

        # [AI 추가] "계란도 수량 바꿀래": 지금은 한 번에 하나만 수정하므로 확인 중인 물건부터 다시 묻는다
        if decision == "add":
            return ask_market_edit_confirm(selected, "한 번에 하나씩 수정할 수 있어요. 이 주문부터 정리할게요.")

        return {}  # confirm -> connect_backend_market_edit

    # 2턴: 확인 질문
    return ask_market_edit_confirm(selected)

def route_confirm_market_edit(state: AppState):  # (라우팅 함수) 수정 확정 / 거절 / 답 대기
    if state.get("action") == "market_edit_confirm" and state.get("market_edit_confirm") == "confirm":  # 개수 수정 확정
        return "confirm"

    if state.get("action") == "MARKET_EDIT_KEPT":  # 그냥 개수 수정 안하기로
        return "reject"
    
    if state.get("action") == "market_edit_change":  # 다른 물건의 개수 수정할 것
        return "modify"

    return "wait"  # 확인 질문을 막 한 경우 -> 사용자 답을 기다린다

def connect_backend_market_edit_node(state: AppState):
    selected = state.get("selected_market_edit")
    clear = {
        "market_edit_list": [],
        "selected_market_edit": None,
        "market_edit_confirm": None,
        "market_edit_pending": None
    }
    new_quantity = selected["new_quantity"]  # 새 수량
    unit = selected.get("unit") or "개"
    first, *rest = selected["parts"]

    # 한 줄로 합쳐 보여준 주문 (같은 방문일에 같은 물건을 여러 번 주문) 은 사용자가 본 합계가 새 수량이 되도록 첫 주문을 새 수량으로 바꾸고 나머지 주문은 취소한다.
    # (part 마다 새 수량으로 바꾸면 1포대+1포대를 "3포대로" 했을 때 3+3=6포대가 된다)
    result = change_market_request_item_quantity(
        item_id=first["item_id"],
        quantity=new_quantity,
        expected_version=first["item_version"],
        session_token=state.get("session_token"),
    )
    if result.get("success") is False:
        # 실패 안내는 백엔드의 user_sentences 를 그대로 읽어 준다 (예: 요청 마감이 지난 경우)
        return {
            **clear,
            "response": result.get("user_message", "주문 수량을 바꾸지 못했어요."),
            "action": "MARKET_EDIT_FAILED"
        }

    for part in rest:
        result = cancel_market_request_item(
            item_id=part["item_id"],
            expected_version=part["item_version"],
            session_token=state.get("session_token"),
        )
        if result.get("success") is False:
            # 첫 주문은 이미 바뀌었으므로 어디까지 됐는지 알려 준다 (합계가 말한 수량보다 많을 수 있다)
            return {
                **clear,
                "response": (
                    f"{selected['name']} 주문 하나는 {new_quantity}{_with_ro(unit)} 바꿨지만, "
                    f"같은 날 따로 주문하신 {_with_topic(selected['name'])} 정리하지 못했어요. 주문 내역을 확인해 주세요.\n"
                    f"{result.get('user_message', '')}"
                ).strip(),
                "action": "MARKET_EDIT_FAILED"
            }

    return {
        **clear,
        "response": f"{selected['name']} 주문을 {new_quantity}{_with_ro(unit)} 바꿨어요.",
        "action": "MARKET_EDIT_COMPLETED"
    }
