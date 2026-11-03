// src/admin/helpCache.js
// 목록에서 누른 행을 상세가 바로 그리도록 잠깐 맡겨 두는 곳.
// 새로고침하면 비고, 그때는 단건 조회로 다시 받는다.
// sessionStorage·localStorage 는 쓰지 않는다 — 지원자 이름이 들어 있어서 브라우저에 남기지 않는다.
const rows = new Map();

/** 목록(또는 단건 조회)에서 받은 모집을 id 로 찾아 두어, 상세가 같은 내용을 바로 그리게 한다. */
export const rememberHelpRows = (items) => items.forEach((row) => rows.set(row.help_request_id, row));

/** 맡아 둔 모집. 없으면 null (새로고침·주소 직접 입력). */
export const recallHelpRow = (id) => rows.get(id) ?? null;
