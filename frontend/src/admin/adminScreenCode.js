// src/admin/adminScreenCode.js
// ─────────────────────────────────────────────────────────────────────────────
// [로그] 11/21 관리자 주소 → 화면 코드 (Figma 「관리자 대시보드」 화면 ID 그대로)
//   키오스크는 screenFlow 의 getScreenFromUrl 로 화면 코드를 읽는다. 관리자는 주소(adminRoutes)가 화면이라
//   parseRoute 결과를 Figma ID 로 바꿔 준다 → 로그 screen 칸·화면 이동(from → to)에 쓴다.
//
//   ★ 같은 주소 안에서 바뀌는 상태(MB-03 다음 방문 · MB-01m 여러 마을)는 주소가 같아 MB-01/MB-02 로 남는다.
//   ★ 팝업(ADM-06 · MB-02a · MB-06c)은 주소가 안 바뀐다 — 회원 상세 ?unlock=1 로 바로 연 경우만 ADM-06.
//   ★ 권한이 없어 ADM-11 이 보이는 경우도 주소 기준 코드가 남는다(실제 403 은 api 로그에 WARN 으로 남음).
// ─────────────────────────────────────────────────────────────────────────────
import { parseRoute } from './adminRoutes';

/** 주소 이름(parseRoute().name) → Figma 화면 ID */
const ROUTE_TO_CODE = {
  login: 'G4-01',              // MA-SC-08a 로그인 (실패 G4-02 는 같은 주소 — api 로그 401 로 구분)
  home: 'ADM-02',              // 대시보드 홈 (마트 담당자는 바로 MB-01 로 redirect)
  villages: 'ADM-03',
  members: 'ADM-04',           // ?village= 마을 탭(ADM-15·16)도 같은 화면
  memberNew: 'ADM-08',         // 동명이인 확인 ADM-09 는 같은 화면 안 팝업
  memberDetail: 'ADM-05',
  unlockRequests: 'ADM-10',
  accounts: 'ADM-13',          // 권한 부여 확인 ADM-14 는 같은 화면 안 팝업
  market: 'MB-01',             // 마트 메뉴 첫 화면 = 가장 가까운 방문 게시판
  marketList: 'G4-03',         // 방문 목록 — 게시판 [목록으로]에서만
  marketVisit: 'MB-01',        // ?view=resident 이면 MB-02 (아래)
  marketReceipts: 'MB-01',     // 옛 수령 기록 주소 → 게시판으로 돌려보냄
  marketVisitNew: 'MB-05',
  marketVisitEdit: 'MB-06',
  marketProducts: 'MP-01',      // 11/25 상품 관리 목록 (숨기기 확인 MP-01c 는 같은 주소 안 팝업)
  marketProductNew: 'MP-02',
  marketProductEdit: 'MP-03',
  helpList: 'VH-01',
  helpDetail: 'VH-02',
  notFound: 'ADM-11',
};

/**
 * 지금 주소의 관리자 화면 코드. 모르는 주소면 'ADM-11'.
 * @param {string} [pathname] 기본 window.location.pathname
 * @param {string} [search]   기본 window.location.search
 */
export function adminScreenFromUrl(pathname = window.location.pathname, search = window.location.search) {
  const route = parseRoute(pathname, search);
  if (route.name === 'marketVisit' && route.query.view === 'resident') return 'MB-02';   // 주민별 꾸러미 보기
  if (route.name === 'memberDetail' && route.query.unlock === '1') return 'ADM-06';      // 잠금 해제 팝업을 바로 연 주소
  return ROUTE_TO_CODE[route.name] ?? 'ADM-11';
}
