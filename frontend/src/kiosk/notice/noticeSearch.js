// 왜(11/10): C-08 → 공지 상세(C-02) → 뒤로 오면 같은 검색 목록이 다시 보여야 한다.
// 다음 턴 응답의 searched_ids 가 null 이어도 지우면 안 된다(AI 요청).
// 새 searched_ids 가 오면 덮어쓰고, 이용 종료 때 resetKiosk 의 sessionStorage.clear() 로 지워진다.
import { NOTICE_SEARCH_KEY } from '../../kioskSession';
import { getNotices } from '../../api/kiosk';

const MAX_PAGES = 10; // 왜(11/10): next_cursor 가 계속 와도 목록 조회가 무한히 돌지 않게 막는다

function uniqueIds(ids) {
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    const text = String(id);
    if (seen.has(text)) continue; // 왜(11/10): 같은 ID가 다시 나오면 첫 자리만 남긴다
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** 검색으로 읽어 준 공지 ID를 순서대로 저장한다. 빈 배열도 「검색 0건」으로 저장한다. */
export function saveNoticeSearch({ ids, keywords } = {}) {
  if (!Array.isArray(ids)) return; // 왜(11/10): null 은 지난 검색을 지우지 않는다. 빈 배열만 0건으로 저장한다
  const list = uniqueIds(ids);
  const words = (Array.isArray(keywords) ? keywords : []).map(String); // 왜(11/10): 검색어가 없으면 빈 배열
  const payload = { ids: list, keywords: words, savedAt: Date.now() };
  window.sessionStorage.setItem(NOTICE_SEARCH_KEY, JSON.stringify(payload)); // 왜(11/10): 0건 화면(S-04s0)이 「검색했는데 없음」을 알게 빈 배열도 덮어쓴다
}

/** 저장한 검색 목록. 없거나 JSON 이 깨졌으면 null. */
export function readNoticeSearch() {
  try {
    const raw = window.sessionStorage.getItem(NOTICE_SEARCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.ids)) return null; // 왜(11/10): 모양이 아니면 없는 것과 같이 본다
    return parsed;
  } catch {
    return null; // 왜(11/10): JSON 이 깨졌으면 null
  }
}

/**
 * 검색 ID 순서대로 공지를 찾는다. 화면 목록(최근 20건) 밖에 있는 공지도 쪽을 넘겨 찾는다.
 * 못 찾은 ID는 뺀다. 번호는 화면에 남은 공지의 visible_ids 로 맞춘다.
 * @param {string[]} ids
 * @param {(q: object) => Promise<{ items?: object[], next_cursor?: string|null }>} [fetchPage]
 */
export async function loadNoticesByIds(ids, fetchPage = getNotices) {
  const wanted = uniqueIds(ids);
  const found = new Map();
  let cursor;
  for (let page = 0; page < MAX_PAGES && wanted.some((id) => !found.has(id)); page += 1) { // 왜(11/10): 요청한 ID를 다 찾을 때까지, 최대 10쪽
    const data = await fetchPage({ limit: 20, ...(cursor ? { cursor } : {}) }); // 왜(11/10): AI는 게시 중 전체에서 찾고, 한 번에 20건씩 받는다
    for (const item of data?.items || []) {
      if (item?.notice_id != null) found.set(String(item.notice_id), item);
    }
    if (wanted.every((id) => found.has(id))) break; // 왜(11/10): 찾는 ID를 다 채우면 다음 쪽을 부르지 않는다
    cursor = data?.next_cursor;
    if (!cursor) break; // 왜(11/10): 다음 쪽이 없으면 멈춘다
  }
  return wanted.map((id) => found.get(id)).filter(Boolean); // 왜(11/10): 게시가 끝난 공지는 목록과 같이 빼고, 남은 순서는 그대로 둔다
}
