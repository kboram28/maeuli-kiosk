// 왜(11/16 FE-F09): 검색 결과(C-08·W-03)에서 상세를 열고 [뒤로] 오면 보던 쪽이 그대로 보여야 한다 (PM 8002 검수 항목).
//   화면이 다시 열리면 쪽 번호(state)가 0으로 돌아가므로, 쪽 번호를 세션에 적어 둔다.
//   같은 검색(savedAt 이 같음)일 때만 되살린다. 새 검색이 오면 savedAt 이 바뀌어 1쪽부터 보인다.
//   이용 종료 때는 resetKiosk 의 sessionStorage.clear() 로 같이 지워진다.
import { SEARCH_PAGE_KEY } from '../../kioskSession';

// 왜(11/16 FE-F09 (가)안): 줄 왼쪽 번호 동그라미(전체 번호 1·2·3… 쪽 넘겨도 이어짐 · Figma S-04u).
//   AI 가 아직 검색 결과에서 「첫 번째 거」를 「지금 쪽 맨 위」로 센다. 화면에만 전체 번호를 먼저 달면
//   2쪽에서 「4번」이라고 했을 때 AI 가 다른 항목을 열 수 있다.
//   AI 가 「N번 = 화면에 적힌 전체 번호」 규칙에 동의하면 true 로 바꾼다 (회신문 261116_FE→AI_FE-F09가안 요청 2).
//   11/16 AI 회신: 전체 번호 규칙은 **통합 검색(searched_items)에만** 적용 — 통합 검색 C-08 은 이 값과 상관없이 번호를 늘 보인다.
//   한 분류 검색(searched_ids · C-08 공지만 · W-03)은 AI 가 지금처럼 쪽 기준으로 세므로 계속 false.
export const SEARCH_ROW_NUMBERS = false;

/** 세션에 적어 둔 화면별 쪽 기록 전체. 없거나 깨졌으면 빈 객체 */
function readAll() {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(SEARCH_PAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {}; // 왜: JSON 이 깨졌으면 기록이 없는 것과 같이 1쪽부터
  }
}

/**
 * 지금 보는 쪽을 적는다.
 * @param {string} screen 'C-08' | 'W-03'
 * @param {number|null|undefined} savedAt 그 검색을 저장한 시각(saveNoticeSearch·saveWelfareSearch 의 savedAt)
 * @param {number} page 0부터
 */
export function saveSearchPage(screen, savedAt, page) {
  if (!screen || savedAt == null || !Number.isInteger(page) || page < 0) return; // 왜: 검색 저장이 없으면 되살릴 기준도 없다
  const all = readAll();
  all[screen] = { savedAt, page };
  try {
    window.sessionStorage.setItem(SEARCH_PAGE_KEY, JSON.stringify(all));
  } catch {
    // 왜: 저장소를 못 쓰는 환경이면 예전처럼 1쪽부터 보인다
  }
}

/**
 * 같은 검색이면 적어 둔 쪽, 아니면 0.
 * @returns {number} 0부터. 실제 쪽 수보다 크면 화면이 safePage 로 마지막 쪽에 맞춘다
 */
export function readSearchPage(screen, savedAt) {
  const saved = readAll()[screen];
  if (!saved || savedAt == null || saved.savedAt !== savedAt) return 0; // 왜: 다른 검색의 쪽을 쓰지 않는다
  return Number.isInteger(saved.page) && saved.page > 0 ? saved.page : 0;
}
