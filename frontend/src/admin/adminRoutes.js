// src/admin/adminRoutes.js
// ─────────────────────────────────────────────────────────────────────────────
// /admin 아래 주소 ↔ 화면, 그리고 메뉴 — PM 시안 UX-007(10/27) MA-SC-08b 기준.
//
// ★ 라우터 라이브러리를 새로 넣지 않는다(키오스크 의존성 그대로). history API 만 쓴다.
// ★ 실서버 Caddy 는 모르는 주소를 index.html 로 돌려주므로(try_files) /admin/... 로 바로 들어와도 열린다.
//
//   /admin                              지자체 담당자·제작자 = 대시보드(요약, 최종demo)
//                                       마트 담당자 = menus[] 중 처음 열리는 메뉴(마트 방문 목록)로 보낸다 — G4 에는 요약 없음
//   /admin/login                        MA-SC-08a 로그인
//   /admin/market                       마트 준비 게시판(MB-01) — 가장 가까운 방문을 바로 연다 (11/03 PM v3 · 마트 메뉴 첫 화면)
//   /admin/market/list                  MA-SC-09a 마트 방문 목록 (G4-03) — 게시판 [목록으로]에서만 들어옴
//   /admin/market/visits/<id>           마트 준비 게시판 — 그 방문 (?view=resident 이면 주민별 꾸러미 MB-02)
//   /admin/market/visits/<id>/receipts  옛 수령 기록(09c) 주소 → 게시판으로 돌려보냄 (PM v3: 회신·수령 숨김, 코드는 그대로)
//   /admin/market/visits/new            MB-05 방문 일정 만들기 (11/10 · 마트 담당자만)
//   /admin/market/visits/<id>/edit      MB-06 방문 일정 고치기 · 방문 취소 (11/10 · 마트 담당자만)
//   /admin/market/products              MP-01 상품 관리 목록 · 숨기기/되살리기 (11/25 · 마트 담당자·제작자)
//   /admin/market/products/new          MP-02 상품 등록 (11/25)
//   /admin/market/products/<id>/edit    MP-03 상품 고치기 (11/25)
//   /admin/members (?village=)          회원 목록 (마을별 탭)
//   /admin/members/new                  회원 등록
//   /admin/members/<id>                 회원 상세 (?unlock=1 → 잠금 해제 팝업)
//   /admin/unlock-requests              잠금 해제
//   /admin/accounts                     권한 관리 (제작자)
//   /admin/villages                     담당 마을 (머리줄 「담당:」을 누르면)
//   /admin/help (?from=&to=&status=&flag=)   MA-SC-10a 품앗이 현황 목록 (이장님 · 조회 전용)
//   /admin/help/<help_request_id> (?같은 조건) MA-SC-10b 품앗이 상세
// ─────────────────────────────────────────────────────────────────────────────
import { markNavigation } from '../logging/screenLog';   // [로그] 11/21 관리자 화면 이동 방식 알리기

/** 현재 주소를 { name, params, query } 로 읽는다. */
export function parseRoute(pathname = window.location.pathname, search = window.location.search) {
  const query = Object.fromEntries(new URLSearchParams(search));
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean); // ['admin', ...]
  const [, first, second, third, fourth] = parts;
  if (!first) return { name: 'home', params: {}, query };
  if (first === 'market' && second === 'visits' && third) {
    if (third === 'new' && !fourth) return { name: 'marketVisitNew', params: {}, query };            // 11/10 MB-05
    if (fourth === 'edit') return { name: 'marketVisitEdit', params: { visitId: third }, query };    // 11/10 MB-06
    if (fourth === 'receipts') return { name: 'marketReceipts', params: { visitId: third }, query };
    if (!fourth) return { name: 'marketVisit', params: { visitId: third }, query };
  }
  // 11/25 상품 관리 (BE 2badd32) — 방문 일정 만들기와 같은 권한
  if (first === 'market' && second === 'products') {
    if (!third) return { name: 'marketProducts', params: {}, query };                                   // MP-01
    if (third === 'new' && !fourth) return { name: 'marketProductNew', params: {}, query };              // MP-02
    if (fourth === 'edit') return { name: 'marketProductEdit', params: { productId: third }, query };     // MP-03
  }
  if (first === 'market' && !second) return { name: 'market', params: {}, query };
  // 11/03 PM v3: 방문 목록은 게시판 [목록으로]에서만 — 마트 메뉴는 게시판을 바로 연다
  if (first === 'market' && second === 'list' && !third) return { name: 'marketList', params: {}, query };
  if (first === 'members' && second === 'new') return { name: 'memberNew', params: {}, query };
  if (first === 'members' && second) return { name: 'memberDetail', params: { id: second }, query };
  if (first === 'help' && second) return { name: 'helpDetail', params: { helpRequestId: second }, query };
  if (first === 'help' && !second) return { name: 'helpList', params: {}, query };
  const map = {
    login: 'login', villages: 'villages', members: 'members',
    'unlock-requests': 'unlockRequests', accounts: 'accounts',
  };
  return { name: (!second && map[first]) || 'notFound', params: {}, query };
}

/** 주소를 바꾸고 화면에 알린다. AdminApp 이 'admin-route' 이벤트를 듣고 다시 그린다. */
export function navigate(to, { replace = false, method } = {}) {
  // [로그] replace = 로그인 확인·권한에 따라 화면이 알아서 옮긴 것(redirect) · 그 밖 = 사람이 누른 것(button)
  //  11/23: 사람이 눌렀지만 뒤로가기 기록을 남기지 않으려고 replace 를 쓰는 곳(품목별/주민별 보기)은
  //  method: 'button' 을 직접 넘긴다 → 로그에 redirect 로 잘못 남지 않게
  markNavigation(method ?? (replace ? 'redirect' : 'button'));
  if (replace) window.history.replaceState({}, '', to);
  else window.history.pushState({}, '', to);
  window.dispatchEvent(new Event('admin-route'));
  window.scrollTo?.(0, 0);
}

/**
 * 서버 메뉴 값(API-ACC-02 menus[]) → 화면 메뉴.
 *   path 가 있으면 G4 에서 만든 화면, 없으면 「G4 이후 제공돼요」로 흐리게.
 *   routes = 이 메뉴에 속한 화면 이름 (권한 판단·선택 표시에 씀)
 * 여기에 없는 값(서버가 새로 추가한 메뉴)도 이름 그대로 흐리게 보여 준다.
 */
export const MENU_DEFS = {
  market_dashboard: { label: '마트', path: '/admin/market', routes: ['market', 'marketList', 'marketVisit', 'marketReceipts', 'marketVisitNew', 'marketVisitEdit',
    'marketProducts', 'marketProductNew', 'marketProductEdit'] },   // 11/25 상품 관리도 마트 메뉴 안
  members: { label: '회원', path: '/admin/members', routes: ['members', 'memberNew', 'memberDetail'] },
  info_change_requests: { label: '잠금 해제', path: '/admin/unlock-requests', routes: ['unlockRequests'] },
  accounts: { label: '권한 관리', path: '/admin/accounts', routes: ['accounts'] },   // 🆕 제작자 메뉴(백엔드 추가 후)
  help_schedule: { label: '품앗이', path: '/admin/help', routes: ['helpList', 'helpDetail'] },
  notices: { label: '공지' },
  programs: { label: '복지 프로그램' },
  member_feedbacks: { label: '이용 후기' },
  notifications: { label: '알림' },
  audit_logs: { label: '감사 기록' },
  equipment_dashboard: { label: '농기계' },
};

/**
 * 「대시보드(요약)」는 서버 menus[] 에 없는 화면이라 맨 위에 따로 붙인다.
 *   · 회원을 다루는 역할(members 메뉴가 있는 지자체 담당자·제작자)에게만 — 최종demo 용
 *   · 마트 담당자(G4 발표 계정)에게는 없다: PM 시안 「요약 API 가 없어 G4 에서 만들지 않음」
 */
export const hasDashboard = (perms) => Boolean(perms?.menus?.includes('members'));
const DASHBOARD = { key: '_dashboard', label: '대시보드', path: '/admin', routes: ['home'], ready: true };

/** 메뉴 줄 목록 — (대시보드) + 서버 menus[] 순서 그대로 */
export function menuItems(perms) {
  const items = (perms?.menus ?? []).map((key) => {
    const def = MENU_DEFS[key];
    return {
      key,
      label: def?.label ?? key,
      path: def?.path ?? null,
      routes: def?.routes ?? [],
      ready: Boolean(def?.path),      // false → 흐리게 + 「G4 이후 제공돼요」
    };
  });
  return hasDashboard(perms) ? [DASHBOARD, ...items] : items;
}

/** 이 화면을 열 수 있는지 (메뉴 + 동작 권한). 실제 권한 검사는 서버 API 가 다시 한다. */
export function canOpenRoute(routeName, perms) {
  if (['home', 'villages', 'login', 'notFound'].includes(routeName)) return true;
  const item = menuItems(perms).find((m) => m.routes.includes(routeName));
  if (!item) return false;
  if (routeName === 'memberNew' && !perms?.actions?.includes('member_register')) return false;
  // 방문 일정 만들기·고치기는 market_visit_manage(마트 담당자·제작자)만 — 이장님은 보기만
  if (['marketVisitNew', 'marketVisitEdit'].includes(routeName) && !perms?.actions?.includes('market_visit_manage')) return false;
  // 상품 관리(목록·등록·고치기)도 같은 권한 — 이장님은 마트 메뉴가 있어도 못 연다 (11/25)
  if (['marketProducts', 'marketProductNew', 'marketProductEdit'].includes(routeName) && !perms?.actions?.includes('market_visit_manage')) return false;
  return true;
}

/** 로그인 직후·/admin 첫 화면: menus[] 순서에서 처음 열리는 메뉴. 없으면 null */
export function homePathFor(perms) {
  return menuItems(perms).find((m) => m.ready)?.path ?? null;
}

/** 지금 화면이 속한 메뉴 키 (왼쪽 메뉴 선택 표시) */
export function activeMenuKey(routeName, perms) {
  return menuItems(perms).find((m) => m.routes.includes(routeName))?.key ?? null;
}

/** 품앗이 목록 주소에 남기는 조회조건. 빈 값은 빼서 목록↔상세를 오가도 같은 조건만 유지한다. */
const HELP_QUERY_KEYS = ['from', 'to', 'status', 'flag'];

/** 주소 query → { from, to, status, flag }. 비어 있는 칸은 넣지 않는다. */
export function helpQueryFrom(query = {}) {
  const out = {};
  for (const key of HELP_QUERY_KEYS) {
    const value = query[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') out[key] = String(value);
  }
  return out;
}

/** 조회조건 → '?from=..&to=..'. 빈 값·조건 없음이면 ''. */
export function helpQueryString(q = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(helpQueryFrom(q))) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : '';
}
