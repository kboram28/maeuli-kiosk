// 왜(11/10): C-08 → 공지 상세(C-02) → 뒤로 오면 같은 검색 목록이 다시 보여야 한다.
// 다음 턴 응답의 searched_ids 가 null 이어도 지우면 안 된다(AI 요청).
// 새 searched_ids 가 오면 덮어쓰고, 이용 종료 때 resetKiosk 의 sessionStorage.clear() 로 지워진다.
import { NOTICE_SEARCH_KEY } from '../../kioskSession';
import { getNotices } from '../../api/kiosk';
import { loadWelfareByIds } from '../welfare/welfareSearch';

// 왜(11/16 FE-F09 8002): 10쪽(200건) 상한 때문에 200건 뒤의 검색 결과를 못 찾아 빼면서 화면 번호가 AI 번호와 어긋났다
//   (8002 「어르신」 AI 18건 → 화면 12건). AI(fetch_notice_list)처럼 다음 쪽이 없을 때까지 읽고,
//   같은 cursor 가 다시 오면 멈춘다. MAX_PAGES 는 서버가 끝없이 다음 쪽을 줄 때만 막는 안전장치(20건 × 100쪽 = 2,000건)
const MAX_PAGES = 100;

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
  const seenCursors = new Set(); // 왜(11/16): 같은 쪽을 다시 주면 멈춘다 (AI seen_cursors 와 같은 규칙)
  for (let page = 0; page < MAX_PAGES && wanted.some((id) => !found.has(id)); page += 1) { // 왜(11/10): 요청한 ID를 다 찾을 때까지 — 다음 쪽이 없을 때까지
    const data = await fetchPage({ limit: 20, ...(cursor ? { cursor } : {}) }); // 왜(11/10): AI는 게시 중 전체에서 찾고, 한 번에 20건씩 받는다
    for (const item of data?.items || []) {
      if (item?.notice_id != null) found.set(String(item.notice_id), item);
    }
    if (wanted.every((id) => found.has(id))) break; // 왜(11/10): 찾는 ID를 다 채우면 다음 쪽을 부르지 않는다
    cursor = data?.next_cursor;
    if (!cursor) break; // 왜(11/10): 다음 쪽이 없으면 멈춘다
    if (seenCursors.has(String(cursor))) break; // 왜(11/16): 같은 cursor 가 다시 오면 끝없이 돌지 않게
    seenCursors.add(String(cursor));
  }
  return wanted.map((id) => found.get(id)).filter(Boolean); // 왜(11/10): 게시가 끝난 공지는 목록과 같이 빼고, 남은 순서는 그대로 둔다
}

// ═══ 11/16 FE-F09 (가)안 — 세 분류 통합 검색 결과(AI OPEN_NEWS_SEARCH_RESULT · searched_items) ═══
// AI 회신(11/16, 커밋 0696d1a): searched_items: [{ type, id }] · 배열 순서(지자체 → 마을이장 → 복지)가 곧 화면 번호.
//   0건이면 [] · 이때 searched_ids 는 null · searched_keywords 는 함께 온다.

/** AI 가 보내는 분류 값 → 화면 분류 제목 */
export const NEWS_TYPE_LABEL = {
  LOCAL_GOV: '지자체 공지',
  VILLAGE_HEAD: '마을이장 공지',
  WELFARE: '복지 소식',
};

/** 통합 검색 결과를 저장한다. 공지 검색과 같은 칸(NOTICE_SEARCH_KEY)에 items 를 더해 둔다 — C-08 이 같은 화면이라서 */
export function saveNewsSearch({ items, keywords } = {}) {
  if (!Array.isArray(items)) return; // 왜: null 이면 지난 검색을 그대로 둔다
  const seen = new Set();
  const list = [];
  for (const raw of items) {
    const type = String(raw?.type || '');
    const id = raw?.id == null ? '' : String(raw.id);
    if (!NEWS_TYPE_LABEL[type] || !id) continue; // 왜: 모르는 분류·빈 ID 는 번호를 매기지 않는다
    const key = `${type}:${id}`;
    if (seen.has(key)) continue; // 왜: 같은 항목이 두 번 오면 첫 자리만
    seen.add(key);
    list.push({ type, id });
  }
  const words = (Array.isArray(keywords) ? keywords : []).map(String);
  const payload = { ids: list.map((item) => item.id), items: list, keywords: words, savedAt: Date.now() };
  window.sessionStorage.setItem(NOTICE_SEARCH_KEY, JSON.stringify(payload)); // 왜: 빈 배열도 「검색 0건」으로 덮어쓴다
}

/**
 * 통합 검색 항목을 공지·복지 API 에서 찾아 저장 순서 그대로 돌려준다.
 * 못 찾은 항목(게시 끝·내려간 사업)은 빼고 남은 순서로 번호를 매긴다 — AI 도 화면 번호(visible_items.no)를 따른다.
 * @returns {Promise<{ type: string, id: string, item: object }[]>}
 */
export async function loadNewsByItems(items, { fetchNotices = getNotices, fetchWelfare } = {}) {
  const list = Array.isArray(items) ? items : [];
  const noticeIds = list.filter((row) => row.type !== 'WELFARE').map((row) => row.id);
  const welfareIds = list.filter((row) => row.type === 'WELFARE').map((row) => row.id);
  const [notices, programs] = await Promise.all([
    noticeIds.length ? loadNoticesByIds(noticeIds, fetchNotices) : [],
    welfareIds.length ? (fetchWelfare ? loadWelfareByIds(welfareIds, fetchWelfare) : loadWelfareByIds(welfareIds)) : [],
  ]);
  const noticeById = new Map(notices.map((item) => [String(item.notice_id), item]));
  const programById = new Map(programs.map((item) => [String(item.program_id), item]));
  return list
    .map((row) => ({ ...row, item: row.type === 'WELFARE' ? programById.get(row.id) : noticeById.get(row.id) }))
    .filter((row) => row.item);
}
