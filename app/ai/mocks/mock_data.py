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
# 공지사항 목록
MOCK_NOTICE_LIST = [
    {
        "notice_id": "n_001",
        "category": "WELFARE",
        "provider_org": "영암군청(가상)",
        "publish_status": "PUBLISHED",
        "current_version_no": 3,
        "published_version_no": 3,
        "publish_start": "2026-09-15T09:00:00",
        "publish_end": "2026-11-30T23:59:59",
        "entry_mode": "DIRECT",
        "created_by_account_id": "acct_mock_001",
        "updated_at": "2026-09-15T09:00:00",
    },
    {
        "notice_id": "n_002",
        "category": "NOTICE",
        "provider_org": "테스트용 보건소",
        "publish_status": "PUBLISHED",
        "current_version_no": 1,
        "published_version_no": 1,
        "publish_start": "2026-09-16T09:00:00",
        "publish_end": "2026-09-25T23:59:59",
        "entry_mode": "DIRECT",
        "created_by_account_id": "acct_mock_001",
        "updated_at": "2026-09-16T09:00:00",
    },
    {
        "notice_id": "n_003",
        "category": "LOCAL",
        "provider_org": "테스트용 마을",
        "publish_status": "PUBLISHED",
        "current_version_no": 1,
        "published_version_no": 1,
        "publish_start": "2026-09-16T09:00:00",
        "publish_end": "2026-09-28T23:59:59",
        "entry_mode": "DIRECT",
        "created_by_account_id": "acct_mock_001",
        "updated_at": "2026-09-16T09:00:00",
    },
    {
        "notice_id": "n_004",
        "category": "LOCAL",
        "provider_org": "테스트용 마을",
        "publish_status": "PUBLISHED",
        "current_version_no": 1,
        "published_version_no": 1,
        "publish_start": "2026-09-16T09:00:00",
        "publish_end": "2026-10-05T23:59:59",
        "entry_mode": "DIRECT",
        "created_by_account_id": "acct_mock_001",
        "updated_at": "2026-09-16T09:00:00",
    },
]

# 공지사항별 상세정보
MOCK_NOTICE_VERSIONS = {
    "n_001": {
        "notice_id": "n_001",
        "version_no": 3,
        "title": "어르신 난방비 지원",
        "original_text": (
            "만 65세 이상 단독 가구를 대상으로 난방비 10만 원을 지원합니다. "
            "신분증을 지참하여 ○○면사무소 민원실에 방문해 신청할 수 있으며, "
            "신청 기한은 2026년 11월 30일까지입니다."
        ),
        "easy_description": (
            "만 65세 이상 혼자 사시는 어르신께 난방비 10만 원을 지원해요. "
            "신분증을 가지고 ○○면사무소에 가서 신청하시면 돼요."
        ),
        "info_type": "복지 지원",
        "source": "영암군청(가상)",
        "as_of": "2026-09-15",
        "event_date": None,
        "event_place": "○○면사무소 민원실",
        "application_deadline": "2026-11-30T23:59:59",
        "preparation": "신분증",
        "cost": None,
        "contact": "○○면사무소 민원실",
        "operating_hours": None,
        "target_conditions": "만 65세 이상 단독 가구",

        # 추가
        "how_to_apply": "신분증을 지참하여 ○○면사무소 민원실에 방문 신청",

        "review_status": "REVIEWED",
        "reviewed_by_account_id": "acct_mock_001",
        "reviewed_at": "2026-09-15T09:00:00",
        "created_at": "2026-09-15T09:00:00",
    },

    "n_002": {
        "notice_id": "n_002",
        "version_no": 1,
        "title": "마을회관 무료 건강검진 안내",
        "original_text": (
            "2026년 9월 25일 오전 9시부터 12시까지 마을회관에서 "
            "마을 주민을 대상으로 무료 건강검진을 실시합니다. "
            "혈압·혈당 측정과 건강상담을 받을 수 있습니다."
        ),
        "easy_description": (
            "9월 25일 오전 9시부터 낮 12시까지 마을회관에서 "
            "무료로 혈압과 혈당을 검사하고 건강상담도 해드려요."
        ),
        "info_type": "건강검진",
        "source": "테스트용 보건소 공지",
        "as_of": "2026-09-16",
        "event_date": "2026-09-25",
        "event_place": "마을회관",
        "application_deadline": None,
        "preparation": None,
        "cost": "무료",
        "contact": None,
        "operating_hours": "09:00~12:00",
        "target_conditions": "마을 주민",

        # 별도 신청 절차가 없는 경우
        "how_to_apply": None,

        "review_status": "REVIEWED",
        "reviewed_by_account_id": "acct_mock_001",
        "reviewed_at": "2026-09-16T09:00:00",
        "created_at": "2026-09-16T09:00:00",
    },

    "n_003": {
        "notice_id": "n_003",
        "version_no": 1,
        "title": "추석맞이 마을 한마당 안내",
        "original_text": (
            "2026년 9월 28일 오전 10시 마을회관 앞마당에서 "
            "추석맞이 마을 한마당 행사를 개최합니다. "
            "점심식사, 윷놀이, 주민 장기자랑이 진행되며 "
            "마을 주민 누구나 참여할 수 있습니다."
        ),
        "easy_description": (
            "9월 28일 오전 10시에 마을회관 앞에서 추석 행사를 열어요. "
            "점심도 먹고 윷놀이와 장기자랑도 합니다."
        ),
        "info_type": "마을 행사",
        "source": "테스트용 마을 공지",
        "as_of": "2026-09-16",
        "event_date": "2026-09-28",
        "event_place": "마을회관 앞마당",
        "application_deadline": None,
        "preparation": None,
        "cost": None,
        "contact": None,
        "operating_hours": "10:00~",
        "target_conditions": "마을 주민 누구나",

        "how_to_apply": None,

        "review_status": "REVIEWED",
        "reviewed_by_account_id": "acct_mock_001",
        "reviewed_at": "2026-09-16T09:00:00",
        "created_at": "2026-09-16T09:00:00",
    },

    "n_004": {
        "notice_id": "n_004",
        "version_no": 1,
        "title": "농업 폐기물 공동수거 안내",
        "original_text": (
            "2026년 10월 5일 마을 공동집하장에서 "
            "폐비닐과 빈 농약병 등 농업 폐기물을 공동 수거합니다. "
            "품목별로 구분하여 오전 9시까지 배출해 주세요."
        ),
        "easy_description": (
            "10월 5일에 폐비닐과 빈 농약병을 함께 수거해요. "
            "종류별로 나눠서 오전 9시까지 마을 공동집하장에 가져다 놓으시면 됩니다."
        ),
        "info_type": "생활·환경",
        "source": "테스트용 마을 공지",
        "as_of": "2026-09-16",
        "event_date": "2026-10-05",
        "event_place": "마을 공동집하장",
        "application_deadline": None,
        "preparation": "폐비닐과 빈 농약병을 품목별로 구분",
        "cost": None,
        "contact": None,
        "operating_hours": "09:00까지 배출",
        "target_conditions": "마을 주민",

        "how_to_apply": None,

        "review_status": "REVIEWED",
        "reviewed_by_account_id": "acct_mock_001",
        "reviewed_at": "2026-09-16T09:00:00",
        "created_at": "2026-09-16T09:00:00",
    },
}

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
#     "arrival_time_text": "",  # 도착 시간 안내(문구)
#     "order_deadline_at": "",  # 요청 마감(기본 방문일 ~3일)
#     "visit_status": "",  # OPEN, CLOSE, DONE, CANCELLED
#     "cancel_reason": "",  # 취소 사유
#     "created_by_account_id": "",  # 등록 계정
#     "created_at": "",  # 등록 시각
# },
MOCK_MARKET_VISIT_LIST = [
    {
        "visit_id": "VISIT-001",
        "mart_id": "MART-001",
        "village_id": "VILLAGE-001",
        "visit_date": "2026-09-22",
        "arrival_time_text": "오전 10시경 마을회관 앞 도착 예정",
        "order_deadline_at": "2026-09-19T18:00:00+09:00",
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
        "arrival_time_text": "오후 2시부터 경로당 앞에서 상품 수령 가능",
        "order_deadline_at": "2026-09-22T18:00:00+09:00",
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
        "arrival_time_text": "오전 11시경 마을 입구 도착 예정",
        "order_deadline_at": "2026-09-14T18:00:00+09:00",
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
        "spec_count": "30구",
        "spec_note": "",
        "price_hint": 8500,
        "is_active": True,
        "updated_by_account_id": "admin_001",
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
    },
    {
        "product_id": "p_004",
        "mart_id": "mart_001",
        "product_name": "봉지라면",
        "spec_capacity": "",
        "spec_package": "묶음",
        "spec_count": "5개입",
        "spec_note": "",
        "price_hint": 4500,
        "is_active": True,
        "updated_by_account_id": "admin_001",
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
