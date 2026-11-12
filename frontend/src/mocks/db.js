// src/mocks/db.js
// ─────────────────────────────────────────────────────────────────────────────
// MVP(10/1) 시연용 더미 데이터 한 벌.  BE API 명세서 v14 필드 이름 그대로 씀.
//
// ★ 규칙 3가지
//   1. 필드 이름은 백엔드 명세 그대로 (snake_case). 줄이거나 고치지 않는다.
//   2. 시연 3흐름(공지 → 품앗이 → 마트)이 끝까지 돌아가는 데이터를 넣는다.
//   3. 예외 케이스도 같이 넣는다 — 정원 참 / 겹침 지원 / 단가 없는 물건 / 빈 목록.
//      시연 때 "실패하는 화면"을 보여줄 수 있어야 한다.
// ─────────────────────────────────────────────────────────────────────────────

/** 오늘 기준 n일 뒤 날짜를 'YYYY-MM-DD'로. UTC 가 아니라 이 기기의 날짜를 쓴다. */
export const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const dayNum = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${dayNum}`;
};

/** 서버 시각 형식 — Asia/Seoul 고정 오프셋. 명세서 예시와 같은 모양. */
export const at = (n, hhmm = '18:00:00') => `${day(n)}T${hhmm}+09:00`;

// ── 마을·단말 ────────────────────────────────────────────────────────────────
export const village = {
  village_id: '00000000-0000-0000-0000-00000000a001',   // 백엔드 개발용 값 (2026-09-21)
  village_name: '영암군 가상마을 A',
};

// ── 회원 (본인 확인용) ───────────────────────────────────────────────────────
// 전화번호 + 4자리 번호로 확인한다. 시연용 계정 2개 + 잠금 시연용 1개.
// ★ 백엔드 테스트 계정과 같게 맞춘다 (2026-09-21). 연속·반복 숫자(1234·1111) PIN은 금지 규칙.
//   잠금 화면은 아무 계정이나 5번 틀리면 볼 수 있다 (handlers.js MVP-01).
//   김영수가 둘인 건 일부러다 — 동명이인이라 전화번호로 구분된다.
export const members = [
  { member_id: 'M-001', birth_date: '1948-03-12', phone: '01022223333', pin: '3947', display_name: '김영수', locked: false },
  { member_id: 'M-002', birth_date: '1951-07-04', phone: '01011112222', pin: '5182', display_name: '박순자', locked: false },
  { member_id: 'M-003', birth_date: '1945-11-28', phone: '01033334444', pin: '6039', display_name: '이만석', locked: false },
  { member_id: 'M-004', birth_date: '1953-02-09', phone: '01044445555', pin: '8261', display_name: '김영수', locked: false },
];

// ── 공지 (MVP-03 · 04 · 06) ──────────────────────────────────────────────────
export const notices = [
  {
    notice_id: 'NTC-101', version_no: 3,
    member_only: true,
    category: { code: 'WELFARE', label: '복지 혜택' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '어르신 독감 예방접종 안내',
    publish_start: at(-2, '09:00:00'),
    event_date: day(5),
    as_of: day(-2),
    original_text: '2026년 어르신 인플루엔자 예방접종을 아래와 같이 실시합니다. 만 65세 이상 주민은 신분증을 지참하시고 보건지소를 방문하시기 바랍니다.',
    easy_description: '독감 주사를 맞을 수 있어요. 예순다섯 살부터예요. 신분증을 가져오세요.',
    provider_org: '영암군 보건소',
    fields: {
      event_date: day(5),
      event_place: '해보면 보건지소',
      target_conditions: '만 65세 이상 주민',
      preparation: '신분증',
      how_to_apply: '방문 접수 (예약 없음)',
      contact: '061-000-0000',
      cost: 'not_stated',            // ★ 없는 항목은 not_stated — 화면에 "안내 없음"
    },
    // 추가 질문(MVP-06)에 답할 수 있는 검토된 Q&A
    qna: [
      { qna_id: 'Q-1', topic: 'preparation', answer: '신분증만 가져오시면 돼요.' },
      { qna_id: 'Q-2', topic: 'when',        answer: `${day(5)}에 해요.` },
    ],
  },
  {
    notice_id: 'NTC-102', version_no: 1,
    category: { code: 'BUS', label: '버스 시간' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '농어촌버스 시간표 변경 안내',
    publish_start: at(-5, '10:00:00'),
    event_date: day(1),
    as_of: day(-5),
    original_text: '해보면 방면 농어촌버스 오전 첫차가 06:40에서 07:00으로 변경됩니다.',
    easy_description: '아침 첫차가 일곱 시로 바뀌어요. 스무 분 늦어져요.',
    provider_org: '영암군 교통과',
    fields: {
      event_date: day(1),
      event_place: '해보면 정류장 전체',
      target_conditions: 'not_stated',
      preparation: 'not_stated',
      how_to_apply: 'not_stated',
      contact: '061-000-1111',
    },
    qna: [],
  },
  {
    notice_id: 'NTC-103', version_no: 1,
    member_only: true,
    category: { code: 'WELFARE', label: '복지 혜택' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '어르신 건강검진 안내',
    publish_start: at(-4, '09:00:00'),
    event_date: day(12),
    as_of: day(-4),
    original_text: '영암군 어르신 건강검진을 보건지소에서 실시합니다. 신분증과 건강보험증을 지참해 주세요.',
    easy_description: '건강검진을 받을 수 있어요. 신분증과 건강보험증을 가져오세요.',
    provider_org: '영암군 보건소',
    fields: {
      event_date: day(12),
      event_place: '해보면 보건지소',
      target_conditions: '만 65세 이상 주민',
      preparation: '신분증, 건강보험증',
      how_to_apply: '방문 접수',
      contact: '061-000-0000',
      cost: 'not_stated',
    },
    qna: [
      { qna_id: 'Q-3', topic: 'preparation', answer: '신분증과 건강보험증을 가져오시면 돼요.' },
      { qna_id: 'Q-4', topic: 'when', answer: `${day(12)}에 해요.` },
    ],
  },
  {
    notice_id: 'NTC-201', version_no: 1,
    category: { code: 'LOCAL', label: '마을 공지' },
    origin: { code: 'VILLAGE_HEAD', label: '이장님' },
    title: '9월 마을회의 안내',
    publish_start: at(-1, '09:00:00'),
    event_date: day(8),
    as_of: day(-1),
    original_text: '9월 마을회의를 마을회관에서 엽니다.',
    easy_description: '이번 달 마을회의를 해요. 마을회관으로 오세요.',
    provider_org: '해보면 이장',
    fields: {
      event_date: day(8),
      event_place: '마을회관',
      target_conditions: '마을 주민',
      preparation: 'not_stated',
      how_to_apply: '이장님께 말씀해주세요',
      contact: '이장님',
      cost: 'not_stated',
    },
    qna: [],
  },
  {
    notice_id: 'NTC-202', version_no: 1,
    category: { code: 'LOCAL', label: '마을 공지' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '경로당 청소 일정',
    publish_start: at(-3, '09:00:00'),
    event_date: day(4),
    as_of: day(-3),
    original_text: '경로당 청소를 아래 일정으로 진행합니다.',
    easy_description: '경로당 청소하는 날이에요.',
    provider_org: '해보면 이장',
    fields: {
      event_date: day(4),
      event_place: '경로당',
      target_conditions: '경로당 이용 어르신',
      preparation: 'not_stated',
      how_to_apply: '이장님께 말씀해주세요',
      contact: '이장님',
      cost: 'not_stated',
    },
    qna: [],
  },
  {
    notice_id: 'NTC-203', version_no: 1,
    category: { code: 'LOCAL', label: '마을 공지' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '폭우 대비 안전 안내',
    publish_start: at(-1, '18:00:00'),
    event_date: day(0),
    as_of: day(-1),
    original_text: '폭우가 예보되어 하천과 비탈길을 피해 주세요.',
    easy_description: '비가 많이 오면 물가와 비탈길을 피하세요.',
    provider_org: '해보면 이장',
    fields: {
      event_date: day(0),
      event_place: '마을 전체',
      target_conditions: '마을 주민',
      preparation: 'not_stated',
      how_to_apply: '이장님께 말씀해주세요',
      contact: '이장님',
      cost: 'not_stated',
    },
    qna: [],
  },
  {
    // 왜(11/11): 준비·신청·문의가 비어 「안내 없음」이 되는 공지 상세를 목 서버에서 보려는 항목
    notice_id: 'NTC-104', version_no: 1,
    category: { code: 'LOCAL', label: '마을 공지' },
    origin: { code: 'LOCAL_GOV', label: '지자체' },
    title: '빈 항목 확인용 공지',
    publish_start: at(-1, '09:00:00'),
    event_date: day(3),
    as_of: day(-1),
    original_text: '빈 항목이 안내 없음으로 보이는지 확인하는 공지입니다.',
    easy_description: '빠진 칸은 안내 없음으로 보여요.',
    provider_org: '영암군',
    fields: {
      event_date: day(3),
      event_place: '면사무소',
      target_conditions: '마을 주민',
      preparation: 'not_stated',
      how_to_apply: 'not_stated',
      contact: 'not_stated',
    },
    qna: [],
  },
];

// ── 품앗이 (MVP-07 ~ MVP-10 · MVP-14 ~ MVP-16) ──────────────────────────────
// time_slot은 서버가 시간으로 계산하는 4종 — MORNING · AFTERNOON · ALL_DAY · EVENING (11/12 BE cd915cc)
export const TIME_SLOT = {
  MORNING:   { code: 'MORNING',   label: '오전' },
  AFTERNOON: { code: 'AFTERNOON', label: '오후' },
  ALL_DAY:   { code: 'ALL_DAY',   label: '종일' },
  EVENING:   { code: 'EVENING',   label: '저녁' },
};

export const helpRequests = [
  {
    help_request_id: 'HR-201', request_version: 2,
    work_date: day(3), time_slot: TIME_SLOT.MORNING, start_time: '09:00', end_time: '11:00',
    place: '마을회관 앞 밭', place_detail: '회관에서 100m 위쪽 비닐하우스', // verified만 노출
    task: '고추 따기', task_type: 'HARVEST',
    equipment: '장갑', other_notes: '새참 드려요',
    headcount: 3, applied_count: 1,
    status: { code: 'RECRUITING', label: '모집 중' },
    apply_deadline_at: at(2, '18:00:00'),
    requester_member_id: 'M-002', requester_display_name: '박순자',
    helped_me: true,                       // ★ 나를 도와준 분의 모집 → 목록 맨 위로
  },
  {
    help_request_id: 'HR-202', request_version: 1,
    work_date: day(3), time_slot: TIME_SLOT.MORNING,   // ★ HR-201과 같은 날·같은 시간대 → 겹침 지원 시연
    place: '느티나무 옆 창고',
    task: '짐 나르기', task_type: 'CARRY',
    equipment: '없음', other_notes: '',
    headcount: 2, applied_count: 0,
    status: { code: 'RECRUITING', label: '모집 중' },
    apply_deadline_at: at(2, '18:00:00'),
    requester_member_id: 'M-002', requester_display_name: '박순자',
    helped_me: false,
  },
  {
    help_request_id: 'HR-203', request_version: 1,
    work_date: day(4), time_slot: TIME_SLOT.AFTERNOON, start_time: '14:00', end_time: '17:00',
    place: '마을 창고',
    task: '벼 말리기', task_type: 'FARM_WORK',
    equipment: '없음', other_notes: '',
    headcount: 2, applied_count: 2,                    // ★ 정원 참 → HELP_FULL 시연
    status: { code: 'FULL', label: '모집 완료' },
    apply_deadline_at: at(3, '18:00:00'),
    requester_member_id: 'M-002', requester_display_name: '박순자',
    helped_me: false,
  },
  {
    // 김영수(M-001)가 어제 모집한 일. 결과 보고 음성 시연에서 이 글을 연다.
    help_request_id: 'HR-204', request_version: 1,
    work_date: day(-1), time_slot: TIME_SLOT.MORNING,
    place: '마을회관 앞',
    task: '고추 따기', task_type: 'HARVEST',
    equipment: '장갑', other_notes: '',
    headcount: 5, applied_count: 1,
    status: { code: 'RECRUITING', label: '모집 중' },
    apply_deadline_at: at(-2, '18:00:00'),
    requester_member_id: 'M-001', requester_display_name: '김영수',
    helped_me: false,
    applicants: [{ application_id: 'AP-904', display_name: '박순자' }],
  },
  {
    // 밤 일. 달력에는 오후 점으로 보인다 (11/12 EVENING)
    help_request_id: 'HR-205', request_version: 1,
    work_date: day(5), time_slot: TIME_SLOT.EVENING, start_time: '23:00', end_time: '04:00',
    place: '양계장',
    task: '양계장 돌보기', task_type: 'FARM_WORK',
    equipment: '없음', other_notes: '',
    headcount: 2, applied_count: 0,
    status: { code: 'RECRUITING', label: '모집 중' },
    apply_deadline_at: at(4, '18:00:00'),
    requester_member_id: 'M-002', requester_display_name: '박순자',
    helped_me: false,
  },
];

// 내 지원 내역 (MVP-10). M-001이 HR-201에 이미 지원해 둔 상태로 시작한다.
// → HR-202에 지원하면 같은 날·같은 시간대라 SLOT_DUPLICATE_APPLICATION이 뜬다.
export const applications = [
  {
    application_id: 'AP-301', help_request_id: 'HR-201', member_id: 'M-001',
    task: '고추 따기', work_date: day(3), time_slot: TIME_SLOT.MORNING,
    start_time: '09:00', end_time: '11:00', place: '마을회관 앞 밭',
    status: { code: 'APPLIED', label: '지원 완료' }, applied_at: at(-1, '14:00:00'),
  },
  {
    application_id: 'AP-904', help_request_id: 'HR-204', member_id: 'M-002',
    task: '고추 따기', work_date: day(-1), time_slot: TIME_SLOT.MORNING, place: '마을회관 앞',
    status: { code: 'APPLIED', label: '지원 완료' }, applied_at: at(-1, '09:00:00'),
  },
];

// ── 마트 (MVP-11 ~ MVP-13) ──────────────────────────────────────────────────
export const visits = [
  {
    visit_id: 'VS-401', mart_name: '해보 하나로마트',
    // 왜(11/06): 받는 곳 칸은 BE 요청 중(pickup_place) — 목 서버에서 신청내역 맨 위 줄을 미리 본다
    visit_date: day(3), arrival_time_text: '금요일 오전 10시쯤', pickup_place: '마을회관 앞',
    order_deadline_at: at(1, '18:00:00'),
    status: { code: 'OPEN', label: '주문 받는 중' },
  },
  {
    visit_id: 'VS-402', mart_name: '해보 하나로마트',
    visit_date: day(10), arrival_time_text: '다음 주 금요일 오전', pickup_place: '마을회관 앞',
    order_deadline_at: at(8, '18:00:00'),
    status: { code: 'SCHEDULED', label: '예정' },
  },
];

// ★ 카탈로그는 단가가 있는 상품만 그린다.
//   단가가 없는 물건(is_virtual)은 카탈로그 카드가 아니라 별도 물품 메모로 간다.
export const products = [
  { product_id: 'PD-501', product_name: '쌀', spec_capacity: '10', spec_package: 'kg', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'rice', expected_unit_price: 32000, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-502', product_name: '라면', spec_capacity: '', spec_package: '개입', spec_count: 5, spec_note: '',
    category: '식품', image_key: 'ramen', expected_unit_price: 4500, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-503', product_name: '식용유', spec_capacity: '1.8', spec_package: 'L', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'oil', expected_unit_price: 8900, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-504', product_name: '세탁세제', spec_capacity: '', spec_package: '', spec_count: 1, spec_note: '',
    category: '생활', image_key: 'detergent', expected_unit_price: 12000, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-506', product_name: '달걀', spec_capacity: '', spec_package: '구', spec_count: 30, spec_note: '',
    category: '식품', image_key: 'egg', expected_unit_price: 7500, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-507', product_name: '화장지', spec_capacity: '24', spec_package: '롤', spec_count: 1, spec_note: '',
    category: '생활', image_key: 'tissue', expected_unit_price: 18900, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-505', product_name: '무릎 파스', spec_capacity: '', spec_package: '통', spec_count: 1, spec_note: '주민 요청 품목',
    category: '기타', image_key: null, expected_unit_price: null, expected_price_as_of: null, is_virtual: true },
  // 조종 창 목 문장「계란·물·우유」가 장바구니에 보이게 하는 상품. MSW 가 꺼지면 쓰이지 않는다.
  { product_id: 'PD-EGG', product_name: '계란', spec_capacity: '15', spec_package: '구', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'egg', expected_unit_price: 7250, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-WATER', product_name: '물', spec_capacity: '2', spec_package: 'L', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'water', expected_unit_price: 4500, expected_price_as_of: day(-1), is_virtual: false },
  { product_id: 'PD-MILK', product_name: '우유', spec_capacity: '1', spec_package: 'L', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'milk', expected_unit_price: 3000, expected_price_as_of: day(-1), is_virtual: false },
  // 왜: 지난번 노란 칸에 「대파 1단」이 목록 물건으로 보이게 한다. 두부는 일부러 목록에 없다
  { product_id: 'PD-SCALLION', product_name: '대파', spec_capacity: '', spec_package: '1단', spec_count: 1, spec_note: '',
    category: '식품', image_key: 'scallion', expected_unit_price: 2000, expected_price_as_of: day(-1), is_virtual: false },
];

// 내 주문 내역 (MVP-13). 쌀 한 줄은 조종 창「쌀 취소」목이 상태를 바꾸려고 넣어 둔다.
export const marketRequests = [
  {
    market_request_id: 'MR-RICE',
    member_id: 'M-001',
    visit_id: 'VS-401',
    visit_date: day(2),
    items: [
      {
        item_id: 'RI-1',
        product_id: 'PD-501',
        product_name: '쌀',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 32000,
        status: { code: 'REQUESTED', label: '요청 접수' },
      },
      {
        item_id: 'RI-2',
        product_id: 'PD-502',
        product_name: '봉지라면',
        quantity: 2,
        item_version: 1,
        expected_unit_price: 4500,
        status: { code: 'REQUESTED', label: '요청 접수' },
      },
      {
        item_id: 'RI-3',
        product_name: '두부',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 2000,
        status: { code: 'OUT_OF_STOCK', label: '품절' },
      },
      // 왜(ISSUE-015): 같은 물건(봉지라면) 요청 접수 2 + 준비 완료 1 이 실서버처럼 따로 오는 경우를 목 서버에서도 보려고
      {
        item_id: 'RI-4',
        product_id: 'PD-502',
        product_name: '봉지라면',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 4500,
        status: { code: 'READY', label: '준비 완료' },
      },
    ],
    expected_total: { amount: 45500 },
  },
  // 왜(11/06): 신청내역 [다음 방문] 탭 — 이번 방문 마감 뒤에 담은 물건이 다음 방문으로 들어간 경우
  {
    market_request_id: 'MR-NEXT',
    member_id: 'M-001',
    visit_id: 'VS-402',
    visit_date: day(9),
    items: [
      { item_id: 'NX-1', product_id: 'PD-EGG', product_name: '계란', quantity: 1, item_version: 1, expected_unit_price: 7250, status: { code: 'REQUESTED', label: '요청 접수' } },
      { item_id: 'NX-2', product_id: 'PD-MILK', product_name: '우유', quantity: 2, item_version: 1, expected_unit_price: 3000, status: { code: 'REQUESTED', label: '요청 접수' } },
    ],
    expected_total: { amount: 13250 },
  },
  // 왜: 실서버 시험 계정에 지난 방문 주문이 없으면 노란 칸이 안 보여 흐름을 못 본다
  {
    market_request_id: 'MR-PAST',
    member_id: 'M-001',
    visit_id: 'VS-PAST',
    visit_date: day(-7),
    // 왜: 실서버 내 주문 품목(RequestItemOut)에는 product_id 가 없다. 화면은 상품 이름으로 찾는지 시험한다(11/04)
    items: [
      {
        item_id: 'PA-1',
        product_name: '계란',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 7250,
        status: { code: 'REQUESTED', label: '요청 접수' },
      },
      {
        item_id: 'PA-2',
        product_name: '대파',
        quantity: 2,
        item_version: 1,
        expected_unit_price: 2000,
        status: { code: 'REQUESTED', label: '요청 접수' },
      },
      {
        item_id: 'PA-3',
        product_name: '두부',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 1500,
        status: { code: 'REQUESTED', label: '요청 접수' },
      },
      {
        item_id: 'PA-4',
        product_name: '우유',
        quantity: 1,
        item_version: 1,
        expected_unit_price: 3000,
        status: { code: 'CANCELLED', label: '취소' },
      },
    ],
    expected_total: { amount: 11250 },
  },
];

// ── 복지 정보 (MVP-17) ───────────────────────────────────────────────────────
export const welfarePrograms = [
  {
    program_id: 'PG-601', title: '노인 맞춤 돌봄 서비스',
    target_summary: '만 65세 이상 독거·조손 가구',
    application_start: day(-30), application_end: day(30),
    how_to_apply: '면사무소 복지팀 방문 신청',
    required_documents: '신분증, 건강보험증', // 왜(11/11): 준비 줄 확인용. 기존 항목은 그대로 두고 칸만 더한다
    contact_org: '해보면사무소 복지팀', contact_phone: '061-000-2222', contact_place: '해보면사무소 2층',
    as_of: day(-7),
  },
  {
    program_id: 'PG-602', title: '농업인 건강검진 지원',
    target_summary: '농업경영체 등록 농업인',
    application_start: day(-10), application_end: day(60),
    application_period_text: '접수기관 별 상이', // 왜(11/11): 날짜가 있으면 원문보다 날짜가 먼저 보이는지 확인
    how_to_apply: '농협 또는 면사무소 신청',
    contact_org: '영암군 농정과', contact_phone: '061-000-3333', contact_place: '영암군청 3층',
    as_of: day(-7),
  },
  {
    // 왜(11/11): 기간 원문·전화만 있고 장소·준비·기관이 빈 복지 상세 확인용
    program_id: 'PG-603', title: '농가 도우미 지원',
    target_summary: '농업경영체 등록 농가',
    application_period_text: '상시 신청',
    contact_place: null,
    required_documents: null,
    how_to_apply: '면사무소 방문 신청',
    contact_org: null,
    contact_phone: '061-470-2142',
    as_of: day(-7),
  },
  {
    // 왜(11/11): 문의 기관·전화가 모두 없을 때 「안내 없음」 확인용
    program_id: 'PG-604', title: '농가 도우미 지원',
    target_summary: '농업경영체 등록 농가',
    application_period_text: null,
    contact_place: null,
    required_documents: null,
    how_to_apply: '면사무소 방문 신청',
    contact_org: null,
    contact_phone: null,
    as_of: day(-7),
  },
  // 왜(11/12 PM 확정 「W-02 온라인 신청 표기」): 실제 원문(영암 복지 API) 그대로 — 긴 링크·○ 머리표·빈 줄.
  //   화면에서 「온라인 신청 - 정부24 (www.gov.kr)」·「방문 신청 - …」 두 항목으로 보이는지 확인용.
  {
    program_id: 'PG-605', title: '출산장려금 지원',
    application_start: null,
    application_end: null,
    application_period_text: '상시신청',
    contact_place: null,
    required_documents: '출산서비스 통합처리 신청서',
    target_summary: '○ 지원대상 : 신생아의 출생일 또는 입양일을 기준으로 부 또는 모의 주민등록이 영암군에 등록되어 있는 가구',
    how_to_apply: '○ 온라인 신청 \r\n - https://www.gov.kr/portal/onestopSvc/happyBirth\r\n\r\n○ 방문 신청\r\n - 주민센터 : 거주지 관할 읍면동 주민센터에 방문 신청',
    contact_org: '전남광주통합특별시 영암군 보건소 보건소',
    contact_phone: '061-470-6540',
    as_of: day(-3),
  },
  // 왜(11/12): 「방문 신청 - 주민센터 : …」처럼 쌍점이 남던 실제 원문 확인용 → 「방문 신청 - 해당 과 및 …」
  {
    program_id: 'PG-606', title: '농번기 마을공동급식 지원',
    application_start: null,
    application_end: null,
    application_period_text: '사업신청 안내 시( 2~3월)',
    contact_place: null,
    required_documents: '사업신청서, 조리원보건증',
    target_summary: '○ 영암군 관내 마을',
    how_to_apply: '○ 방문 신청\r\n - 주민센터 : 해당 과 및 읍면 문의 및 해당 읍면 방문하여 신청접수',
    contact_org: '전남광주통합특별시 영암군 농업정책과',
    contact_phone: '061-470-2813',
    as_of: day(-3),
  },
];

// ── 세션 저장소 (메모리) ─────────────────────────────────────────────────────
// 핸들러가 세션 토큰 ↔ 상태를 여기에 두고 주고받는다. 새로고침하면 초기화된다.
export const sessions = new Map();   // session_token -> { session_id, identity_status, member_id }

/** 같은 request_key로 다시 오면 처음 결과를 그대로 돌려주기 위한 저장소 (MVP-12) */
export const requestKeyCache = new Map();  // request_key -> 응답 본문
