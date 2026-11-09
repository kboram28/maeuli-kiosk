import json
from pathlib import Path

_MOCKS_DIR = Path(__file__).parent


def _load_mock_json(filename: str):
    with open(_MOCKS_DIR / filename, encoding="utf-8") as f:
        return json.load(f)


# # 사용자 정보 # #
# {
#     'member_id': '',  # (id PK) 회원 식별자
#     'village_id': '',  # (id FK) 소속 마을
#     'name': '',  # (string) 이름
#     'birth_date': '',  # (date) 생년월일
#     'gender': '',   # (code) 성별
#     'registration_status': '',  # (code) 등록 상태
#     'pin_hash': '',  # (string) 비밀번호 4자리 해시
#     'pin_failed_count': 0,  # (int) 연속 실패 횟수(성공시 0)
#     'locked_at': '',  # (datetime) 5회 실패 잠금 시각
#     'registration_id': '',  # (id FK) 현장 등록 신청에서 이어받은 건
#     'profile_version': 1,  # (int) 정보 버전(동시 수정 검사)
#     'created_at': '',  # (datetime) 등록 시각
#     'updated_at': ''  # (datetime) 마지막 변경 시각
# },
MOCK_USER_LIST = [
    {
        'member_id': 'MEM001',
        'village_id': 'VIL001',
        'name': '김영수',
        'birth_date': '1948-03-15',
        'gender': 'M',
        'registration_status': 'ACTIVE',
        'pin_hash': '$2b$12$mock_hash_1234',
        'pin_failed_count': 0,
        'locked_at': None,
        'registration_id': 'REG001',
        'profile_version': 1,
        'created_at': '2026-09-01T10:30:00',
        'updated_at': '2026-09-01T10:30:00'
    },
    {
        'member_id': 'MEM002',
        'village_id': 'VIL001',
        'name': '박순자',
        'birth_date': '1952-11-08',
        'gender': 'F',
        'registration_status': 'ACTIVE',
        'pin_hash': '$2b$12$mock_hash_5678',
        'pin_failed_count': 2,
        'locked_at': None,
        'registration_id': 'REG002',
        'profile_version': 2,
        'created_at': '2026-09-03T14:20:00',
        'updated_at': '2026-09-18T09:15:00'
    },
    {
        'member_id': 'MEM003',
        'village_id': 'VIL002',
        'name': '이철호',
        'birth_date': '1945-07-22',
        'gender': 'M',
        'registration_status': 'ACTIVE',
        'pin_hash': '$2b$12$mock_hash_9012',
        'pin_failed_count': 5,
        'locked_at': '2026-09-20T10:42:00',
        'registration_id': 'REG003',
        'profile_version': 1,
        'created_at': '2026-09-05T11:00:00',
        'updated_at': '2026-09-20T10:42:00'
    }
]

# # 마을 정보 # #
# 공지 출처 [AI 추가] 260929
# 지자체 공지(MOCK_NOTICE_*.json)와 마을이장 공지(MOCK_VILLAGE_NOTICE_*.json)를 notice_source 로 구분한다.
# (category 의 LOCAL 은 '지역별 소식'이라는 내용 분류라서 이장 공지 구분에 쓰면 안 된다)
NOTICE_SOURCE_LOCAL_GOV = "LOCAL_GOV"  # 지자체 공지
NOTICE_SOURCE_VILLAGE_HEAD = "VILLAGE_HEAD"  # 마을이장 공지


def _load_notices(list_file: str, versions_file: str, source: str):
    notices = [{**n, "notice_source": source} for n in _load_mock_json(list_file)]
    return notices, _load_mock_json(versions_file)


_GOV_NOTICES, _GOV_NOTICE_VERSIONS = _load_notices(
    "MOCK_NOTICE_LIST.json", "MOCK_NOTICE_VERSIONS.json", NOTICE_SOURCE_LOCAL_GOV)
_VILLAGE_NOTICES, _VILLAGE_NOTICE_VERSIONS = _load_notices(
    "MOCK_VILLAGE_NOTICE_LIST.json", "MOCK_VILLAGE_NOTICE_VERSIONS.json", NOTICE_SOURCE_VILLAGE_HEAD)

# 공지사항 목록 (지자체 + 마을이장, 게시 시작이 최근인 순)
MOCK_NOTICE_LIST = sorted(
    _GOV_NOTICES + _VILLAGE_NOTICES,
    key=lambda n: n["publish_start"],
    reverse=True,
)

# 공지사항별 상세정보
MOCK_NOTICE_VERSIONS = {**_GOV_NOTICE_VERSIONS, **_VILLAGE_NOTICE_VERSIONS}

# 복지 공지 [AI 추가] 261030
MOCK_WELFARE_PROGRAMS = _load_mock_json("MOCK_WELFARE_PROGRAMS.json")  # 마감일·신청 방법 포함 (화면과 같은 마감 임박순 정렬·상세 확인용)

# # 장터 # #
# {
#     "mart_id": "",  # 마트 식별자
#     "mart_name": "",  # 마트 이름
#     "contact_phone": "",  # 연락처
#     "is_active": True  # 거래 중 여부
# },

# 장터 목록
MOCK_MART_LIST = [
    {
        "mart_id": "MART-001",
        "mart_name": "영암행복장터",
        "contact_phone": "061-000-0001",
        "is_active": True
    },
    {
        "mart_id": "MART-002",
        "mart_name": "삼호우리장터",
        "contact_phone": "061-000-0002",
        "is_active": True
    },
    {
        "mart_id": "MART-003",
        "mart_name": "신북고향장터",
        "contact_phone": "061-000-0003",
        "is_active": False
    },
]

# 장터 방문 리스트
# {
#     "visit_id": "",  # 방문 일정 식별자
#     "mart_id": "",  # 마트
#     "village_id": "",  # 거래 마을
#     "visit_date": "",  # 방문일
#     "arrival_time_text": "",  # 도착 시간 안내(문구, 시간만 — [백엔드 수정] 261109)
#     "pickup_place": "",  # 받는 곳 [백엔드 추가] 261109 — FE 요청으로 arrival_time_text에서 분리
#     "order_deadline_at": "",  # 요청 마감(기본 방문일 -2일 18시 [백엔드 수정] 261109, 전엔 -3일이었음)
#     "visit_status": "",  # OPEN, CLOSE, DONE, CANCELLED
#     "cancel_reason": "",  # 취소 사유
#     "created_by_account_id": "",  # 등록 계정
#     "created_at": "",  # 등록 시각
# },
# [백엔드 수정] 261109 — FE 요청(261106·261108): 신청내역 맨 위 줄이 한 줄(약 21자)에 안 들어가서
# "시간+장소" 합친 문구를 "장소(pickup_place)"와 "시간만(arrival_time_text)"으로 나눔. 마감도
# "방문 2일 전 18시"로 팀 결정(전엔 이 목데이터가 3일 전으로 돼 있었음 — 신청내역에서 마감이
# 하루 일찍 뜨던 버그 원인).
MOCK_MARKET_VISIT_LIST = [
    {
        "visit_id": "VISIT-001",
        "mart_id": "MART-001",
        "village_id": "VILLAGE-001",
        "visit_date": "2026-09-22",
        "arrival_time_text": "오전 10시부터",
        "pickup_place": "마을회관 앞",
        "order_deadline_at": "2026-09-20T18:00:00+09:00",
        "visit_status": "OPEN",
        "cancel_reason": "",
        "created_by_account_id": "ACCOUNT-ADMIN-001",
        "created_at": "2026-09-15T09:00:00+09:00"
    },
    {
        "visit_id": "VISIT-002",
        "mart_id": "MART-002",
        "village_id": "VILLAGE-002",
        "visit_date": "2026-09-25",
        "arrival_time_text": "오후 2시부터",
        "pickup_place": "경로당 앞",
        "order_deadline_at": "2026-09-23T18:00:00+09:00",
        "visit_status": "OPEN",
        "cancel_reason": "",
        "created_by_account_id": "ACCOUNT-ADMIN-001",
        "created_at": "2026-09-16T10:30:00+09:00"
    },
    {
        "visit_id": "VISIT-003",
        "mart_id": "MART-003",
        "village_id": "VILLAGE-003",
        "visit_date": "2026-09-17",
        "arrival_time_text": "오전 11시부터",
        "pickup_place": "마을 입구",
        "order_deadline_at": "2026-09-15T18:00:00+09:00",
        "visit_status": "CANCELLED",
        "cancel_reason": "장터 운영 중단으로 방문 일정 취소",
        "created_by_account_id": "ACCOUNT-ADMIN-002",
        "created_at": "2026-09-10T14:00:00+09:00"
    },
]

# 상품 리스트
# {
#     "product_id": "",  # (id) 품목 식별자
#     "mart_id": "",  # (id) 마트
#     "product_name": "",  # (string) 품목 이름
#     "spec_capacity": "",  # (string) 규격 - 용량
#     "spec_package": "",  # (string) 규격 - 포장 단위
#     "spec_count": "",  # (string) 규격 - 수량 표기
#     "spec_note": "",  # (string) 규격 - 기타
#     "price_hint": "",  # (decimal) 참고 가격 (결제 금액 아님)
#     "is_active": True,  # (boolean) 사용 여부
#     "updated_by_account_id": "",  # (id) 마지막 수정 계정
# },
MOCK_MARKET_PRODUCT_LIST = [
    {
        "product_id": "p_001",
        "mart_id": "mart_001",
        "product_name": "계란",
        "spec_capacity": "",
        "spec_package": "판",
        "spec_count": "15구",  # [백엔드 수정] 261008 — 프론트 요청(15구/7,250원), DB 상품도 같이 갱신
        "spec_note": "",
        "price_hint": 8500,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "유제품",  # [백엔드 추가] 261027 — 프론트 요청(6분류): 채소·과일·고기·유제품·생선·그 밖에
    },
    {
        "product_id": "p_002",
        "mart_id": "mart_001",
        "product_name": "두부",
        "spec_capacity": "300g",
        "spec_package": "팩",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 2000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_003",
        "mart_id": "mart_001",
        "product_name": "우유",
        "spec_capacity": "1L",
        "spec_package": "팩",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 3000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "유제품",
    },
    {
        "product_id": "p_004",
        "mart_id": "mart_001",
        "product_name": "신라면",  # [백엔드 수정] 260929 — 카탈로그 화면 표시명과 맞춤(기존 "봉지라면")
        "spec_capacity": "",
        "spec_package": "묶음",
        "spec_count": "5개입",
        "spec_note": "",
        "price_hint": 4500,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_005",
        "mart_id": "mart_001",
        "product_name": "돼지고기",
        "spec_capacity": "600g",
        "spec_package": "팩",
        "spec_count": "1팩",
        "spec_note": "",
        "price_hint": 16800,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "고기",
    },
    {
        "product_id": "p_006",
        "mart_id": "mart_001",
        "product_name": "쌀",
        "spec_capacity": "10kg",
        "spec_package": "포대",
        "spec_count": "1포",
        "spec_note": "",
        "price_hint": 33883,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_007",
        "mart_id": "mart_001",
        "product_name": "생고등어",
        "spec_capacity": "",
        "spec_package": "마리",
        "spec_count": "1마리",
        "spec_note": "중품",
        "price_hint": 3403,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "생선",
    },
    {
        "product_id": "p_008",
        "mart_id": "mart_001",
        "product_name": "포장김치",
        "spec_capacity": "2kg",
        "spec_package": "팩",
        "spec_count": "1팩",
        "spec_note": "",
        "price_hint": 15000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_009",
        "mart_id": "mart_001",
        "product_name": "믹스커피",
        "spec_capacity": "",
        "spec_package": "박스",
        "spec_count": "100개입",
        "spec_note": "",
        "price_hint": 16000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_010",
        "mart_id": "mart_001",
        "product_name": "조미김",
        "spec_capacity": "",
        "spec_package": "묶음",
        "spec_count": "16봉",
        "spec_note": "",
        "price_hint": 6000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_011",
        "mart_id": "mart_001",
        "product_name": "양파",
        "spec_capacity": "1kg",
        "spec_package": "봉지",
        "spec_count": "1봉",
        "spec_note": "",
        "price_hint": 1874,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "채소",
    },
    {
        "product_id": "p_012",
        "mart_id": "mart_001",
        "product_name": "감자",
        "spec_capacity": "1kg",
        "spec_package": "봉지",
        "spec_count": "1봉",
        "spec_note": "",
        "price_hint": 2860,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "채소",
    },
    {
        "product_id": "p_013",
        "mart_id": "mart_001",
        "product_name": "식용유",
        "spec_capacity": "1.8L",
        "spec_package": "병",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 8000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_014",
        "mart_id": "mart_001",
        "product_name": "진간장",
        "spec_capacity": "1.7L",
        "spec_package": "병",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 8000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_015",
        "mart_id": "mart_001",
        "product_name": "참치캔",
        "spec_capacity": "150g",
        "spec_package": "묶음",
        "spec_count": "4개",
        "spec_note": "",
        "price_hint": 11000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_016",
        "mart_id": "mart_001",
        "product_name": "두루마리 휴지",
        "spec_capacity": "",
        "spec_package": "팩",
        "spec_count": "30롤",
        "spec_note": "",
        "price_hint": 20000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_017",
        "mart_id": "mart_001",
        "product_name": "액체 세탁세제",
        "spec_capacity": "3L",
        "spec_package": "용기",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 13000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_018",
        "mart_id": "mart_001",
        "product_name": "주방세제",
        "spec_capacity": "1.2L",
        "spec_package": "용기",
        "spec_count": "1개",
        "spec_note": "",
        "price_hint": 5000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_019",
        "mart_id": "mart_001",
        "product_name": "치약",
        "spec_capacity": "120g",
        "spec_package": "묶음",
        "spec_count": "3개",
        "spec_note": "",
        "price_hint": 8000,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
    {
        "product_id": "p_020",
        "mart_id": "mart_001",
        "product_name": "생수",
        "spec_capacity": "2L",
        "spec_package": "묶음",
        "spec_count": "6병",
        "spec_note": "",
        "price_hint": 4500,
        "is_active": True,
        "updated_by_account_id": "admin_001",
        "category": "그 밖에",
    },
]

# 장바구니
MOCK_MARKET_CART = [  # MARKET_REQUEST (임시 DB 장바구니로 활용할 것)
    # {
    #     'market_request_id': '',
    #     'member_id': '',
    #     'visit_id': '',
    #     'memo': '',
    #     'requested_at': ''
    # }
]

# 장바구니 아이템 상세
MOCK_MARKET_CART_ITEM = [  # MARKET_REQUEST_ITEM
    # {
    #     'item_id': '',
    #     'market_request_id': '',
    #     'product_id': '',
    #     'requested_name': '',
    #     'quantity': '',
    #     'package_unit': '',
    #     'capacity_text': '',
    #     'line_key': '',
    #     'line_status': '',
    #     'mart_note': '',
    #     'received_quantity': '',
    #     'receipt_note': '',
    #     'updated_at': '',
    # }
]


# # 품앗이 # #
# 품앗이 모집 목록
MOCK_PUMASI_HELP_REQUEST_LIST = [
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
    {
        "help_request_id": "HR002",
        "request_version": 1,
        "work_date": "2026-09-22",
        "time_slot": {
            "code": "MORNING",
            "label": "오전"
        },
        "place": "마을 동쪽 고추밭",
        "task": "고추밭 고추 따기",
        "task_type": "HARVEST",
        "equipment": "없음",
        "headcount": 4,
        "applied_count": 2,
        "request_status": {
            "code": "RECRUITING",
            "label": "모집 중"
        },
        "apply_deadline_at": "2026-09-21T18:00:00+09:00"
    },
    {
        "help_request_id": "HR003",
        "request_version": 1,
        "work_date": "2026-09-23",
        "time_slot": {
            "code": "AFTERNOON",
            "label": "오후"
        },
        "place": "마을 공동창고",
        "task": "창고에 쌀 포대 옮기기",
        "task_type": "CARRY",
        "equipment": "없음",
        "headcount": 2,
        "applied_count": 2,
        "request_status": {
            "code": "FULL",
            "label": "정원 마감"
        },
        "apply_deadline_at": "2026-09-22T18:00:00+09:00"
    },
    {
        "help_request_id": "HR004",
        "request_version": 1,
        "work_date": "2026-09-25",
        "time_slot": {
            "code": "ALL_DAY",
            "label": "종일"
        },
        "place": "마을회관",
        "task": "마을회관 대청소",
        "task_type": "HOUSEWORK",
        "equipment": "고무장갑",
        "headcount": 5,
        "applied_count": 0,
        "request_status": {
            "code": "RECRUITING",
            "label": "모집 중"
        },
        "apply_deadline_at": "2026-09-24T18:00:00+09:00"
    },
    {
        "help_request_id": "HR005",
        "request_version": 1,
        "work_date": "2026-09-21",
        "time_slot": {
            "code": "MORNING",
            "label": "오전"
        },
        "place": "마을 서쪽 감자밭",
        "task": "감자밭 감자 캐기",
        "task_type": "HARVEST",
        "equipment": "장갑, 바구니",
        "headcount": 4,
        "applied_count": 1,
        "request_status": {
            "code": "RECRUITING",
            "label": "모집 중"
        },
        "apply_deadline_at": "2026-09-20T18:00:00+09:00"
    },
]

MOCK_PUMASI_CONTENT = {
    'task': '',
    'work_date': '',
    'time_slots': '',  # MORNING·AFTERNOON·ALL_DAY
    'place': '',
    'headcount': '',
    'applied_count': '',
    'equipment': '',
    'note': '',
    'apply_deadline_at': '',
    'request_version': ''
}

# 품앗이 신청 목록
MOCK_PUMASI_HELP_APPLICATION = [
    # {
    #     'application_id': '',
    #     'help_request_id': '',
    #     'applicant_member_id': '',
    #     'applied_request_version': '',
    #     'application_status': '',
    #     'note': '',
    #     'replaced_application_id': '',
    #     'cancelled_at': '',
    #     'applied_at': '',
    #     'updated_at': '',
    # },
    # {
    #     "application_id": "HA001",
    #     "help_request_id": "HR002",
    #     "applicant_member_id": "MEM001",
    #     "applied_request_version": 1,
    #     "application_status": "CONFIRMED",
    #     "note": None,
    #     "replaced_application_id": None,
    #     "cancelled_at": None,
    #     "applied_at": "2026-09-20T11:30:00+09:00",
    #     "updated_at": "2026-09-20T11:30:00+09:00"
    # },
    # {
    #     "application_id": "HA002",
    #     "help_request_id": "HR004",
    #     "applicant_member_id": "MEM002",
    #     "applied_request_version": 1,
    #     "application_status": "CONFIRMED",
    #     "note": None,
    #     "replaced_application_id": None,
    #     "cancelled_at": None,
    #     "applied_at": "2026-09-20T12:00:00+09:00",
    #     "updated_at": "2026-09-20T12:00:00+09:00"
    # }
]
