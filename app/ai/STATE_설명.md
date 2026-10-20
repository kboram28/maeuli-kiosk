# State 설명
LangGraph 기반 그래프 워크플로우에서 사용하는 상태를 정리한 마크다운 파일

# 장터구매
- market_intent (str) : 장터구매에서 무엇을 할지 결정
    - MARKET_CANCEL: 구매 취소
    - MARKET_PURCHASE: 물건 구매
    - MARKET_CART: 장바구니 조회
    - MARKET_VISIT: 방문한 이동 장터 리스트 조회
    - MARKET_HISTORY: 구매 이력 확인

- market_visit_list : 방문 장터

## 장터 구매
- market_items_on_hold: dict  # 주문하려는 물건의 상태 (몇 개 살지 결정하지 못해서 장바구니에 담지 못한 물건)
    - {"items": [{"product": 물건 이름, "quantity": 물건 개수}]}
- market_missing_fields: list[str]  # 사려는 물건에 대해 수집되지 않은 정보
    - ["items"] : 
    - ["quantity"] : 선택한 물건의 개수 정보가 제공되지 않았다.
    - [] : 선택한 물건의 이름, 개수 정보 모두 제공했다.
- market_order_phase: Optional[str]  # 구매 과정에서 지금 어느 단계인지 
    - collecting: 물건과 수량을 받아 담는 중
    - awaiting_product: 물건 목록만 보여주고 사용자 선택을 기다리는 중
    - confirming: 물건 구매 확정을 기다리는 중
- market_confirm: Optional[str] 
    - confirm: 해당 물건 구매하기로 확정
    - modify: 다른 물건으로 바꿀 것
    - reject: 그 물건 그냥 안살것
- market_product_list: list[dict]
    - 번호를 붙여 보여준 물건 목록 (검색으로 추린 목록일 수 있다)

## 구매 취소
- market_cancel_list: list[dict]
    - 취소할 수 있는 내 주문 품목 (요청 접수 상태 = 요청 마감 전)
- selected_market_cancel: Optional[dict]
    - 
- market_cancel_confirm: Optional[str]
    - "confirm"
    - "reject"

## 방문 장터
- market_visit_list: list[dict]


# 품앗이
- pumasi_intent: str
    - PUMASI_CANCEL
    - PUMASI_LIST
    - PUMASI_APPLY
    - PUMASI_REQUEST

## 품앗이 지원
- pumasi_help_request_list: list[dict]  # 지원 가능한 품앗이 (지원할 품앗이를 번호로 고를 때 씀)
- pumasi_last_list: list[dict]  # 직전에 보여준 일반 품앗이 목록/검색 결과 ("나도 참여할게", "2번 할게" 가 가리키는 대상) [AI 추가] 261012
- pumasi_list_followup: Optional[str]  # 빈 검색 결과 뒤 혼잣말이면 "COMMENT" (목록 노드가 다음에 할 일을 묻는다) [AI 추가] 261012
- my_pumasi_application_list: list[dict]  # 내가 지원한 품앗이 (지원 완료·지원 취소 + 작업일 안 지남) [AI 추가] 260929 [AI 수정] 261008
- selected_pumasi: dict
- pumasi_apply_confirm: Optional[str]
- conflicting_pumasi: Optional[dict]
- pumasi_apply_confirm_conflict: Optional[str]  # "change" | "keep"
- pumasi_apply_phase: Optional[str]
- work_date: Optional[str] = None

## 품앗이 신청
- pumasi_request_state: Optional[dict]
- pumasi_missing_fields: Optional[list]
- pumasi_confirm: Optional[str]  # "confirm" | "reject" | "modify"
- pumasi_slot_answer: Optional[str]  # 묻는 항목에 대한 답의 성격 VALUE/DEFER/STOP/OTHER (pumasi 노드가 보고 pumasi_request 가 쓴다) [AI 추가] 261012
- pumasi_request_notice: Optional[str]  # 다음 질문 앞에 붙일 안내 (받지 못한 값의 이유 등) [AI 추가] 261012

## 품앗이 지원 취소 [AI 추가] 260928
- pumasi_cancel_list: list[dict]  # 취소할 수 있는 내 지원 목록 (지원 완료 + 작업일 안 지남)
- selected_pumasi_cancel: Optional[dict]
- pumasi_cancel_confirm: Optional[str]  # "confirm" | "reject"


# 마을 공지
