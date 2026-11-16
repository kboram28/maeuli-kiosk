// 왜(11/16): W-03 → 복지 상세(W-02) → 뒤로 오면 같은 검색 목록이 다시 보여야 한다.
// 다음 턴 응답의 searched_ids 가 null 이어도 지우면 안 된다(공지 검색과 같음).
// 지우는 함수는 두지 않는다. 이용을 끝내면 resetKiosk 의 sessionStorage.clear() 가 함께 지운다.
import { WELFARE_SEARCH_KEY } from '../../kioskSession';
import { getWelfarePrograms } from '../../api/kiosk';

// 왜(11/16 FE-F09 8002): 10쪽(200건) 상한 때문에 200건 뒤의 검색 결과를 못 찾아 빼면서 화면 번호가 AI 번호와 어긋났다
//   (8002 「어르신」 AI 18건 → 화면 12건). AI(fetch_notice_list)처럼 다음 쪽이 없을 때까지 읽고,
//   같은 cursor 가 다시 오면 멈춘다. MAX_PAGES 는 서버가 끝없이 다음 쪽을 줄 때만 막는 안전장치(20건 × 100쪽 = 2,000건)
const MAX_PAGES = 100;

function uniqueIds(ids) {
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    const text = String(id);
    if (seen.has(text)) continue; // 왜(11/16): 같은 ID가 다시 나오면 첫 자리만 남긴다
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** 검색으로 읽어 준 복지 사업 ID를 순서대로 저장한다. 빈 배열도 「검색 0건」으로 저장한다. */
export function saveWelfareSearch({ ids, keywords } = {}) {
  if (!Array.isArray(ids)) return; // 왜(11/16): null 은 지난 검색을 지우지 않는다. 빈 배열만 0건으로 저장한다
  const list = uniqueIds(ids);
  const words = (Array.isArray(keywords) ? keywords : []).map(String); // 왜(11/16): 검색어가 없으면 빈 배열
  const payload = { ids: list, keywords: words, savedAt: Date.now() };
  window.sessionStorage.setItem(WELFARE_SEARCH_KEY, JSON.stringify(payload)); // 왜(11/16): 0건 화면이 「검색했는데 없음」을 알게 빈 배열도 덮어쓴다
}

/** 저장한 복지 검색 목록. 없거나 JSON 이 깨졌으면 null. */
export function readWelfareSearch() {
  try {
    const raw = window.sessionStorage.getItem(WELFARE_SEARCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.ids)) return null; // 왜(11/16): 모양이 아니면 없는 것과 같이 본다
    return parsed;
  } catch {
    return null; // 왜(11/16): JSON 이 깨졌으면 null
  }
}

/**
 * 검색 ID 순서대로 복지 사업을 찾는다.
 * 왜(11/16): AI 는 복지 사업 「전체」(fetch_all)에서 찾는다. W-01 은 첫 20건만 받아 그 밖 사업은 제목을 모른다.
 * 못 찾은 ID(내려간 사업)는 빼고, 남은 순서와 건수는 그대로 둔다.
 * @param {string[]} ids
 * @param {(q: object) => Promise<{ items?: object[], next_cursor?: string|null }>} [fetchPage]
 */
export async function loadWelfareByIds(ids, fetchPage = getWelfarePrograms) {
  const wanted = uniqueIds(ids);
  const found = new Map();
  let cursor;
  const seenCursors = new Set(); // 왜(11/16): 같은 쪽을 다시 주면 멈춘다 (AI seen_cursors 와 같은 규칙)
  for (let page = 0; page < MAX_PAGES && wanted.some((id) => !found.has(id)); page += 1) { // 왜(11/16): 요청한 ID를 다 찾을 때까지 — 다음 쪽이 없을 때까지
    const data = await fetchPage({ limit: 20, ...(cursor ? { cursor } : {}) }); // 왜(11/16): getWelfarePrograms 가 cursor 를 query 로 넘긴다. 한 번에 20건
    for (const item of data?.items || []) {
      if (item?.program_id != null) found.set(String(item.program_id), item);
    }
    if (wanted.every((id) => found.has(id))) break; // 왜(11/16): 찾는 ID를 다 채우면 다음 쪽을 부르지 않는다
    cursor = data?.next_cursor;
    if (!cursor) break; // 왜(11/16): 다음 쪽이 없으면 멈춘다
    if (seenCursors.has(String(cursor))) break; // 왜(11/16): 같은 cursor 가 다시 오면 끝없이 돌지 않게
    seenCursors.add(String(cursor));
  }
  return wanted.map((id) => found.get(id)).filter(Boolean); // 왜(11/16): 내려간 사업은 빼고, 읽어 준 순서는 그대로 둔다
}
