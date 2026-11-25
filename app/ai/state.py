from typing import TypedDict, Literal, Optional

class AppState(TypedDict, total=False):
    member_id: str
    user_profile: dict
    session_id: str

    # 입력 방식
    input_mode: str   # "VOICE" | "TEXT"

    # 음성/텍스트 경로
    user_message: str

    # 터치 경로
    selected_id: str
    selected_quantity: int
    confirmed: bool

    # Backend API 인증용
    session_token: str

    # 사용자가 지금 보고 있는 화면 (프론트가 요청에 실어 보냄) [AI 추가] 261029
    # {"screen": "C-02", "record_id": 화면에 띄운 대상 ID, "version_no": 버전}. 무슨 기록인지는 화면 코드를 보고 각 기능이 해석한다
    # 페이지가 있는 화면이면 다음 3가지도 추가됨 "visible_ids": 지금 쪽에 보이는 항목 ID(위→아래), "page": 지금 쪽(0부터), "page_count": 전체 쪽 수
    # [AI 추가] 261116 통합 검색 결과 화면(C-08)이면 "visible_items": [{"no": 화면의 전체 번호, "type": LOCAL_GOV|VILLAGE_HEAD|WELFARE, "id": ...}] 도 추가됨
    screen_context: Optional[dict]
    # [AI 추가] 261118 지난 턴 요청의 화면. 화면을 안 옮기는 질문(정보 수정·후기 확인, 종료 확인)은 이 화면이 「질문한 화면」 (FE 회신 261109)
    last_request_screen: Optional[str]
    # [AI 추가] 261120 재질문(「뭐라고?」) — 지금 답을 기다리는 확인 질문의 스냅샷. 질문을 돌려줄 때 기록하고 대기가 풀리면 지운다
    # {"action", "screen", "target_id", "target_version", "content": 날짜·시각·장소, "text": 그때 읽은 질문}. 첫 적용: 품앗이 지원 확인(E-08)
    last_question: Optional[dict]
    # [AI 추가] 261123 재질문(「뭐라고?」) — 그 화면에서 방금 읽어 준 답. 다시 말해 달라면 LLM 없이 그대로 다시 읽는다
    # {"screen", "target_id", "version_no", "response", "speech"}. 그 화면·대상을 떠나면 screen_guard 가 지운다. 첫 적용: 공지 상세(C-02)
    last_spoken: Optional[dict]

    # # Supervisor # #
    selected_agent: str  # 멀티에이전트: exit_check, login, other, 
    active_flow: Optional[str]  # 현재 활성화된 기능. 특정 기능이 완전히 끝나거나 빠져나오면 None

    # # 회원 요청 # # [AI 추가] 261014
    member_request_intent: str  # CHANGE_REQUEST | FEEDBACK

    # 정보 수정 요청 [AI 추가] 261015
    info_change_state: Optional[dict]  # topic, details(주민이 한 말 목록), summary_text, related_program_id, confirmed
    info_change_next: Optional[str]  # 이번 턴에 갈 단계 (topic, detail, confirm, summary, submit, wait, end)

    # 이용 후기·건의 [백엔드 추가] 261015 — member_request.py·graph.py는 썼는데 여기 선언이
    # 빠져 있어서 LangGraph가 이 두 값을 상태에 반영하지 않고 버렸다(선언 안 된 키는 채널이 없어
    # 다음 노드로 안 넘어감). 그래서 "건의할 게 있어요" 첫 턴이 빈 응답으로 끝나던 버그였음.
    feedback_state: Optional[dict]  # service_type, category, sentiment, details, pending_messages, summary_text, help_request_id, market_visit_id, confirmed
    feedback_next: Optional[str]  # 이번 턴에 갈 단계 (service, category, detail, confirm, submit, summary, wait, end)

    # # 마을 정보 # #
    village_intent: str
    notice_list: list[dict]
    all_notices: Optional[list[dict]]  # [AI 추가] 261125 이번 턴에 받은 게시 중인 공지 전체. 공지 찾기(village_info 7단계)가 받았으면 검색(browse_notices)이 다시 받지 않고 쓴다. 매 턴 비운다

    current_notice_id: Optional[str]
    current_notice_version_no: Optional[int]  # 답한 공지의 버전. 백엔드가 공지 상세 화면으로 이동할 때 쓴다 [AI 추가] 260929
    searched_ids: Optional[list[str]]  # [AI 추가] 261110 이번 턴에 검색으로 골라 읽어 준 공지 ID (번호 순서). 응답 searched_ids 로 나가 화면이 같은 목록을 보여 준다. 매 턴 비운다
    searched_keywords: Optional[list[str]]  # [AI 추가] 261115 이번 턴 키워드 검색의 검색어. searched_ids 를 보낸 턴에만 채운다. 매 턴 비운다
    searched_items: Optional[list[dict]]  # [AI 추가] 261116 통합 검색 결과 [{"type": LOCAL_GOV|VILLAGE_HEAD|WELFARE, "id": ...}] (지자체 -> 이장 -> 복지 순 = 화면 번호). 응답 searched_items 로 나간다. 매 턴 비운다
    question: Optional[str]
    notice_context: dict
    current_welfare_program_id: Optional[str]  # 번호로 고른 복지 사업. 응답의 focus_record_id 로 나가 복지 상세(W-02)를 연다 [AI 추가] 261030
    current_welfare_version_no: Optional[int]  # 답한 복지 공지의 버전. 백엔드가 공지 상세 화면으로 이동할 때 쓴다 [AI 추가] 261030

    # # 장터 # #
    market_intent: str  # MARKET_CANCEL: , MARKET_PURCHASE: , MARKET_CART, MARKET_VISIT: , MARKET_DELIVERY_DATE: 지금 주문하면 받는 날, MARKET_HISTORY:

    # 방문 장터
    market_visit_list: list[dict]

    # 장터 구매
    market_order_phase: Optional[str]  # 구매 과정에서 지금 어느 단계인지
    market_product_list: list[dict]  # 번호를 붙여 보여준 상품 목록 (혹은 검색으로 추린 목록) [AI 추가] 260929
    market_items_on_hold: dict  # 수량을 아직 못 정해서 장바구니에 담지 못한 물건  [AI 수정] 261017
    market_missing_fields: list[str]  # 사려는 물건에 대해 수집되지 않은 정보
    market_confirm: Optional[str]  # confirm: 해당 물건 주문할 것, modify: 다른 물건으로 바꿀 것, reject: 그 물건 그냥 안설것
    market_reorder: Optional[dict]  # [AI 추가] 261104 「지난번과 같아요」로 담은 결과 {visit_date, added: [{product_id, name, quantity}], missing: [이름]}
    market_removed_items: Optional[list[str]]  # [AI 추가] 261123 이번 턴에 장바구니에서 뺀 상품 이름 (「휴지를 뺐어요」). 매 턴 비운다
    market_opened: Optional[bool]  # [AI 추가] 261115 이번 턴에 공동구매 주문 흐름을 막 열었으면 True. 화면이 안 정해진 답이면 D-01 로 보낸다. 매 턴 비운다

    # 장터 주문 취소 [AI 추가] 260929
    market_cancel_list: list[dict]  # 취소할 수 있는 내 주문 품목 (요청 접수 상태 = 요청 마감 전)
    selected_market_cancel: Optional[dict]
    market_cancel_confirm: Optional[str]  # "confirm" | "reject"

    # 장터 주문 수정 [AI 추가] 261103
    market_edit_list: list[dict]  # 수정할 수 있는 내 주문 품목 (요청 접수 상태 = 요청 마감 전)
    selected_market_edit: Optional[dict]
    market_edit_confirm: Optional[str]  # "confirm" | "reject"
    market_edit_pending: Optional[dict]  # [AI 추가] 261103 대상을 다시 묻는 동안 먼저 들은 수량 {"new_quantity": int|None, "change": int|None}

    # # 품앗이 # #
    pumasi_intent: str  # PUMASI_CANCEL, PUMASI_LIST, PUMASI_APPLY, PUMASI_REQUEST

    # 품앗이 지원
    # searched_product_ids: Optional[list[str]]  # [AI 추가] 261125 (FE 반영 전까지 주석) 이번 턴에 검색으로 추려 읽어 준 장터 상품 product_id (번호 순서). 매 턴 비운다
    searched_help_ids: Optional[list[str]]  # [AI 추가] 261120 이번 턴에 추려 읽어 준 품앗이 지원 후보 help_request_id (번호 순서). 응답 searched_help_ids 로 나가 E-06 이 그 모집만 보여 준다. 매 턴 비운다
    pumasi_help_request_list: list[dict]  # 지원 가능한 품앗이 (지원할 품앗이를 번호로 고를 때 씀)
    pumasi_last_list: list[dict]  # 직전에 보여준 일반 품앗이 목록/검색 결과 ("나도 참여할게", "2번 할게" 가 가리키는 대상) [AI 추가] 261012
    pumasi_list_followup: Optional[str]  # 빈 검색 결과 뒤 혼잣말이면 "COMMENT" (목록 노드가 다음에 할 일을 묻는다) [AI 추가] 261012
    my_pumasi_application_list: list[dict]  # 내가 지원한 품앗이 (지원 완료·지원 취소 + 작업일 안 지남) [AI 추가] 260929 [AI 수정] 261008
    selected_pumasi: dict
    pumasi_apply_confirm: Optional[str]
    conflicting_pumasi: Optional[dict]
    pumasi_apply_confirm_conflict: Optional[str]  # "change" | "keep"
    pumasi_apply_phase: Optional[str]
    work_date: Optional[str] = None

    # 품앗이 신청
    pumasi_request_state: Optional[dict]
    pumasi_missing_fields: Optional[list]
    pumasi_confirm: Optional[str]  # "confirm" | "reject" | "modify"
    pumasi_slot_answer: Optional[str]  # 묻는 항목에 대한 답의 성격 VALUE/DEFER/STOP/OTHER (pumasi 노드가 보고 pumasi_request 가 쓴다) [AI 추가] 261012
    pumasi_request_notice: Optional[str]  # 다음 질문 앞에 붙일 안내 (받지 못한 값의 이유 등) [AI 추가] 261012

    # 품앗이 지원 취소 [AI 추가] 260928
    pumasi_cancel_list: list[dict]  # 취소할 수 있는 내 지원 목록 (지원 완료 + 작업일 안 지남)
    selected_pumasi_cancel: Optional[dict]
    pumasi_cancel_confirm: Optional[str]  # "confirm" | "reject"

    # # 종료 결정 # #
    exit_confirm_decision: Literal["exit", "continue"]
    should_end: bool  # 평소에는 False
    exit_confirm_pending: bool  # 중단할지 말지 확인 기다리기

    
    # Frontend/Backend가 읽을 값
    action: Optional[str]
    kiosk_command: Optional[str]  # [AI 추가] 261028 이번 턴에만 보내는 키오스크 조작 명령 (VOLUME_UP/VOLUME_DOWN, GO_BACK/GO_HOME, NEXT_PAGE/PREV_PAGE/PAGE_EDGE). 있으면 응답의 action 으로 나간다. 저장된 action(진행 단계)은 그대로 둔다.
    kiosk_route: Optional[str]  # [AI 추가] 261028 supervisor 가 고른 키오스크 조작 종류 (volume_up/volume_down, go_back/go_home)
    face_enroll_unclear_count: int  # [AI 추가] 261117 얼굴 등록 제안(A-04F)에서 알 수 없는 대답 횟수. 2번째면 등록 안 함. A-04F 가 아니면 supervisor 가 0으로
    response: str
    speech: Optional[list[str]]  # [AI 추가] 261016 소리로 읽을 문장. None 이면 response 전체를 읽는다. 상품 목록처럼 화면에 보이는 긴 목록은 response 에만 두고 여기에는 첫 문장과 마지막 질문만 둔다.
    # [백엔드 수정] 완료 화면(E-05/E-09/D-05)에서 프론트가 바로 조회할 수 있게. 그 외에는 None.
    # TypedDict에 키를 먼저 선언해야 그래프가 이 값을 실어 나른다(선언 안 하면 조용히 사라짐).
    help_request_id: Optional[str]
    market_request_id: Optional[str]
    uncertain_fields: list[str]  # [AI, 백엔드 추가] 261014
