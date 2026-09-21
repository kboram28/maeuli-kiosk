// src/api/kiosk.js
// ─────────────────────────────────────────────────────────────────────────────
// 키오스크가 부르는 API — BE API 명세서 v14 · MVP API 17개 + 대기 화면
// 함수 하나에 API 하나. 주석 첫 줄에 MVP 번호와 본문 API ID를 같이 적는다.
//
// ★ MVP 범위 (v14 M4장)
//   · SES-02(대화) · SES-03(TTS) · SES-04(정보판)는 MVP 목록에 없다 → 최종
//   · 장바구니 API(MKT-16·17·18)도 MVP에 없다 → 장바구니는 프론트 상태이고
//     MVP-12에 items[]를 통째로 보낸다
//   · MVP-05(공지 재생 기록)는 읽어 주기가 최종으로 가서 부르지 않는다
// ★ 세션 토큰은 client.js가 자동으로 붙인다 — 함수마다 넘기지 않는다.
// ─────────────────────────────────────────────────────────────────────────────
import { api, setSessionToken, clearSessionToken } from './client';

// ═══ 세션 ════════════════════════════════════════════════════════════════════

/**
 * 대기 화면 정보 — API-SES-06 · 화면 SC-16 (01·02·03 대기 슬라이드)
 * 세션 토큰 없이 단말 키만으로 부른다. 개인 정보는 하나도 담기지 않는다.
 * ⚠ MVP API 18개 목록에는 없다. 대기 화면이 필요로 해서 쓰는 중이고 백엔드 확인이 필요하다.
 */
export const getIdlePanel = () => api('/api/idle-panel', { noAuth: true });

/**
 * MVP-00 세션 시작 — API-SES-01 · SC-16 → SC-01
 * MVP는 화면 터치로 시작하므로 trigger는 'touch' 고정.
 * ★ village_id는 보내지 않는다 (v14 MVP-00 요청은 trigger뿐).
 *   서버가 X-Kiosk-Key(단말 키)로 마을을 정한다. 등록되지 않은 값을 보내면 400 VALIDATION_FAILED.
 *   — 2026-09-21 백엔드 확인
 * @param {{ applyToken?: boolean }} [opt]
 *   applyToken=false 이면 메모리 토큰을 당장 넣지 않는다.
 *   StrictMode 이중 mount 때 먼저 끝난(이미 unmount 된) 응답이 최신 토큰을 덮어쓰는 사고를 막기 위함.
 *   호출하는 화면이 살아 있을 때만 setSessionToken 을 부르면 된다.
 */
export async function startSession({ applyToken = true } = {}) {
  const res = await api('/api/sessions', {
    method: 'POST', noAuth: true,
    body: { trigger: 'touch' },
  });
  if (applyToken) setSessionToken(res.session_token);
  return res;   // { session_id, session_token, started_at, identity_status, input_mode, is_new_session }
}

/**
 * MVP-01 본인 확인 — API-ACC-03 · 화면 06 생년월일 + 07 비밀번호 4자리
 * @param {string} sessionId
 * @param {{birthDate:string, pin:string}} p  birthDate 반드시 'YYYY-MM-DD' · pin 은 숫자 4자리 문자열(Number 금지)
 * 실패하면 ApiError:
 *   VALIDATION_FAILED(fieldErrors) · IDENTITY_FAILED(details.remaining_attempts) ·
 *   IDENTITY_LOCKED(details.lock_level) · SESSION_INVALID
 */
export const verifyIdentity = (sessionId, { birthDate, pin }) =>
  api(`/api/sessions/${sessionId}/identity/verification`, {
    method: 'POST', body: { birth_date: birthDate, pin },
  });
  // → { identity_status:'verified', identity_method:'PIN', member{member_id,display_name,village_name}, personal_access, sentences }

/**
 * MVP-02 종료 — API-SES-05 · 화면 26 이용 종료 확인
 * MVP는 종료 버튼이라 end_reason은 'button'.
 * confirmed는 저장 안 된 것이 있을 때 재확인 결과(화면 27 이탈 경고).
 */
export async function endSession(sessionId, { confirmed = true } = {}) {
  const res = await api(`/api/sessions/${sessionId}/end`, {
    method: 'POST', body: { end_reason: 'button', confirmed },
  });
  clearSessionToken();          // 다음 사람에게 앞사람 세션이 넘어가면 안 된다
  return res;                   // { saved_items[], unsaved_drafts[], sentences[], status:'END' }
}

// ═══ 공지 (마을 소식) ════════════════════════════════════════════════════════

/**
 * MVP-03 공지 목록 — API-NTC-01 · 화면 04 공지 목록
 * @param {{category?:'BUS'|'WELFARE'|'NOTICE'|'LOCAL', date?:string, limit?:number, cursor?:string}} q
 * 키오스크는 limit 기본 5 — 카드 5장 + [다음]
 */
export const getNotices = (q = {}) =>
  api('/api/notices', { query: { limit: 5, ...q } });
  // → { items[{notice_id, version_no, category{code,label}, title, publish_start, as_of}], next_cursor, is_empty }

/**
 * MVP-04 공지 내용 — API-NTC-02 · 화면 05 공지 상세
 * versionNo는 목록에서 받은 값을 그대로 넘긴다 (목록과 상세가 같은 버전을 가리켜야 한다).
 * fields의 값이 'not_stated'면 화면에 「안내 없음」으로 그린다 — 지어내지 않는다.
 */
export const getNotice = (noticeId, { versionNo }) =>
  api(`/api/notices/${noticeId}`, { query: { version_no: versionNo } });
  // → { category, title, easy_description, original_text, provider_org, as_of,
  //     fields{...}, version_no, latest_version_no, changed }

/**
 * MVP-05 공지 읽기 기록 — API-NTC-03
 * ★ MVP에서는 부르지 않는다. 읽어 주기(TTS)가 최종으로 갔기 때문에 기록할 재생이 없다.
 *   최종에 읽어 주기를 붙일 때 다시 쓴다. 백엔드에도 통보해 둔 항목이다.
 */
export const recordPlayback = (noticeId, { versionNo, event, sentenceIndex }) =>
  api(`/api/notices/${noticeId}/playback-events`, {
    method: 'POST',
    body: { version_no: versionNo, event, sentence_index: sentenceIndex },
  });

/**
 * MVP-06 공지 추가 질문 — API-NTC-04 · 화면 05 공지 상세
 * topic은 when·where·preparation·how_to_apply·eligibility 중 하나(버튼), 또는 questionText.
 * result_type이 'no_answer'면 답을 지어내지 말고 문의처를 보여준다.
 */
export const askNotice = (noticeId, { versionNo, topic, questionText }) =>
  api(`/api/notices/${noticeId}/questions`, {
    method: 'POST',
    body: { version_no: versionNo, ...(topic ? { topic } : { question_text: questionText }) },
  });
  // → { result_type:'answered'|'no_answer', answer_sentences[], evidence{}, contact_method, admin_connect_option }

// ═══ 품앗이 ══════════════════════════════════════════════════════════════════

/**
 * MVP-07 품앗이 모집 목록 — API-HLP-03 · 화면 09 품앗이 홈 · 14 함께하기 목록
 * includeFull 기본 false — 지원할 수 있는 모집만 보여준다.
 * 본인 확인 후에는 나를 도와준 분의 모집이 맨 위로 오고 help_balance가 함께 온다.
 */
export const getHelpRequests = (q = {}) =>
  api('/api/help-requests', { query: { limit: 5, include_full: false, ...q } });
  // → { personalized, items[{help_request_id, request_version, work_date, time_slot{code,label}, ...}],
  //     help_balance?{received,given,to_give}, next_cursor, is_empty }

/**
 * MVP-08 품앗이 모집 내용 — 화면 15 함께하기 상세
 * place_detail(세부 위치)은 본인 확인한 사람에게만 온다.
 */
export const getHelpRequest = (requestId) =>
  api(`/api/help-requests/${requestId}`);
  // → { ..., headcount, applied_count, remaining_count, apply_deadline_at, status{code,label} }

/**
 * MVP-09 품앗이 지원 — 미리보기 — API-HLP-05 mode=preview · 화면 16 지원 최종 확인
 * 저장하지 않고 확인 문구와 검사 결과만 받는다.
 * checks.slot_duplicate가 true면 conflict{existing,new} 두 건을 함께 보여주고 고르게 한다.
 * ⚠ E-21 — conflict.existing에 application_id가 없다(백엔드 회신 대기).
 *   그때까지는 getMyHelpApplications()로 help_request_id를 맞춰 찾는다.
 */
export const previewHelpApplication = (requestId, { requestVersion }) =>
  api(`/api/help-requests/${requestId}/applications`, {
    method: 'POST', body: { mode: 'preview', request_version: requestVersion },
  });

/**
 * MVP-09 품앗이 지원 — 확정 — API-HLP-05 mode=submit · 화면 17 지원 완료
 * @param {string} [p.replaceApplicationId] 같은 날 같은 시간대에 이미 지원한 것을 이쪽으로 바꿀 때
 * ★ 요청은 replace_application_id, 응답은 replaced_application_id — 이름이 다르다(v14 1.7장).
 */
export const submitHelpApplication = (requestId, { requestVersion, replaceApplicationId, note }) =>
  api(`/api/help-requests/${requestId}/applications`, {
    method: 'POST',
    body: {
      mode: 'submit', request_version: requestVersion, confirmed: true,
      ...(replaceApplicationId && { replace_application_id: replaceApplicationId }),
      ...(note && { note }),
    },
  });
  // → { application_id, status{code:'APPLIED'}, replaced_application_id?, request{applied_count,headcount,status} }

/**
 * MVP-10 내 지원 내역 — 화면 18 내 품앗이
 * 저장 실패 복구 때 「정말 안 들어갔는지」 확인하는 데도 쓴다.
 */
export const getMyHelpApplications = (q = {}) =>
  api('/api/me/help-applications', { query: { limit: 5, ...q } });
  // → { items[{application_id, help_request_id, task, work_date, time_slot, place, status, applied_at}], is_empty }

/**
 * MVP-14 지원 취소 — API-HLP-07 · 화면 18 내 품앗이
 * 마감 전에는 바로 취소된다. 마감 뒤에는 HELP_DEADLINE_PASSED(next_action: connect_operator).
 */
export const cancelHelpApplication = (applicationId, { reason } = {}) =>
  api(`/api/help-applications/${applicationId}/cancellations`, {
    method: 'POST', body: { confirmed: true, ...(reason && { reason }) },
  });
  // → { status{code:'CANCELLED'}, request{applied_count,headcount,status} }

/**
 * MVP-15 품앗이 모집 등록 — 화면 10·11 모집 신청 → 12 최종 확인 → 13 완료
 * ★ MVP는 초안(draft)을 쓰지 않는다 — 화면에서 모은 값을 한 번에 보낸다.
 * timeSlot은 'MORNING'|'AFTERNOON'|'ALL_DAY' 셋 중 하나(시각을 받지 않는다).
 * workDate는 내일 이후여야 한다(하루 전 마감).
 */
export const createHelpRequest = (p) =>
  api('/api/help-requests', {
    method: 'POST',
    body: {
      task: p.task, task_type: p.taskType ?? 'ETC',
      work_date: p.workDate, time_slot: p.timeSlot,
      place: p.place, ...(p.placeDetail && { place_detail: p.placeDetail }),
      headcount: p.headcount,
      equipment: p.equipment || '없음',
      ...(p.otherNotes && { other_notes: p.otherNotes }),
      confirmed: true,
    },
  });
  // → { help_request_id, status{code:'RECRUITING'}, apply_deadline_at }

/**
 * MVP-16 품앗이 결과 보고 — API-HLP-12 · 화면 18 내 품앗이(요청자)
 * results는 APPLIED 상태 지원 전부를 담아야 한다 — 빠지면 VALIDATION_FAILED.
 * @param {{application_id:string, attended:boolean}[]} results
 */
export const reportHelpCompletion = (requestId, { results }) =>
  api(`/api/help-requests/${requestId}/completion`, {
    method: 'POST', body: { results, confirmed: true },
  });
  // → { status{code:'COMPLETED'}, attended_count, no_show_count }

// ═══ 공동구매 (마트) ═════════════════════════════════════════════════════════

/**
 * MVP-11 마트 방문 일정·상품 목록 — API-MKT-01 · 화면 19 상품 카탈로그
 * ★ expected_unit_price가 null인 상품이 있다 — 목록에 없는 물건이라 단가를 뽑을 수 없다.
 *   화면에는 0원이 아니라 「가격 미정」으로 그린다.
 */
export const getMarketVisits = (q = {}) =>
  api('/api/market/visits', { query: { limit: 5, ...q } });
  // → { visits[{visit_id, mart_name, visit_date, arrival_time_text, order_deadline_at, status}],
  //     products[{product_id, product_name, spec_*, expected_unit_price, expected_price_as_of, is_virtual}] }

/**
 * ★ 중복 방지 키를 만든다 (MVP-12 request_key).
 * 주문 화면에 들어갈 때 딱 한 번 부르고, 성공할 때까지 같은 값을 쓴다.
 * 재시도마다 새로 만들면 주문이 두 번 들어간다 — 이 흐름에서 가장 중요한 규칙.
 */
export const newRequestKey = () =>
  (crypto.randomUUID?.() ?? `rk-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * MVP-12 주문 신청 — API-MKT-04 · 화면 22 신청 최종 확인 → 23 완료
 * ★ MVP에는 장바구니 API가 없다. 화면이 들고 있던 items를 통째로 보낸다.
 * @param {{productId:string, quantity:number}[]} items
 * @param {string} requestKey  newRequestKey()로 만들어 화면이 보관하고 있던 값
 */
export const submitMarketRequest = ({ visitId, items, requestKey }) =>
  api('/api/market/requests', {
    method: 'POST',
    body: {
      visit_id: visitId,
      items: items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
      confirmed: true,
      request_key: requestKey,
    },
  });
  // → { market_request_id, visit{}, items[{...expected_unit_price, expected_amount}],
  //     expected_total{amount, label:'예상 가격', excluded_item_count}, requested_at }

/**
 * MVP-13 내 주문 내역 — API-MKT-05 · 화면 24 내 공동구매 신청내역
 * 저장 실패 복구 때 「정말 안 들어갔는지」 확인하는 데도 쓴다.
 */
export const getMyMarketRequests = (q = {}) =>
  api('/api/me/market-requests', { query: q });
  // → { requests[{market_request_id, visit_date, items[], expected_total{}}], is_empty }

// ═══ 복지 정보 ═══════════════════════════════════════════════════════════════

/** MVP-17 복지 정보 목록 */
export const getWelfarePrograms = (q = {}) =>
  api('/api/welfare-programs', { query: { limit: 5, ...q } });

/** MVP-17 복지 정보 내용 */
export const getWelfareProgram = (programId) =>
  api(`/api/welfare-programs/${programId}`);
