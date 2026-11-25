// /api/ai/chat 에 같이 보내는 「지금 보고 있는 화면」.
// 왜: AI 가 화면을 모르면 지자체 공지(C-06)를 보다가 이장 공지(C-07)로 넘어가도 「첫 번째 거」를 지자체 목록에서 센다.
//     터치로 화면을 바꿨거나 「뒤로 가」를 프론트가 먼저 처리한 경우에도 AI 가 기다리던 질문을 지울 수 있게 매번 보낸다.
// BE 요청 필드(app/api/ai.py ChatRequest, 10/29~): screen · focus_record_id · focus_version_no
//   focus_record_id = 공지 ID(C-02~C-05) · 복지 사업 ID(W-02) · 품앗이 모집 ID(E-07·E-08, 11/24)
//   · visible_ids · page · page_count (11/10 AI 요청)
import { HELP_ID_KEY, NOTICE_ID_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY } from '../../kioskSession';
import { getScreenFromUrl } from '../../screenFlow';

// 쪽 넘기기 목록 화면. 나중에 장터·품앗이를 여기에 더한다.
export const VISIBLE_LIST_SCREENS = ['C-06', 'C-07', 'C-08', 'W-01', 'W-03', 'E-06', 'D-01']; // 왜(11/25): D-01 은 검색 결과(「찾은 물건」)가 떠 있을 때만 등록한다(일반 분류 목록은 AI 가 필요 없다고 함) // 왜(11/20): E-06 은 지원 후보 목록이 떠 있을 때만 등록한다(일반 E-06 은 AI 가 필요 없다고 함) // 왜(11/10): 검색 결과(C-08)도 「N번째」를 지금 쪽 ID로 센다
// 왜(11/16 FE-F09 A안): 복지 검색 결과(W-03)도 지금 쪽 programId·쪽 번호를 보낸다.
//   빠져 있으면 W-03 이 setVisibleList 를 불러도 AI 요청에 실리지 않아, 2쪽에서 「첫 번째 거」를 1쪽 기준으로 센다.

// 지금 쪽 넘기기 목록 화면이 알려 준 「이번 쪽에 보이는 항목」. 한 번에 한 화면만.
// sessionStorage 에 두지 않는다. 새로고침하면 화면이 다시 알려 준다.
let visibleList = null; // { screen, ids: string[], items?: {no,type,id}[], page: number(0부터), pageCount: number } 왜(11/10): 백엔드 AIChatIn page 는 0부터

/** 목록 화면이 이번 쪽 항목을 알려 준다. ids 는 화면 위→아래 순서 */
export function setVisibleList({ screen, ids, items, page, pageCount }) {
  visibleList = {
    screen,
    ids: Array.isArray(ids) ? ids.map(String) : [],
    // 왜(11/16 FE-F09 AI 회신 4): 통합 검색(C-08)은 지금 쪽 항목의 전체 번호·분류도 보낸다 { no, type, id }
    items: Array.isArray(items) ? items.map((row) => ({ no: Number(row.no), type: String(row.type), id: String(row.id) })) : null,
    page,
    pageCount,
  };
}

/** 목록 화면이 사라질 때(언마운트·빈 목록·실패) 지운다. 다른 화면 값은 지우지 않는다 */
export function clearVisibleList(screen) {
  if (visibleList?.screen === screen) visibleList = null;
}

// 쪽 넘김이 있는 상세 화면. 항목 ID 없이 page·page_count 만 보낸다 (11/11)
export const DETAIL_PAGE_SCREENS = ['W-02'];
let detailPages = null; // { screen, page(0부터), pageCount }

export function setDetailPages({ screen, page, pageCount }) {
  detailPages = { screen, page, pageCount };
}

export function clearDetailPages(screen) {
  if (detailPages?.screen === screen) detailPages = null;
}

// 왜(11/17 A-04F): URL 은 A-04 인데, 등록 제안 중에는 AI 에만 A-04F 를 보낸다.
let aiScreenCode = null; // { screen: 'A-04', code: 'A-04F' }

/** 화면 안 상태로, AI 에 보내는 화면 코드만 바꾼다. */
export function setAiScreenCode(screen, code) {
  aiScreenCode = { screen, code };
}

/** 그 화면이 켜 둔 값만 지운다. 다른 화면 값은 지우지 않는다. */
export function clearAiScreenCode(screen) {
  if (aiScreenCode?.screen === screen) aiScreenCode = null;
}

// 공지 하나를 띄우는 화면 — AI notice_service.NOTICE_DETAIL_SCREENS 와 같은 목록
export const NOTICE_FOCUS_SCREENS = ['C-02', 'C-03', 'C-04', 'C-05'];
// 복지 사업 하나를 띄우는 화면
const WELFARE_FOCUS_SCREEN = 'W-02';
// 품앗이 모집 글 하나를 띄우는 화면 — 상세(E-07)·지원 확인(E-08)
// 왜(11/24 E-08 버튼 진입 재질문): 버튼으로 E-08 을 열면 AI 는 무엇을 물었는지 몰라 「뭐라고?」에 「먼저 메뉴를 골라 주세요」라고 했다.
//   어느 모집 글인지(help_request_id)를 보내야 AI(pumasi.py latest_apply_target 의 record_id)가 그 글로 확인 질문을 만들 수 있다.
//   HELP_ID_KEY 는 터치(카드 누름)와 말(pumasi_apply_confirm) 둘 다 화면에 띄운 글로 적으므로 화면과 어긋나지 않는다.
export const HELP_FOCUS_SCREENS = ['E-07', 'E-08'];

/** sessionStorage 값 읽기. 비었으면 null */
function stored(key) {
  try {
    const value = window.sessionStorage.getItem(key);
    return value == null || value === '' ? null : value;
  } catch {
    return null; // 저장소를 못 쓰는 환경이면 화면 코드만 보낸다
  }
}

/**
 * 지금 화면 코드와, 그 화면에 띄운 대상 ID.
 * 쪽 넘기기 목록이면 이번 쪽에 보이는 항목 ID 도 붙인다.
 * @returns {{ screen: string|null, focusRecordId: string|null, focusVersionNo: number|null, visibleIds: string[]|null, page: number|null, pageCount: number|null }}
 */
export function currentScreenContext(screen = getScreenFromUrl()) {
  const context = {
    // 왜(11/17 A-04F): 지금 URL 이 그 화면일 때만 바꾼다. 떠나고 지우는 걸 놓쳐도 다른 화면에 A-04F 가 붙지 않는다.
    screen: aiScreenCode && aiScreenCode.screen === screen ? aiScreenCode.code : (screen || null),
    focusRecordId: null,
    focusVersionNo: null,
    visibleIds: null,
    page: null,
    pageCount: null,
  };
  if (NOTICE_FOCUS_SCREENS.includes(screen)) {
    // 공지 상세는 공지 ID + 버전 — 「이거 읽어 줘」가 이 공지를 가리키게 한다
    context.focusRecordId = stored(NOTICE_ID_KEY);
    const version = Number(stored(NOTICE_VERSION_KEY));
    context.focusVersionNo = Number.isInteger(version) && version > 0 ? version : null;
  } else if (screen === WELFARE_FOCUS_SCREEN) {
    context.focusRecordId = stored(WELFARE_ID_KEY); // 복지 상세는 사업 ID
  } else if (HELP_FOCUS_SCREENS.includes(screen)) {
    context.focusRecordId = stored(HELP_ID_KEY); // 품앗이 상세·지원 확인은 모집 글 ID (버전은 보내지 않음 — AI 가 목록을 다시 받아 확인)
  }
  // 쪽 넘기기 목록이고, 등록된 화면과 지금 화면이 같고, 이번 쪽에 항목이 있을 때만.
  // 떠나기 전에 말이 들어와도 옛 목록을 보내지 않는다.
  const ids = visibleList?.ids;
  if (VISIBLE_LIST_SCREENS.includes(screen) && visibleList?.screen === screen && Array.isArray(ids) && ids.length > 0) {
    context.visibleIds = ids;
    context.page = visibleList.page;
    context.pageCount = visibleList.pageCount;
    if (visibleList.items?.length) context.visibleItems = visibleList.items; // 왜(11/16 FE-F09): 통합 검색일 때만 붙인다
  }
  // 왜(11/11): 복지 상세는 항목 목록이 없다. 지금 쪽만 알려야 AI 가 「다음 장으로」를 쪽 넘기기로 고른다.
  if (DETAIL_PAGE_SCREENS.includes(screen) && detailPages?.screen === screen) {
    context.page = detailPages.page;
    context.pageCount = detailPages.pageCount;
  }
  return context;
}
