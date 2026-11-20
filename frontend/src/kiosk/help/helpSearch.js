// 품앗이 지원 후보 목록 — AI searched_help_ids (11/20 AI·Front 합의)
// 왜: 「풀 뽑는 거 갈게」에 맞는 모집이 여러 건이면 AI 는 그 건만 번호로 읽어 준다.
//     E-06 이 전체 목록을 보여 주면 「두 번째 거」가 소리와 화면에서 다른 모집을 가리킨다 → 후보만, 읽어 준 순서대로 보여 준다.
// 규칙(AI 요청 a·b · Front 제안 11/20):
//   - 새 searched_help_ids 가 오면 덮어쓴다. 빈 배열은 「찾았는데 0건」으로 저장한다.
//   - 다음 턴 응답에 값이 없으면(null·없음) 지우지 않는다.
//   - [전체 보기]·[날짜 고르기]를 누르거나, 함께하기(E-06~E-09) 밖으로 나가면 지운다. 이용 종료 때는 resetKiosk 가 함께 지운다.
import { HELP_SEARCH_KEY } from '../../kioskSession';

// 후보 목록을 유지하는 화면 — 목록·상세·확인·완료. 이 밖으로 가면 지운다(screenFlow.goToScreen)
export const HELP_SEARCH_SCREENS = ['E-06', 'E-07', 'E-08', 'E-09'];
// 이미 E-06 이면 화면을 다시 열지 않고 이 신호로 다시 읽게 한다
export const HELP_SEARCH_REFRESH = 'kiosk-help-search-refresh';

function uniqueIds(ids) {
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    if (id == null || id === '') continue;
    const text = String(id);
    if (seen.has(text)) continue; // 왜: 같은 ID가 두 번 오면 첫 자리(번호)만 남긴다
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** AI 가 읽어 준 순서 그대로 후보 ID를 저장한다. 배열이 아니면(null) 지난 값을 그대로 둔다. */
export function saveHelpSearch(ids) {
  if (!Array.isArray(ids)) return false;
  try {
    window.sessionStorage.setItem(HELP_SEARCH_KEY, JSON.stringify({ ids: uniqueIds(ids), savedAt: Date.now() }));
    return true;
  } catch {
    return false; // 저장소를 못 쓰면 전체 목록이 그대로 보인다
  }
}

/** 저장한 후보 목록 { ids, savedAt }. 없거나 깨졌으면 null(= 전체 목록). */
export function readHelpSearch() {
  try {
    const raw = window.sessionStorage.getItem(HELP_SEARCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.ids) ? parsed : null;
  } catch {
    return null;
  }
}

/** 후보 목록을 지운다(전체 보기·날짜 고르기·함께하기 밖으로 이동). */
export function clearHelpSearch() {
  try {
    window.sessionStorage.removeItem(HELP_SEARCH_KEY);
  } catch {
    // 지우지 못해도 다음 저장이 덮어쓴다
  }
}

/**
 * 후보 ID 순서대로 모집을 고른다. 이미 받은 목록(items)에 없으면 extra(하나씩 조회한 것)에서 찾고, 둘 다 없으면 뺀다.
 * 왜: E-06 목록은 처음 20건만 받는다. 후보가 그 밖에 있어도 읽어 준 순서와 건수가 화면과 같아야 한다.
 */
export function orderByIds(ids, items, extra = {}) {
  const byId = new Map((items || []).map((item) => [String(item.help_request_id), item]));
  return uniqueIds(ids).map((id) => byId.get(id) || extra[id]).filter(Boolean);
}

/** 후보가 모두 같은 할 일이면 그 이름(「풀 뽑기」), 아니면 null. 목록 제목에 쓴다(AI 가 따로 보내지 않아도 된다). */
export function sameTask(list) {
  const tasks = new Set((list || []).map((item) => String(item?.task || '').trim()).filter(Boolean));
  return tasks.size === 1 ? [...tasks][0] : null;
}
