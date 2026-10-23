# State 설명
LangGraph 기반 그래프 워크플로우에서 사용하는 상태를 정리한 마크다운 파일


# 장터
- market_intent (str) : 장터구매에서 무엇을 할지 결정
    - MARKET_CANCEL: 구매 취소
    - MARKET_PURCHASE: 물건 구매
    - MARKET_CART: 장바구니 조회
    - MARKET_VISIT: 방문한 이동 장터 리스트 조회
    - MARKET_HISTORY: 구매 이력 확인

## 구매
- market_items_on_hold: dict  # 주문하려는 물건의 상태 (몇 개 살지 결정하지 못해서 장바구니에 담지 못한 물건)
    - {"items": [{"product": 물건 이름, "quantity": 물건 개수}]}
- market_missing_fields: list[str]  # 사려는 물건에 대해 수집되지 않은 정보
    - ["items"] : 주문할 물건이 없다. (장바구니가 비어 있거나, 장바구니를 불러오지 못했다)
    - ["quantity"] : 선택한 물건의 개수 정보가 제공되지 않았다.
    - [] : 선택한 물건의 이름, 개수 정보 모두 제공했다.
- market_order_phase: Optional[str]  # 구매 과정에서 지금 어느 단계인지 
    - collecting: 물건과 수량을 받아 담는 중
    - awaiting_product: 물건 목록만 보여주고 사용자 선택을 기다리는 중
    - confirming: 물건 구매 확정을 기다리는 중
- market_confirm: Optional[str]  # 구매 확인 단계(confirming)에서 사용자가 내린 결정
    - confirm: 해당 물건 구매하기로 확정
    - modify: 다른 물건으로 바꿀 것
    - reject: 그 물건 그냥 안살것
- market_product_list: list[dict]
    - 번호를 붙여 보여준 물건 목록 (검색으로 추린 목록일 수 있다)

## 구매 취소
- market_cancel_list: list[dict]
    - 취소할 수 있는 내 주문 품목 (요청 접수 상태 = 요청 마감 전)
- selected_market_cancel: Optional[dict]
    - market_cancel_list 중 사용자가 취소하겠다고 고른 품목 (목록에서 번호/이름으로 고르거나, 처음 말할 때 바로 지목한 품목)
- market_cancel_confirm: Optional[str]  # "정말 취소할까요?" 질문에 대한 사용자의 답
    - "confirm": 고른 품목 주문 취소하기로 확정
    - "reject": 취소하지 않고 주문 그대로 둘 것

## 방문 장터
- market_visit_list: list[dict]
    - 예정된 이동장터 방문 일정 목록 (장터, 방문 날짜, 도착 시간)


# 품앗이
- pumasi_intent: str  # 품앗이에서 무엇을 할지 결정
    - PUMASI_CANCEL: 내가 지원한 품앗이 취소
    - PUMASI_LIST: 품앗이 목록 / 내 지원 내역 조회
    - PUMASI_APPLY: 남의 품앗이에 지원
    - PUMASI_REQUEST: 내 품앗이 모집 등록 (도와줄 사람 구하기)
    - PUMASI_RESULT_REPORT: 내가 모집한 품앗이 결과 보고

```
{
    "help_request_id": "HR001",
    "request_version": 1,
    "work_date": "2026-09-21",
    "time_slot": {
        "code": "MORNING",
        "label": "오전"
    },
    "place": "마을회관 앞 화단",
    "task": "마을회관 화단 잡초 뽑기",
    "task_type": "FARM_WORK",
    "equipment": "호미, 장갑",
    "headcount": 3,
    "applied_count": 1,
    "request_status": {
        "code": "RECRUITING",
        "label": "모집 중"
    },
    "apply_deadline_at": "2026-09-20T18:00:00+09:00"
},
```

## 품앗이 지원
- pumasi_help_request_list: list[dict]  # 지원 가능한 품앗이 (지원할 품앗이를 번호로 고를 때 씀)
- pumasi_last_list: list[dict]  # 직전에 보여준 일반 품앗이 목록/검색 결과 ("나도 참여할게", "2번 할게" 가 가리키는 대상) [AI 추가] 261012
- pumasi_list_followup: Optional[str]  # 빈 검색 결과 뒤 혼잣말이면 "COMMENT" (목록 노드가 다음에 할 일을 묻는다) [AI 추가] 261012
    - "COMMENT": 결과가 없다는 데 대한 혼잣말·감탄 ("없네", "아쉽다")
    - None: 그 외 (다시 검색, 모집, 지원, 취소, 결과 보고는 pumasi_intent 로 바로 보낸다)
- my_pumasi_application_list: list[dict]  # 내가 지원한 품앗이 (지원 완료·지원 취소 + 작업일 안 지남) [AI 추가] 260929 [AI 수정] 261008
- selected_pumasi: dict  # 선택된 품앗이
    - 사용자가 지원하겠다고 고른 품앗이 (위 예시와 같은 모양)
- pumasi_apply_confirm: Optional[str]  # "이 품앗이에 지원하시겠어요?" 질문에 대한 사용자의 답
    - confirm: 고른 품앗이에 지원하기로 확정
    - reject: 그 품앗이에는 지원하지 않을 것
- conflicting_pumasi: Optional[dict]  # 고른 품앗이와 날짜·시간대가 겹치는, 이미 지원한 품앗이
    - 고른 품앗이와 날짜·시간대가 겹치는, 이미 지원한 품앗이
    - None: 겹치는 품앗이 없음
- pumasi_apply_confirm_conflict: Optional[str]  # "change" | "keep"  일정이 겹칠 때 어느 품앗이로 할지 사용자의 답
    - change: 기존 지원을 취소하고 새로 고른 품앗이로 바꿀 것
    - keep: 기존에 지원한 품앗이를 그대로 유지할 것
    - None: 아직 못 골랐다 ("둘 다 할게", "모르겠어" 이면 같은 질문을 다시 한다)
- pumasi_apply_phase: Optional[str]  # 지원 과정에서 지금 어느 단계인지
    - conflict_confirming: 일정이 겹쳐 어느 품앗이로 할지 답을 기다리는 중
    - None: 겹침 확인 단계가 아님
- work_date: Optional[str] = None
    - 현재 코드에서 state 값으로 직접 쓰는 곳은 없다 (작업 날짜는 selected_pumasi, pumasi_request_state 안의 work_date 를 쓴다)

## 품앗이 신청
- pumasi_request_state: Optional[dict]  # 지금까지 모은 품앗이 모집 내용
    - {"work_date", "time_slot", "place", "task", "equipment", "headcount", "apply_deadline_at"}
- pumasi_missing_fields: Optional[list]  # 모집 내용 중 아직 수집되지 않은 항목 (맨 앞 항목을 다음에 묻는다)
    - ["work_date", "time_slot", ...] : 아래 순서대로 빠진 항목
        - work_date: 작업 날짜
        - time_slot: 시간대 (오전/오후/종일)
        - place: 장소
        - task: 할 일
        - equipment: 준비물
        - headcount: 모집 인원
        - apply_deadline_at: 지원 마감
    - [] : 모집 내용을 모두 받았다. (최종 확인 단계로 간다)
- pumasi_confirm: Optional[str]  # "confirm" | "reject" | "modify"  "이 내용으로 모집할까요?" 질문에 대한 사용자의 답
    - confirm: 지금 내용 그대로 모집 등록
    - reject: 모집 등록 자체를 그만둘 것
    - modify: 내용 일부를 바꿀 것
    - hold: 아직 못 정함 (요약을 다시 보여주고 답을 기다린다)
- pumasi_slot_answer: Optional[str]  # 묻는 항목에 대한 답의 성격 VALUE/DEFER/STOP/OTHER (pumasi 노드가 보고 pumasi_request 가 쓴다) [AI 추가] 261012
    - VALUE: 모집 정보를 말했다 (물은 항목이든 다른 항목이든)
    - DEFER: 그 항목은 나중에 정하겠다
    - STOP: 모집 등록 자체를 그만둔다
    - OTHER: 모집 정보가 없는 말 (확인·재촉·되묻기 등)
    - None: Python 으로 바로 값을 뽑아서 분류할 필요가 없었다
- pumasi_request_notice: Optional[str]  # 다음 질문 앞에 붙일 안내 (받지 못한 값의 이유 등) [AI 추가] 261012

## 품앗이 지원 취소 [AI 추가] 260928
- pumasi_cancel_list: list[dict]  # 취소할 수 있는 내 지원 목록 (지원 완료 + 작업일 안 지남)
- selected_pumasi_cancel: Optional[dict]
    - pumasi_cancel_list 중 사용자가 취소하겠다고 고른 품앗이 (목록에서 고르거나, 처음 말할 때 바로 지목한 품앗이)
- pumasi_cancel_confirm: Optional[str]  # "confirm" | "reject"  "정말 취소할까요?" 질문에 대한 사용자의 답
    - confirm: 고른 품앗이 지원 취소하기로 확정
    - reject: 취소하지 않고 지원 그대로 둘 것


# 마을 공지

- village_intent: str  # 마을 공지에서 무엇을 할지 결정
    - NOTICE_BROWSE: 공지 목록 보여주기 (조건 검색 결과일 수 있다)
    - NOTICE_QUESTION: 특정 공지 하나에 대해 답하기 (번호로 고르기, "다음 공지", 보던 공지에 대한 질문 등)
- notice_list: list[dict]  # 백엔드에서 받아 둔 최근 공지 목록 (최근 20건, 비어 있으면 다시 불러온다)
- current_notice_id: Optional[str]  # 지금 보고 있는 공지 (마지막으로 답한 공지)
    - "이거 언제야?", "다음 거" 처럼 대상 없이 물을 때 기준이 된다
- current_notice_version_no: Optional[int]  # 답한 공지의 버전. 백엔드가 공지 상세 화면으로 이동할 때 쓴다 [AI 추가] 260929
- question: Optional[str]  # 공지에 대해 물어본 사용자 발화 (답변 노드가 이 질문으로 답을 만든다)
- notice_context: dict  # 공지 대화의 문맥
    - 다음 턴에도 남는 값
        - items: 번호를 붙여 화면에 보여준 공지 목록 (번호 선택 기준)
        - viewed: 최근에 본 공지 (최대 3개, "저번 공지"가 어느 것인지 찾을 때 후보)
    - 이번 턴에만 쓰고 지우는 값
        - query: 사용자 발화에서 뽑은 검색 조건
        - target: 답할 공지 id
        - target_version: 답할 공지의 버전 ("다음 공지"로 넘어갔을 때)
        - candidates: 대상이 여러 개라 사용자에게 다시 고르게 할 공지 후보
        - keyword_rule: 검색어를 규칙으로 뽑았는지 여부 (True 인데 검색 결과가 없으면 LLM 으로 발화를 다시 읽는다)
        - nav_edge: "다음/이전 공지"로 넘어가다 목록 끝에 닿았는지
