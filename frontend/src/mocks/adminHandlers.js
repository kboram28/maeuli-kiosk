// src/mocks/adminHandlers.js
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면(/admin)용 가짜 서버. VITE_USE_MOCK=true 인 개발 모드에서만 켜진다(browser.js).
//
// ★ 이미 서버에 있는 API 는 실제 응답 모양 그대로,
//   🆕 백엔드에 요청한 API·필드(제작자 역할, 잠금 해제 요청 목록, 계정·권한, 주문 시각)는
//   요청서(MVP이후_2610/261023_FE→BE_관리자대시보드_API요청_...md)의 계약대로 만든다.
//
// 시험용 계정 (아이디 / 비밀번호)
//   dev  / dev1234   제작자         — 모든 메뉴 + 계정·권한
//   gov  / gov1234   지자체 담당자   — 회원·잠금 해제
//   head / head1234  이장님         — 담당 마을 보기 · 마트 주문 보기만
//   mart / mart1234  마트 담당자     — 마트 관리만
// ─────────────────────────────────────────────────────────────────────────────
import { http, HttpResponse } from 'msw';
import { day, at } from './db';

const A = '/api/admin';

// ── 오류 응답 (서버 app/core/errors.py 모양) ────────────────────────────────
const fail = (status, error_code, user_sentences, details) =>
  HttpResponse.json({ error_code, message: error_code, next_action: 'none',
    ...(user_sentences ? { user_sentences } : {}), ...(details ? { details } : {}) }, { status });

// ── 역할 (서버 core/admin_auth.py + 🆕 DEVELOPER) ────────────────────────────
const ROLE_LABELS = { DEVELOPER: '제작자', LOCAL_GOV: '지자체 담당자', VILLAGE_HEAD: '이장님',
  MART_STAFF: '마트 담당자', EQUIPMENT_STAFF: '농기계 담당자' };
const ROLE_MENUS = {
  LOCAL_GOV: ['members', 'info_change_requests', 'notices', 'programs', 'member_feedbacks', 'notifications', 'audit_logs'],
  VILLAGE_HEAD: ['notices', 'help_schedule', 'member_feedbacks', 'market_dashboard', 'notifications'],
  MART_STAFF: ['market_dashboard', 'notifications'],
  EQUIPMENT_STAFF: ['equipment_dashboard', 'notifications'],
};
const ROLE_ACTIONS = {
  LOCAL_GOV: ['member_register', 'member_read', 'member_update', 'info_change_process', 'consent_withdraw_process',
    'program_manage', 'notice_write', 'notice_review', 'notice_publish', 'notice_stop', 'feedback_handle_forwarded',
    'notification_read_region', 'audit_log_read'],
  VILLAGE_HEAD: ['notice_review', 'help_read', 'feedback_read', 'feedback_handle', 'market_read', 'notification_read_village'],
  MART_STAFF: ['market_visit_manage', 'market_reply', 'market_receipt', 'notification_read_market'],
  EQUIPMENT_STAFF: ['equipment_request_read', 'equipment_reply'],
};
// 🆕 제작자 = 모든 메뉴 + accounts, 모든 동작 + 계정 관리
ROLE_MENUS.DEVELOPER = [...new Set([...Object.values(ROLE_MENUS).flat(), 'accounts'])];
ROLE_ACTIONS.DEVELOPER = [...new Set([...Object.values(ROLE_ACTIONS).flat(), 'account_manage', 'role_grant'])];

// ── 마을 ─────────────────────────────────────────────────────────────────────
const V1 = '00000000-0000-0000-0000-00000000a001';   // 키오스크 목(db.js)과 같은 마을
const V2 = '00000000-0000-0000-0000-00000000a002';
const villages = [
  { village_id: V1, village_name: '가상마을', sigungu_code: '46830', eupmyeon_code: '46830330', is_virtual: true },
  { village_id: V2, village_name: '용산마을', sigungu_code: '46830', eupmyeon_code: '46830330', is_virtual: false },
];

// ── 관리자 계정 ──────────────────────────────────────────────────────────────
const accounts = [
  { account_id: 'acc-dev', login_id: 'dev', password: 'dev1234', display_name: '마을이 제작팀', role: 'DEVELOPER',
    region_code: null, village_ids: [], mart_id: null, equipment_site_id: null, is_active: true, created_at: at(-30, '10:00:00') },
  { account_id: 'acc-gov', login_id: 'gov', password: 'gov1234', display_name: '영암군청 담당자', role: 'LOCAL_GOV',
    region_code: '46830', village_ids: [], mart_id: null, equipment_site_id: null, is_active: true, created_at: at(-28, '09:30:00') },
  { account_id: 'acc-head', login_id: 'head', password: 'head1234', display_name: '가상마을 이장님', role: 'VILLAGE_HEAD',
    region_code: null, village_ids: [V1], mart_id: null, equipment_site_id: null, is_active: true, created_at: at(-20, '14:00:00') },
  // 11/10: 마트 담당자 마을 2곳 — 여러 마을 방문 만들기를 목 서버에서 시험
  { account_id: 'acc-mart', login_id: 'mart', password: 'mart1234', display_name: '가상마트 사장님', role: 'MART_STAFF',
    region_code: null, village_ids: [V1, V2], mart_id: 'MART-001', equipment_site_id: null, is_active: true, created_at: at(-20, '15:00:00') },
];
const tokens = new Map();   // admin_token -> account_id

/** 이 계정이 볼 수 있는 마을 (서버 accessible_villages 와 같은 규칙 + 제작자 전체) */
const villagesOf = (acc) => {
  if (acc.role === 'DEVELOPER') return villages;
  if (acc.role === 'LOCAL_GOV') return villages.filter((v) => v.sigungu_code === acc.region_code || v.eupmyeon_code === acc.region_code);
  return villages.filter((v) => acc.village_ids.includes(v.village_id));
};
const scopeOf = (acc) => ({ region_codes: acc.region_code ? [acc.region_code] : [],
  village_ids: villagesOf(acc).map((v) => v.village_id), mart_id: acc.mart_id, equipment_site_id: acc.equipment_site_id });

/** Authorization 로 계정 찾기. roles 를 주면 그 역할만 통과 */
function auth(request, roles) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const acc = accounts.find((a) => a.account_id === tokens.get(token));
  if (!acc) return { err: fail(401, 'ADMIN_TOKEN_EXPIRED') };
  if (!acc.is_active) return { err: fail(403, 'ACCOUNT_DISABLED') };
  if (roles && !roles.includes(acc.role)) return { err: fail(403, 'PERMISSION_DENIED') };
  return { acc };
}

// ── 11/25 마트 상품 (관리자 상품 관리 MP-01~03) — 서버 응답 모양(규격 3칸은 글자) ─────────
//   키오스크 목 상품(db.js products)과는 따로 둔다 — 키오스크 시험이 그쪽 숫자 규격에 기대고 있어서
const martProducts = [
  { product_id: 'mkp_veg01', mart_id: 'MART-001', product_name: '대파', category: '채소', spec_capacity: null, spec_package: null, spec_count: '1단', spec_note: null, price_hint: 2000, is_active: true, expected_price_as_of: at(0, '09:00:00') },
  { product_id: 'mkp_fru01', mart_id: 'MART-001', product_name: '사과', category: '과일', spec_capacity: '1.5kg', spec_package: '봉지', spec_count: null, spec_note: '부사 5~6개', price_hint: 12000, is_active: true, expected_price_as_of: at(0, '09:00:00') },
  { product_id: 'mkp_mea01', mart_id: 'MART-001', product_name: '돼지고기 앞다리', category: '고기', spec_capacity: '600g', spec_package: '팩', spec_count: null, spec_note: '찌개용', price_hint: 9800, is_active: true, expected_price_as_of: at(-5, '09:00:00') },
  { product_id: 'mkp_dai01', mart_id: 'MART-001', product_name: '우유', category: '유제품', spec_capacity: '1000mL', spec_package: '팩', spec_count: null, spec_note: null, price_hint: 3000, is_active: true, expected_price_as_of: at(-5, '09:00:00') },
  { product_id: 'mkp_dai02', mart_id: 'MART-001', product_name: '계란', category: '유제품', spec_capacity: '15구', spec_package: '판', spec_count: null, spec_note: null, price_hint: 7250, is_active: true, expected_price_as_of: at(-1, '09:00:00') },
  { product_id: 'mkp_fis01', mart_id: 'MART-001', product_name: '고등어', category: '생선', spec_capacity: null, spec_package: '손', spec_count: '2마리', spec_note: '손질함', price_hint: 6000, is_active: true, expected_price_as_of: at(-7, '09:00:00') },
  { product_id: 'mkp_etc01', mart_id: 'MART-001', product_name: '두부', category: '그 밖에', spec_capacity: '300g', spec_package: '모', spec_count: '1모', spec_note: '국산콩', price_hint: 2500, is_active: true, expected_price_as_of: at(0, '19:00:00') },
  // 가격 없음 — 키오스크가 안 보여 주는 상품(목록 상태 「가격 없음」 확인용)
  { product_id: 'mkp_etc02', mart_id: 'MART-001', product_name: '무릎 파스', category: '그 밖에', spec_capacity: null, spec_package: '통', spec_count: '1통', spec_note: null, price_hint: null, is_active: true, expected_price_as_of: null },
  // 숨긴 상품 — [되살리기] 확인용
  { product_id: 'mkp_etc03', mart_id: 'MART-001', product_name: '화장지', category: '그 밖에', spec_capacity: '30m', spec_package: '롤', spec_count: '24롤', spec_note: null, price_hint: 18900, is_active: false, expected_price_as_of: at(-10, '09:00:00') },
  // 다른 마트 — 마트 담당자(mart)에게는 안 보이고 제작자(dev)에게만 보임
  { product_id: 'mkp_m2_01', mart_id: 'MART-002', product_name: '생수', category: '그 밖에', spec_capacity: '2L', spec_package: '병', spec_count: '6병', spec_note: null, price_hint: 4500, is_active: true, expected_price_as_of: at(-2, '09:00:00') },
];
/** 서버 ProductAdminOut 모양 그대로 */
const productOut = (p) => ({ product_id: p.product_id, mart_id: p.mart_id, product_name: p.product_name, category: p.category,
  spec_capacity: p.spec_capacity, spec_package: p.spec_package, spec_count: p.spec_count, spec_note: p.spec_note,
  price_hint: p.price_hint, is_active: p.is_active, expected_price_as_of: p.expected_price_as_of });
/** 서버 Field 제한과 같은 검사 — 어기면 422 (등록은 상품명 필수) */
function productBodyError(b, isCreate) {
  const len = (v) => [...String(v ?? '')].length;
  const errs = [];
  if (isCreate && !String(b.product_name ?? '').length) errs.push({ field: 'product_name', reason: 'min_length' });
  if (b.product_name != null && (len(b.product_name) < 1 || len(b.product_name) > 200)) errs.push({ field: 'product_name', reason: 'length' });
  for (const k of ['spec_capacity', 'spec_package', 'spec_count']) if (len(b[k]) > 60) errs.push({ field: k, reason: 'max_length' });
  if (len(b.spec_note) > 200) errs.push({ field: 'spec_note', reason: 'max_length' });
  if (b.price_hint != null && !(Number.isInteger(b.price_hint) && b.price_hint >= 0)) errs.push({ field: 'price_hint', reason: 'ge_0' });
  return errs.length ? fail(422, 'VALIDATION_FAILED', null, errs) : null;
}

// ── 회원 ─────────────────────────────────────────────────────────────────────
let seq = 0;
const mk = (name, vid, birth, gender, extra = {}) => {
  seq += 1;
  return { member_id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`, name, village_id: vid, birth_date: birth,
    gender, registration_status: 'REGISTERED', profile_version: 1, pin: '3947', pin_failed_total: 0, account_locked_at: null,
    phone: `010${String(20000000 + seq * 1234567).slice(-8)}`, face_registered: seq % 3 === 0, ...extra };   // 서버처럼 전체 번호(BE 261030)
};
const members = [
  mk('김영수', V1, '1952-05-08', 'M'), mk('박순자', V1, '1946-03-12', 'F', { pin_failed_total: 15, account_locked_at: at(-4, '14:12:00') }),
  mk('이말순', V1, '1944-09-21', 'F'), mk('최복례', V1, '1947-01-30', 'F'), mk('정판석', V1, '1949-11-02', 'M'),
  mk('윤금례', V1, '1950-06-17', 'F'), mk('강덕수', V1, '1945-02-25', 'M', { pin_failed_total: 3 }),
  mk('김옥자', V2, '1949-04-04', 'F'), mk('정갑수', V2, '1951-08-15', 'M', { pin_failed_total: 15, account_locked_at: at(-5, '09:40:00') }),
  mk('한옥분', V2, '1950-12-01', 'F'), mk('오만복', V2, '1948-07-07', 'M'),
];
const vname = (id) => villages.find((v) => v.village_id === id)?.village_name ?? '';
const BLOCKED = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '1212', '0123']);

// ── 잠금 해제 요청 (🆕) — 잠긴 회원마다 SYSTEM 이 자동 접수한 것처럼 + 처리 완료 1건 ─────────────
// 키오스크 단말 (BE 261030 kiosk-devices) — 첫 단말은 얼굴 인식 잠금 7분 남음
const kioskDevices = [
  // install_location: BE 11/02 추가 — 운영 단말은 '가상마을 경로당'. 둘째는 빈값(null) 시험용 → 마을 이름으로 보임
  { device_id: '10000000-0000-4000-8000-000000000001', village_id: V1, install_location: '가상마을 경로당', device_status: 'ACTIVE', face_locked_until: Date.now() + 7 * 60e3 },
  { device_id: '10000000-0000-4000-8000-000000000002', village_id: V1, install_location: null, device_status: 'ACTIVE', face_locked_until: null },
];

const unlockRequests = [
  ...members.filter((m) => m.account_locked_at).map((m, i) => ({
    info_change_request_id: `icr-${i + 1}`, member_id: m.member_id, request_type: 'account_unlock', created_by_type: 'SYSTEM',
    summary_text: '비밀번호를 여러 번 틀려 계정이 잠겼습니다.', request_status: 'RECEIVED', created_at: m.account_locked_at,
    processed_at: null })),
  { info_change_request_id: 'icr-old', member_id: members[2].member_id, request_type: 'account_unlock', created_by_type: 'SYSTEM',
    summary_text: '비밀번호를 여러 번 틀려 계정이 잠겼습니다.', request_status: 'RESOLVED', created_at: at(-12, '16:05:00'),
    processed_at: at(-11, '10:20:00') },
];

// ── 공동구매 방문·주문 — 실서버 market_admin.py 응답 모양 그대로 (PM 시안 UX-007) ─────────
// 품목 이름은 Figma 07 키오스크 공동구매 화면과 같게. 주민은 서버처럼 pickup_label(「이름 (요청번호 끝 3자리)」)만 준다.
const VISIT_LABELS = { OPEN: '요청 받는 중', CLOSED: '요청 마감', DONE: '방문 완료', CANCELLED: '방문 취소' };
const ITEM_LABELS = { REQUESTED: '요청 접수', SENT: '마트 전달', READY: '준비 완료', OUT_OF_STOCK: '품절 — 요청 취소',
  CANCELLED: '취소', RECEIVED: '수령 완료', NOT_RECEIVED: '미수령' };
const S = (code) => ({ code, label: ITEM_LABELS[code] });
// 서버 visit_status(): OPEN 이어도 마감 시각이 지나면 CLOSED
const visitStatus = (v) => {
  const code = v.visit_status === 'OPEN' && new Date(v.order_deadline_at) < new Date() ? 'CLOSED' : v.visit_status;
  return { code, label: VISIT_LABELS[code] };
};
const visits = [
  { visit_id: 'VS-500', mart_id: 'MART-001', mart_name: '가상마트(MART-001)', village_id: V1, visit_date: day(0),  order_deadline_at: at(-1, '18:00:00'), visit_status: 'OPEN', arrival_time_text: '오후 2시부터', pickup_place: '가상마을 회관 앞' },  // 11/07 받는 곳 칸이 따로 온 모양(BE 요청 중)
  { visit_id: 'VS-501', mart_id: 'MART-001', mart_name: '가상마트(MART-001)', village_id: V1, visit_date: day(7),  order_deadline_at: at(6, '18:00:00'),  visit_status: 'OPEN', arrival_time_text: '가상마을 회관 앞 · 오후 2시' },
  { visit_id: 'VS-502', mart_id: 'MART-001', mart_name: '가상마트(MART-001)', village_id: V1, visit_date: day(14), order_deadline_at: at(13, '18:00:00'), visit_status: 'OPEN' },
  { visit_id: 'VS-498', mart_id: 'MART-001', mart_name: '가상마트(MART-001)', village_id: V1, visit_date: day(-7), order_deadline_at: at(-8, '18:00:00'), visit_status: 'DONE', arrival_time_text: '가상마을 회관 앞 · 오후 2시' },
  { visit_id: 'VS-610', mart_id: 'MART-002', mart_name: '가상마트(MART-002)', village_id: V2, visit_date: day(2),  order_deadline_at: at(1, '18:00:00'),  visit_status: 'OPEN', arrival_time_text: '느티나무 정자 앞 · 오전 10시' },
];
let itemSeq = 0;
/** 품목 한 줄. category 는 BE 배포 전이라 목에서만 채운다(없으면 화면 분류 칸 숨김). */
const it = (name, quantity, unit, code = 'SENT', note = null, requested = false, category = null) => {
  itemSeq += 1;
  return { item_id: `ri-${itemSeq}`, product_name: requested ? null : name, requested_name: requested ? name : null,
    quantity, package_unit: unit, status: S(code), receipt_note: note, category };
};
/** 주문 한 건(residents[] 한 칸). 새 칸은 VITE_MOCK_PICKUP_LEGACY=true 이면 응답에서 뺀다. */
const ord = (pickup_label, member, submitted_at, request_id, items) => ({
  pickup_label, request_id, submitted_at,
  member_id: member.member_id, member_name: member.name, birth_year: Number(member.birth_date.slice(0, 4)),
  items,
});
// 방문별 주문: 한 덩어리 = 한 주문(request). Figma G4-05 예시(김영수 2건·박순자 1건) + 기타
const orders = {
  'VS-500': [   // 오늘 방문 — 마감 지남(회신·수령 가능). 김영수 주문 2건·박순자 취소 품목 포함
    ord('김영수 (3fa)', members[0], at(-1, '14:05:00'), 'req-kys-1', [
      it('계란 15구', 1, '판', 'SENT', null, false, '그 밖에'),
      it('쌀 10kg', 1, '포대', 'CANCELLED', null, false, '그 밖에'),
    ]),
    ord('김영수 (3fb)', members[0], at(0, '09:12:00'), 'req-kys-2', [
      it('계란 15구', 1, '판', 'SENT', null, false, '그 밖에'),
      it('우유 1L 팩', 2, '팩', 'SENT', null, false, '유제품'),
    ]),
    ord('박순자 (b21)', members[1], at(-1, '16:40:00'), 'req-psj-1', [
      it('생수 2L', 3, '병', 'READY', null, false, '그 밖에'),
      it('대파 1단', 1, '단', 'CANCELLED', null, true, '채소'),
    ]),
    ord('이말순 (c07)', members[2], at(-1, '17:10:00'), 'req-ims-1', [
      it('계란 15구', 2, '판', 'SENT', null, false, '그 밖에'),
      it('우유 1L 팩', 2, '팩', 'SENT', null, false, '유제품'),
    ]),
    ord('최복례 (d44)', members[3], at(-1, '18:05:00'), 'req-cbl-1', [
      it('화장지 24롤', 1, '팩', 'OUT_OF_STOCK', '재고 소진', false, '그 밖에'),
      it('식용유 1.8L', 1, '병', 'SENT', null, false, '그 밖에'),
    ]),
  ],
  'VS-501': [   // 다가오는 방문 — OPEN(요청 받는 중, G4-05e). 회신하면 409 VISIT_NOT_CLOSED
    // 11/04: VS-500 마감(어제 18:00) 뒤 ~ VS-500 방문 날 사이에 들어와 이 방문으로 넘어온 주문 (MB-01 주황 띠 · MB-03 주황 글자 확인용)
    ord('이말순 (c09)', members[2], at(-1, '18:40:00'), 'req-ims-late', [
      it('두부 1모', 1, '모', 'REQUESTED', null, false, '그 밖에'),
    ]),
    ord('강덕수 (e10)', members[6], at(1, '10:00:00'), 'req-gds-1', [
      it('계란 15구', 1, '판', 'REQUESTED', null, false, '그 밖에'),
      it('두부 1모', 2, '모', 'REQUESTED', null, false, '그 밖에'),
    ]),
    ord('김영수 (f02)', members[0], at(1, '11:30:00'), 'req-kys-3', [
      it('우유 1L 팩', 1, '팩', 'REQUESTED', null, false, '유제품'),
    ]),
  ],
  'VS-502': [],
  'VS-498': [   // 지난 방문 — 수령 기록까지 끝남
    ord('김영수 (a11)', members[0], at(-8, '14:00:00'), 'req-kys-old', [
      it('쌀 10kg', 1, '포대', 'RECEIVED', '수령 1개', false, '그 밖에'),
      it('식용유 1.8L', 1, '병', 'NOT_RECEIVED', '품절', false, '그 밖에'),
    ]),
    ord('이말순 (a12)', members[2], at(-8, '15:00:00'), 'req-ims-old', [
      it('계란 15구', 1, '판', 'RECEIVED', '수령 1개', false, '그 밖에'),
    ]),
  ],
  'VS-610': [ord('김옥자 (g01)', members[7], at(1, '09:00:00'), 'req-koj-1', [it('쌀 10kg', 1, '포대', 'SENT', null, false, '그 밖에')])],
};
const visitItems = (vid) => (orders[vid] ?? []).flatMap((o) => o.items);
/** 서버 _check_visit_access: 마트 담당자=자기 마트 · 이장님=자기 마을 · (🆕 제작자=전체) */
const canSeeVisit = (acc, v) => acc.role === 'DEVELOPER'
  || (acc.role === 'MART_STAFF' && acc.mart_id === v.mart_id)
  || (acc.role === 'VILLAGE_HEAD' && villagesOf(acc).some((x) => x.village_id === v.village_id));
const receiptKeys = new Map();   // Idempotency-Key → { body(JSON), response }

// ── 품앗이 현황 (API-HLP-10 · 이장님 조회 전용) ──────────────────────────────
// 담당 마을 모집 6건. 겹침은 필터·쪽 나누기 전에 마을 전체로 계산한다.
// 응답에는 place_detail 을 넣지 않는다. open_feedback_count 는 항상 0.
const HELP_STATUS = {
  RECRUITING: '모집 중', FULL: '모집 완료', CLOSED: '마감', CANCELLED: '모집 취소', COMPLETED: '완료',
};
const HELP_APP = { APPLIED: '지원 완료', ATTENDED: '참여 완료', CANCELLED: '지원 취소' };
const helpStatus = (code) => ({ code, label: HELP_STATUS[code] });
const helpAppStatus = (code) => ({ code, label: HELP_APP[code] });
const helpApplicant = (id, name, memberId, code = 'APPLIED') => ({
  application_id: id, display_name: name, member_id: memberId, status: helpAppStatus(code),
});
const helpRequests = [
  { // 인원 부족 마감
    help_request_id: 'HR-H01', village_id: V1, request_version: 1, work_date: day(-3),
    time_slot: { code: 'MORNING', label: '오전' }, place: '마을회관 앞', place_detail: '창고 안쪽',
    task: '김장 돕기', task_type: 'COOK', equipment: '장갑', other_notes: null,
    headcount: 3, applied_count: 1, status: helpStatus('CLOSED'), apply_deadline_at: at(-4, '18:00:00'),
    requester_display_name: '박순자',
    applicants: [helpApplicant('HA-01', '강덕수', 'M-006')],
  },
  { // 완료
    help_request_id: 'HR-H02', village_id: V1, request_version: 1, work_date: day(1),
    time_slot: { code: 'ALL_DAY', label: '종일' }, start_time: '08:00', end_time: '15:00', place: '마을 길', place_detail: null,
    task: '마을 청소', task_type: 'CLEAN', equipment: null, other_notes: '간식 있어요',
    headcount: 2, applied_count: 1, status: helpStatus('COMPLETED'), apply_deadline_at: at(0, '18:00:00'),
    requester_display_name: '이말순',
    applicants: [helpApplicant('HA-02', '김영수', 'M-001', 'ATTENDED')],
  },
  { // 모집 중 · 같은 날 지원 쌍(오전)
    help_request_id: 'HR-H03', village_id: V1, request_version: 1, work_date: day(3),
    time_slot: { code: 'MORNING', label: '오전' }, place: '마을회관 앞 밭', place_detail: '비닐하우스',
    task: '고추 따기', task_type: 'HARVEST', equipment: '장갑', other_notes: '새참 드려요',
    headcount: 3, applied_count: 1, status: helpStatus('RECRUITING'), apply_deadline_at: at(2, '18:00:00'),
    requester_display_name: '박순자',
    applicants: [helpApplicant('HA-03', '김영수', 'M-001')],
  },
  { // 모집 중 · 같은 사람·같은 날(오후) → HR-H03 과 겹침
    help_request_id: 'HR-H04', village_id: V1, request_version: 1, work_date: day(3),
    time_slot: { code: 'AFTERNOON', label: '오후' }, place: '느티나무 옆 창고', place_detail: null,
    task: '짐 나르기', task_type: 'CARRY', equipment: '없음', other_notes: null,
    headcount: 2, applied_count: 1, status: helpStatus('RECRUITING'), apply_deadline_at: at(2, '18:00:00'),
    requester_display_name: '최복례',
    applicants: [helpApplicant('HA-04', '김영수', 'M-001')],
  },
  { // 모집 완료
    help_request_id: 'HR-H05', village_id: V1, request_version: 1, work_date: day(4),
    time_slot: { code: 'AFTERNOON', label: '오후' }, place: '마을 창고', place_detail: null,
    task: '벼 말리기', task_type: 'FARM_WORK', equipment: null, other_notes: null,
    headcount: 2, applied_count: 2, status: helpStatus('FULL'), apply_deadline_at: at(3, '18:00:00'),
    requester_display_name: '박순자',
    applicants: [helpApplicant('HA-05', '김영수', 'M-001'), helpApplicant('HA-06', '이말순', 'M-003')],
  },
  { // 모집 취소
    help_request_id: 'HR-H06', village_id: V1, request_version: 1, work_date: day(8),
    time_slot: { code: 'MORNING', label: '오전' }, place: '마을 입구', place_detail: null,
    task: '울타리 고치기', task_type: 'REPAIR', equipment: '망치', other_notes: null,
    headcount: 2, applied_count: 0, status: helpStatus('CANCELLED'), apply_deadline_at: at(7, '18:00:00'),
    requester_display_name: '정판석',
    applicants: [],
  },
];

/** 같은 사람이 같은 날 두 모집 이상에 지원(APPLIED)한 쌍. 마을 전체 기준. */
function helpConflicts(rows) {
  const byPerson = new Map();
  for (const row of rows) {
    for (const person of row.applicants) {
      if (person.status.code !== 'APPLIED') continue;
      const key = `${person.member_id}|${row.work_date}`;
      if (!byPerson.has(key)) byPerson.set(key, new Set());
      byPerson.get(key).add(row.help_request_id);
    }
  }
  const conflicts = new Map();
  for (const ids of byPerson.values()) {
    if (ids.size < 2) continue;
    for (const id of ids) {
      if (!conflicts.has(id)) conflicts.set(id, new Set());
      for (const other of ids) if (other !== id) conflicts.get(id).add(other);
    }
  }
  return conflicts;
}

/** 이장님 조회 응답. place_detail·member_id 는 빼고, 후기 수는 0. */
function helpOut(row, conflicts) {
  return {
    help_request_id: row.help_request_id,
    request_version: row.request_version,
    work_date: row.work_date,
    time_slot: row.time_slot,
    start_time: row.start_time ?? null,
    end_time: row.end_time ?? null,
    place: row.place,
    task: row.task,
    task_type: row.task_type,
    equipment: row.equipment,
    other_notes: row.other_notes,
    headcount: row.headcount,
    applied_count: row.applied_count,
    remaining_count: Math.max(0, row.headcount - row.applied_count),
    status: row.status,
    request_status: row.status,
    apply_deadline_at: row.apply_deadline_at,
    requester_display_name: row.requester_display_name,
    underfilled: row.status.code === 'CLOSED' && row.applied_count < row.headcount,
    applicants: row.applicants.map(({ application_id, display_name, status }) => ({ application_id, display_name, status })),
    conflicts: [...(conflicts.get(row.help_request_id) ?? [])].sort().map((help_request_id) => ({ help_request_id })),
    open_feedback_count: 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
export const adminHandlers = [
  // API-ACC-01 로그인
  http.post(`${A}/auth/sessions`, async ({ request }) => {
    const { login_id, password } = await request.json();
    const acc = accounts.find((a) => a.login_id === login_id);
    if (!acc || acc.password !== password) return fail(401, 'ADMIN_AUTH_FAILED', ['아이디나 비밀번호가 맞지 않아요.']);
    if (!acc.is_active) return fail(403, 'ACCOUNT_DISABLED');
    const token = `mock-admin-${acc.account_id}-${Date.now()}`;
    tokens.set(token, acc.account_id);
    return HttpResponse.json({ admin_token: token, expires_at: new Date(Date.now() + 3600e3).toISOString(),
      role: acc.role, scope: scopeOf(acc), display_name: acc.display_name ?? acc.login_id });
  }),

  // 관리자 토큰 갱신 (BE 261030) — 토큰은 그대로, 만료 시각만 60분 뒤로
  http.post(`${A}/auth/sessions/refresh`, ({ request }) => {
    const { err } = auth(request); if (err) return err;
    const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/, '');
    return HttpResponse.json({ admin_token: token, expires_at: new Date(Date.now() + 3600e3).toISOString() });
  }),

  // 단말 목록 + 얼굴 잠금 상태 (BE 261030, 지자체 담당자)
  http.get(`${A}/kiosk-devices`, ({ request }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const allowed = villagesOf(acc).map((v) => v.village_id);
    const items = kioskDevices.filter((d) => allowed.includes(d.village_id)).map((d) => {
      const left = d.face_locked_until ? Math.round((d.face_locked_until - Date.now()) / 1000) : 0;
      return { device_id: d.device_id, village_id: d.village_id, village_name: vname(d.village_id), install_location: d.install_location ?? null, device_status: d.device_status,
        face_locked: left > 0, face_locked_seconds_left: left > 0 ? left : null };
    });
    return HttpResponse.json({ items });
  }),
  // 단말 얼굴 잠금 수동 해제 (BE 261030)
  http.delete(`${A}/kiosk-devices/:id/face-lock`, ({ request, params }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const d = kioskDevices.find((x) => x.device_id === params.id);
    if (!d) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 단말이 없어요.']);
    if (!villagesOf(acc).some((v) => v.village_id === d.village_id)) return fail(403, 'SCOPE_DENIED', ['담당 지역이 아니에요.']);
    d.face_locked_until = null;
    return HttpResponse.json({ device_id: d.device_id, unlocked: true });
  }),

  // API-ACC-02 메뉴·동작
  http.get(`${A}/me/permissions`, ({ request }) => {
    const { acc, err } = auth(request); if (err) return err;
    return HttpResponse.json({ role: { code: acc.role, label: ROLE_LABELS[acc.role] }, scope: scopeOf(acc),
      menus: ROLE_MENUS[acc.role] ?? [], actions: ROLE_ACTIONS[acc.role] ?? [] });
  }),

  // API-ACC-05 담당 마을
  http.get(`${A}/villages`, ({ request }) => {
    const { acc, err } = auth(request); if (err) return err;
    return HttpResponse.json({ items: [...villagesOf(acc)].sort((a, b) => a.village_name.localeCompare(b.village_name, 'ko')) });
  }),

  // API-MBR-02 회원 목록
  http.get(`${A}/members`, ({ request }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const u = new URL(request.url);
    const allowed = villagesOf(acc).map((v) => v.village_id);
    const vid = u.searchParams.get('village_id');
    if (vid && !allowed.includes(vid)) return fail(403, 'SCOPE_DENIED', ['담당 지역이 아니에요.']);
    const q = u.searchParams.get('q') ?? '';
    const limit = Number(u.searchParams.get('limit') ?? 20);
    const start = Number(u.searchParams.get('cursor') ?? 0);
    const rows = members.filter((m) => (vid ? m.village_id === vid : allowed.includes(m.village_id)) && (!q || m.name.includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const page = rows.slice(start, start + limit).map((m) => ({ member_id: m.member_id, name: m.name, village_name: vname(m.village_id),
      birth_year: Number(m.birth_date.slice(0, 4)), registration_status: m.registration_status, locked: Boolean(m.account_locked_at) }));
    return HttpResponse.json({ items: page, next_cursor: start + limit < rows.length ? String(start + limit) : null });
  }),

  // 잠금 해제 요청 목록 (BE 261030) — 열린 요청(RECEIVED·IN_REVIEW)만, 쪽 나눔 없음
  http.get(`${A}/members/account-unlock-requests`, ({ request }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const allowed = villagesOf(acc).map((v) => v.village_id);
    const items = unlockRequests
      .filter((r) => r.request_status === 'RECEIVED' || r.request_status === 'IN_REVIEW')
      .map((r) => ({ r, m: members.find((x) => x.member_id === r.member_id) }))
      .filter(({ m }) => m && allowed.includes(m.village_id))
      .sort((a, b) => a.r.created_at.localeCompare(b.r.created_at))
      .map(({ r, m }) => ({ info_change_request_id: r.info_change_request_id, member_id: m.member_id, member_name: m.name,
        village_name: vname(m.village_id), summary_text: r.summary_text, created_at: r.created_at }));
    return HttpResponse.json({ items });
  }),

  // API-MBR-03 회원 상세 (+ phone 전체 번호 · face_registered, BE 261030)
  http.get(`${A}/members/:id`, ({ request, params }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const m = members.find((x) => x.member_id === params.id);
    if (!m) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 회원이 없어요.']);
    if (!villagesOf(acc).some((v) => v.village_id === m.village_id)) return fail(403, 'SCOPE_DENIED', ['담당 지역이 아니에요.']);
    return HttpResponse.json({ member_id: m.member_id, name: m.name, village_id: m.village_id, village_name: vname(m.village_id),
      birth_date: m.birth_date, gender: m.gender, registration_status: m.registration_status, profile_version: m.profile_version,
      phone: m.phone ?? null, face_registered: m.face_registered,
      pin_status: { locked: Boolean(m.account_locked_at), pin_failed_total: m.pin_failed_total, account_locked_at: m.account_locked_at } });
  }),

  // API-MBR-01 회원 등록
  http.post(`${A}/members`, async ({ request }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const b = await request.json();
    // 서버 MemberRegisterIn.phone = 필수 · 9~20자 → 아니면 400 VALIDATION_FAILED + field_errors
    const phone = String(b.phone ?? '');
    if (phone.length < 9 || phone.length > 20) {
      return HttpResponse.json({ error_code: 'VALIDATION_FAILED', message: '입력값 형식 오류', next_action: 'reprompt',
        field_errors: [{ field: 'phone', reason: phone ? 'string_too_short' : 'missing' }] }, { status: 400 });
    }
    if (!villagesOf(acc).some((v) => v.village_id === b.village_id)) return fail(403, 'SCOPE_DENIED', ['담당 지역이 아니에요.']);
    const same = members.find((m) => m.village_id === b.village_id && m.birth_date === b.birth_date && m.name === b.name);
    if (same && !b.confirmed) {
      return fail(409, 'DUPLICATE_REQUEST', ['이미 등록된 회원과 이름·생년월일이 같아요.', '다른 분이면 확인하고 다시 등록해 주세요.'], { existing_id: same.member_id });
    }
    if (BLOCKED.has(b.pin) || members.some((m) => m.village_id === b.village_id && m.birth_date === b.birth_date && m.pin === b.pin)) {
      return fail(422, 'PIN_NOT_ALLOWED', ['그 번호는 쓸 수 없어요.', '다른 번호로 다시 입력해 주세요.']);
    }
    const m = mk(b.name, b.village_id, b.birth_date, b.gender, { pin: b.pin, phone: b.phone.replace(/\D/g, ''), face_registered: false });
    members.push(m);
    return HttpResponse.json({ member_id: m.member_id, profile_version: 1, registration_status: 'REGISTERED' }, { status: 201 });
  }),

  // API-MBR-05 비밀번호 초기화·잠금 해제
  http.post(`${A}/members/:id/pin-resets`, async ({ request, params }) => {
    const { acc, err } = auth(request, ['LOCAL_GOV', 'DEVELOPER']); if (err) return err;
    const { new_pin } = await request.json();
    const m = members.find((x) => x.member_id === params.id);
    if (!m) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 회원이 없어요.']);
    if (BLOCKED.has(new_pin)) return fail(422, 'PIN_NOT_ALLOWED', ['그 번호는 쓸 수 없어요.', '다른 번호로 다시 입력해 주세요.']);
    Object.assign(m, { pin: new_pin, pin_failed_total: 0, account_locked_at: null });
    unlockRequests.filter((r) => r.member_id === m.member_id && r.request_status === 'RECEIVED')
      .forEach((r) => Object.assign(r, { request_status: 'RESOLVED', processed_at: new Date().toISOString(), processed_by: acc.account_id }));
    return HttpResponse.json({ member_id: m.member_id, unlocked: true });
  }),

  // 🆕 계정·권한
  http.get(`${A}/accounts`, ({ request }) => {
    const { err } = auth(request, ['DEVELOPER']); if (err) return err;
    return HttpResponse.json({ items: accounts.map(({ password, ...a }) => ({ ...a, role_label: ROLE_LABELS[a.role] })) });
  }),
  http.post(`${A}/accounts`, async ({ request }) => {
    const { err } = auth(request, ['DEVELOPER']); if (err) return err;
    const b = await request.json();
    if (accounts.some((a) => a.login_id === b.login_id)) return fail(409, 'LOGIN_ID_TAKEN', ['이미 쓰는 아이디예요.']);
    const acc = { account_id: `acc-${Date.now()}`, is_active: true, created_at: new Date().toISOString(), village_ids: [], ...b };
    accounts.push(acc);
    return HttpResponse.json({ account_id: acc.account_id }, { status: 201 });
  }),
  http.patch(`${A}/accounts/:id`, async ({ request, params }) => {
    const { acc: me, err } = auth(request, ['DEVELOPER']); if (err) return err;
    const b = await request.json();
    const acc = accounts.find((a) => a.account_id === params.id);
    if (!acc) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 계정이 없어요.']);
    // 자기 자신의 제작자 권한을 내리거나 사용 중지하는 것은 막는다 (마지막 제작자 보호)
    if (acc.account_id === me.account_id && ((b.role && b.role !== 'DEVELOPER') || b.is_active === false)) {
      return fail(409, 'SELF_LOCKOUT', ['내 계정의 제작자 권한은 직접 바꿀 수 없어요.']);
    }
    Object.assign(acc, b);
    // 권한이 바뀌면 그 계정의 토큰을 지운다 (다시 로그인)
    for (const [t, id] of tokens) if (id === acc.account_id) tokens.delete(t);
    return HttpResponse.json({ account_id: acc.account_id });
  }),

  // API-HLP-10 품앗이 전체 일정 — 이장님만. help_request_id 가 있으면 다른 조건·cursor 는 무시한다.
  http.get(`${A}/help-requests`, ({ request }) => {
    const { acc, err } = auth(request, ['VILLAGE_HEAD']); if (err) return err;
    const sp = new URL(request.url).searchParams;
    const mine = helpRequests.filter((row) => villagesOf(acc).some((v) => v.village_id === row.village_id));
    const conflicts = helpConflicts(mine);
    const wanted = sp.get('help_request_id');
    if (wanted) {
      const row = mine.find((item) => item.help_request_id === wanted);
      return HttpResponse.json({ items: row ? [helpOut(row, conflicts)] : [], next_cursor: null });
    }
    let rows = mine;
    const from = sp.get('from');
    const to = sp.get('to');
    const status = sp.get('status');
    const flag = sp.get('flag');
    if (from) rows = rows.filter((row) => row.work_date >= from);
    if (to) rows = rows.filter((row) => row.work_date <= to);
    if (status) rows = rows.filter((row) => row.status.code === status);
    if (flag === 'underfilled') rows = rows.filter((row) => row.status.code === 'CLOSED' && row.applied_count < row.headcount);
    else if (flag === 'feedback') rows = [];
    else if (flag === 'conflict') rows = rows.filter((row) => (conflicts.get(row.help_request_id)?.size ?? 0) > 0);
    rows = [...rows].sort((a, b) => a.work_date.localeCompare(b.work_date) || a.help_request_id.localeCompare(b.help_request_id));
    const limit = Number(sp.get('limit') || 20);
    const start = /^\d+$/.test(sp.get('cursor') || '') ? Number(sp.get('cursor')) : 0;
    const page = rows.slice(start, start + limit);
    return HttpResponse.json({
      items: page.map((row) => helpOut(row, conflicts)),
      next_cursor: start + limit < rows.length ? String(start + limit) : null,
    });
  }),

  // API-MKT-08 방문 일정 목록 (서버 응답 그대로) — 11/04 BE: arrival_time_text(없으면 null) · order_deadline_at(KST ISO) 추가
  //   VS-502 는 도착 안내가 없는 방문(null) — 화면 대체 글자 「11월 n일 (요일) 방문」 확인용
  //   11/07: pickup_place(받는 곳)는 BE 요청 중인 새 칸 — VS-500 만 채워서 나눠 보이는 모양, 나머지는 옛 한 줄 모양을 본다
  http.get(`${A}/market/visits`, ({ request }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'VILLAGE_HEAD', 'DEVELOPER']); if (err) return err;
    const list = visits.filter((v) => canSeeVisit(acc, v)).sort((a, b) => b.visit_date.localeCompare(a.visit_date));
    return HttpResponse.json({ visits: list.map((v) => ({ visit_id: v.visit_id, visit_date: v.visit_date, mart_name: v.mart_name,
      status: visitStatus(v), requested_item_count: visitItems(v.visit_id).length,
      arrival_time_text: v.arrival_time_text ?? null, pickup_place: v.pickup_place ?? null, order_deadline_at: v.order_deadline_at })) });
  }),

  // ── 11/25 마트 상품 관리 (서버 market_admin.py admin_market_products · create_product · update_product 와 같은 규칙) ──
  //   MART_STAFF = 자기 마트만 · DEVELOPER = 모든 마트(등록은 mart_id 필수) · 숨기기는 is_active=false (삭제 없음)
  http.get(`${A}/market/products`, ({ request }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const withHidden = new URL(request.url).searchParams.get('include_inactive') === 'true';
    const list = martProducts
      .filter((p) => acc.role === 'DEVELOPER' || p.mart_id === acc.mart_id)
      .filter((p) => withHidden || p.is_active);
    return HttpResponse.json({ products: list.map(productOut) });
  }),

  http.post(`${A}/market/products`, async ({ request }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const b = await request.json();
    // 마트 정하기: 마트 담당자는 자기 마트(다른 마트를 보내면 403) · 제작자는 mart_id 필수
    let martId = b.mart_id ?? null;
    if (acc.role === 'DEVELOPER') { if (!martId) return fail(422, 'VALIDATION_FAILED', null, [{ field: 'mart_id', reason: 'required_for_developer' }]); }
    else { if (martId && martId !== acc.mart_id) return fail(403, 'PERMISSION_DENIED'); martId = acc.mart_id; }
    const bad = productBodyError(b, true); if (bad) return bad;
    const p = { product_id: `mkp_${Math.random().toString(16).slice(2, 14)}`, mart_id: martId, product_name: b.product_name,
      category: b.category || '그 밖에', spec_capacity: b.spec_capacity ?? null, spec_package: b.spec_package ?? null,
      spec_count: b.spec_count ?? null, spec_note: b.spec_note ?? null, price_hint: b.price_hint ?? null, is_active: true,
      expected_price_as_of: b.price_hint != null ? at(0, '20:00:00') : null };
    martProducts.push(p);
    return HttpResponse.json(productOut(p));
  }),

  http.patch(`${A}/market/products/:id`, async ({ request, params }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const p = martProducts.find((x) => x.product_id === params.id);
    if (!p) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 상품이 없어요.']);
    if (acc.role !== 'DEVELOPER' && acc.mart_id !== p.mart_id) return fail(403, 'PERMISSION_DENIED');
    const b = await request.json();
    const bad = productBodyError(b, false); if (bad) return bad;
    // 상품명·분류는 null 이면 안 바꿈 · 규격·메모·가격은 보낸 칸이면 null 도 그대로(지움) — 서버 model_fields_set 과 같음
    if (b.product_name != null) p.product_name = b.product_name;
    if (b.category != null) p.category = b.category;
    for (const k of ['spec_capacity', 'spec_package', 'spec_count', 'spec_note']) if (k in b) p[k] = b[k];
    if ('price_hint' in b) { p.price_hint = b.price_hint; p.expected_price_as_of = b.price_hint != null ? at(0, '20:00:00') : null; }
    if (b.is_active != null) p.is_active = b.is_active;
    return HttpResponse.json(productOut(p));
  }),

  // API-MKT-10 주민별 수령 목록 (pickup_label · items · summary)
  // VITE_MOCK_PICKUP_LEGACY=true 이면 새 칸(request_id·submitted_at·member_*·category)을 빼 대비 화면(G4-05d)을 본다
  // ── 11/10 방문 일정 만들기·고치기·취소 (서버 market_admin.py create_visits · update_visit 와 같은 규칙) ──
  http.post(`${A}/market/visits`, async ({ request }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const b = await request.json();
    if (acc.role !== 'DEVELOPER' && acc.mart_id !== b.mart_id) return fail(403, 'PERMISSION_DENIED');
    const ids = [...new Set(b.village_ids ?? [])];
    if (!ids.length) return fail(422, 'VALIDATION_FAILED', null, [{ field: 'village_ids', reason: 'empty' }]);
    if (ids.some((id) => !villages.some((v) => v.village_id === id))) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 마을이 없어요.']);
    // 마감을 비우면 방문 2일 전 18시 (서버 default_order_deadline)
    const [y, m, d] = b.visit_date.split('-').map(Number);
    const two = new Date(Date.UTC(y, m - 1, d - 2));
    const deadline = b.order_deadline_at
      ?? `${two.getUTCFullYear()}-${String(two.getUTCMonth() + 1).padStart(2, '0')}-${String(two.getUTCDate()).padStart(2, '0')}T18:00:00+09:00`;
    if (new Date(deadline) <= new Date()) return fail(422, 'VALIDATION_FAILED', ['마감 시각을 다시 확인해 주세요.']);
    const made = ids.map((vid) => {
      const v = { visit_id: `mkv_${Math.random().toString(16).slice(2, 14)}`, mart_id: b.mart_id, mart_name: b.mart_name ?? null,
        village_id: vid, visit_date: b.visit_date, order_deadline_at: deadline, visit_status: 'OPEN',
        arrival_time_text: b.arrival_time_text ?? null, pickup_place: b.pickup_place ?? null };
      visits.push(v);
      return v;
    });
    return HttpResponse.json({ visits: made.map((v) => ({ visit_id: v.visit_id, village_id: v.village_id, visit_date: v.visit_date,
      mart_name: v.mart_name, arrival_time_text: v.arrival_time_text, pickup_place: v.pickup_place,
      order_deadline_at: v.order_deadline_at, status: visitStatus(v) })) });
  }),

  http.patch(`${A}/market/visits/:id`, async ({ request, params }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const v = visits.find((x) => x.visit_id === params.id);
    if (!v) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 내용이 없어요.']);
    if (acc.role !== 'DEVELOPER' && acc.mart_id !== v.mart_id) return fail(403, 'PERMISSION_DENIED');
    const b = await request.json();
    if (b.order_deadline_at != null) {
      if (new Date(b.order_deadline_at) <= new Date()) return fail(422, 'VALIDATION_FAILED', ['마감 시각을 다시 확인해 주세요.']);
      v.order_deadline_at = b.order_deadline_at;
    }
    if (b.arrival_time_text != null) v.arrival_time_text = b.arrival_time_text;   // null = 안 바꿈 (서버와 같음)
    if (b.pickup_place != null) v.pickup_place = b.pickup_place;
    if (b.visit_status === 'CANCELLED') {
      if (!b.cancel_reason) return fail(422, 'VALIDATION_FAILED', null, [{ field: 'cancel_reason', reason: 'required_when_cancelled' }]);
      v.visit_status = 'CANCELLED'; v.cancel_reason = b.cancel_reason;
    } else if (b.visit_status) v.visit_status = b.visit_status;
    return HttpResponse.json({ visit_id: v.visit_id, village_id: v.village_id, visit_date: v.visit_date, mart_name: v.mart_name,
      arrival_time_text: v.arrival_time_text ?? null, pickup_place: v.pickup_place ?? null,
      order_deadline_at: v.order_deadline_at, status: visitStatus(v) });
  }),

  http.get(`${A}/market/visits/:id/pickup-list`, ({ request, params }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'VILLAGE_HEAD', 'DEVELOPER']); if (err) return err;
    const v = visits.find((x) => x.visit_id === params.id);
    if (!v) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 내용이 없어요.']);
    if (!canSeeVisit(acc, v)) return fail(403, 'PERMISSION_DENIED');
    const all = visitItems(v.visit_id);
    const count = (c) => all.filter((i) => i.status.code === c).length;
    const legacy = import.meta.env.VITE_MOCK_PICKUP_LEGACY === 'true';
    return HttpResponse.json({
      // 서버 pickup_list 는 REQUESTED 를 언제나 SENT(마트 전달)로 보여 준다
      residents: (orders[v.visit_id] ?? []).filter((o) => o.items.length).map((o) => {
        const items = o.items.map((i) => {
          const base = i.status.code === 'REQUESTED' ? { ...i, status: S('SENT') } : { ...i };
          // 대비 화면: category 도 새 칸이라 뺀다
          if (legacy) { const { category, ...rest } = base; return rest; }
          return base;
        });
        if (legacy) return { pickup_label: o.pickup_label, items };
        return {
          pickup_label: o.pickup_label, request_id: o.request_id, submitted_at: o.submitted_at,
          member_id: o.member_id, member_name: o.member_name, birth_year: o.birth_year, items,
        };
      }),
      summary: { ready: count('READY'), out_of_stock: count('OUT_OF_STOCK'), received: count('RECEIVED'), not_received: count('NOT_RECEIVED') },
    });
  }),

  // API-MKT-11 품목 회신 — MART_STAFF(🆕 +제작자). 마감 전 409 VISIT_NOT_CLOSED · 수령 기록 끝난 품목 409 ALREADY_PROCESSED
  http.post(`${A}/market/visits/:id/replies`, async ({ request, params }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const v = visits.find((x) => x.visit_id === params.id);
    if (!v) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 내용이 없어요.']);
    if (!canSeeVisit(acc, v)) return fail(403, 'PERMISSION_DENIED');
    if (visitStatus(v).code === 'OPEN') return fail(409, 'VISIT_NOT_CLOSED', ['요청 마감 뒤에 할 수 있어요.']);
    const { replies = [] } = await request.json();
    const ids = replies.flatMap((r) => r.item_ids ?? []);
    if (!ids.length) return HttpResponse.json({ error_code: 'VALIDATION_FAILED', message: 'no_item_ids', next_action: 'reprompt',
      user_sentences: ['입력한 내용을 다시 확인해 주세요.'], field_errors: [{ field: 'replies', reason: 'no_item_ids' }] }, { status: 400 });
    const items = visitItems(v.visit_id);
    for (const id of ids) {
      const i = items.find((x) => x.item_id === id);
      if (!i) return HttpResponse.json({ error_code: 'VALIDATION_FAILED', message: 'not_found_in_visit', next_action: 'reprompt',
        user_sentences: ['입력한 내용을 다시 확인해 주세요.'], field_errors: [{ field: 'item_ids', reason: 'not_found_in_visit' }] }, { status: 400 });
      if (['RECEIVED', 'NOT_RECEIVED'].includes(i.status.code)) return fail(409, 'ALREADY_PROCESSED', ['이미 처리된 품목이에요.']);
    }
    let updated = 0, notified = 0;
    for (const r of replies) for (const id of r.item_ids) {
      const i = items.find((x) => x.item_id === id);
      i.status = S(r.status); if (r.mart_note) i.receipt_note = r.mart_note;
      updated += 1; if (r.status === 'OUT_OF_STOCK') notified += 1;   // 문자는 mock — 알릴 사람 수만
    }
    return HttpResponse.json({ updated_item_count: updated, notified_count: notified, item_status_counts: {} });
  }),

  // API-MKT-12 수령 기록 — MART_STAFF(🆕 +제작자) · Idempotency-Key (같은 키·같은 내용 = 저장된 응답 · 다른 내용 = 409)
  http.post(`${A}/market/visits/:id/receipts`, async ({ request, params }) => {
    const { acc, err } = auth(request, ['MART_STAFF', 'DEVELOPER']); if (err) return err;
    const body = await request.json();
    const key = request.headers.get('Idempotency-Key');
    if (key && receiptKeys.has(key)) {
      const saved = receiptKeys.get(key);
      if (saved.body !== JSON.stringify(body)) return fail(409, 'IDEMPOTENCY_KEY_REUSED', ['잠시 뒤 다시 시도해 주세요.']);
      return HttpResponse.json(saved.response);
    }
    const v = visits.find((x) => x.visit_id === params.id);
    if (!v) return fail(404, 'RESOURCE_NOT_FOUND', ['찾는 내용이 없어요.']);
    if (!canSeeVisit(acc, v)) return fail(403, 'PERMISSION_DENIED');
    if (visitStatus(v).code === 'OPEN') return fail(409, 'VISIT_NOT_CLOSED', ['요청 마감 뒤에 할 수 있어요.']);
    const items = visitItems(v.visit_id);
    // BE 10/27: 회신하지 않은 품목(요청 접수·마트 전달)은 수령 기록 불가 → 409 ITEM_NOT_REPLIED
    for (const rec of body.records ?? []) {
      const i = items.find((x) => x.item_id === rec.item_id);
      if (i && ['REQUESTED', 'SENT'].includes(i.status.code)) return fail(409, 'ITEM_NOT_REPLIED', ['회신하지 않은 품목은 수령 기록을 할 수 없어요.']);
    }
    for (const rec of body.records ?? []) {
      const i = items.find((x) => x.item_id === rec.item_id);
      if (!i) continue;
      i.status = S(rec.result === 'received' ? 'RECEIVED' : 'NOT_RECEIVED');
      // BE 10/27: 회신 메모 뒤에 「수령 N개 · 메모」를 덧붙인다(덮어쓰지 않음)
      const parts = []; if (rec.received_quantity != null) parts.push(`수령 ${rec.received_quantity}개`); if (rec.note) parts.push(rec.note);
      if (parts.length) i.receipt_note = [i.receipt_note, ...parts].filter(Boolean).join(' · ');
    }
    const response = { recorded_count: (body.records ?? []).length, item_status_counts: {} };
    if (key) receiptKeys.set(key, { body: JSON.stringify(body), response });
    return HttpResponse.json(response);
  }),
];
