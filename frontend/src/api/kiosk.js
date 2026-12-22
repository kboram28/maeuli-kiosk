// src/api/kiosk.js
// ─────────────────────────────────────────────────────────────────────────────
// 키오스크가 부르는 API — BE API 명세서 v14 · MVP API 17개 + 대기 화면
// 함수 하나에 API 하나. 주석 첫 줄에 MVP 번호와 본문 API ID를 같이 적는다.
//
// ★ MVP 범위 (v14 M4장)
//   · SES-02(대화) · SES-03(TTS) · SES-04(정보판)는 MVP 목록에 없다 → 최종
//   · 상품은 GET /api/market/products. 주문은 장바구니에 담은 뒤 cart_id 로 확정한다.
//   · MVP-05 재생 기록은 공지 상세의 읽어 주기에서 부른다
// ★ 세션 토큰은 client.js가 자동으로 붙인다 — 함수마다 넘기지 않는다.
// ─────────────────────────────────────────────────────────────────────────────
import { api, setSessionToken } from './client';
import { isValidEmbedding } from '../kiosk/face/faceConfig';
import { takeFaceProof, takeFaceTiming } from '../kiosk/face/cameraClient';  // [백엔드 수정] 261222 — 보안 점검 B: 서명

// ═══ 세션 ════════════════════════════════════════════════════════════════════

/**
 * 대기 화면 정보 — API-SES-06 · 화면 SC-16 (01·02·03 대기 슬라이드)
 * 세션 토큰 없이 단말 키만으로 부른다. 개인 정보는 하나도 담기지 않는다.
 * ⚠ MVP API 18개 목록에는 없다. 대기 화면이 필요로 해서 쓰는 중이고 백엔드 확인이 필요하다.
 */
export const getIdlePanel = () => api('/api/idle-panel', { noAuth: true });

/**
 * MVP-00 세션 시작 — API-SES-01 · SC-16 → SC-01
 * trigger 기본은 'touch'. 사람 앉음으로 열 때만 'seat_detected' 를 넘긴다.
 * ★ village_id는 보내지 않는다 (v14 MVP-00 요청은 trigger뿐).
 *   서버가 X-Kiosk-Key(단말 키)로 마을을 정한다. 등록되지 않은 값을 보내면 400 VALIDATION_FAILED.
 *   — 2026-09-21 백엔드 확인
 * @param {{ applyToken?: boolean, trigger?: string }} [opt]
 *   applyToken=false 이면 메모리 토큰을 당장 넣지 않는다.
 *   StrictMode 이중 mount 때 먼저 끝난(이미 unmount 된) 응답이 최신 토큰을 덮어쓰는 사고를 막기 위함.
 *   호출하는 화면이 살아 있을 때만 setSessionToken 을 부르면 된다.
 */
export async function startSession({ applyToken = true, trigger = 'touch' } = {}) {
  const res = await api('/api/sessions', {
    method: 'POST', noAuth: true,
    body: { trigger },
  });
  if (applyToken) setSessionToken(res.session_token);
  return res;   // { session_id, session_token, started_at, identity_status, input_mode, is_new_session }
}

/**
 * MVP-01 본인 확인 — API-ACC-03 · 화면 S-06p 전화번호 + S-07 비밀번호 4자리
 * @param {string} sessionId
 * @param {{phone:string, pin:string}} p  phone 은 숫자 11자리 '01011112222' · pin 은 숫자 4자리 문자열(Number 금지)
 * 실패하면 ApiError:
 *   VALIDATION_FAILED(fieldErrors) · IDENTITY_FAILED(details.remaining_attempts) ·
 *   IDENTITY_LOCKED(details.lock_level) · SESSION_INVALID
 */
export const verifyIdentity = (sessionId, { phone, pin }) =>
  api(`/api/sessions/${sessionId}/identity/verification`, {
    method: 'POST', body: { phone, pin },
  });
  // → { identity_status:'verified', identity_method:'PIN', face_registered, member{member_id,display_name,village_name}, personal_access, sentences }

// 512개가 아니면 서버로 보내지 않는다. 화면은 이 오류를 카메라 오류로 본다.
function assertEmbedding(embedding) {
  if (!isValidEmbedding(embedding)) throw new Error('FACE_EMBEDDING_INVALID');
}

/**
 * 회원가입(키오스크 셀프 등록) — POST /api/sessions/{id}/member-registration  (BE 244ce88 · 10/20 · 10/21 BE 회신·실서버 openapi 확인)
 * 화면 S-36(이름·생년월일) → S-37(성별·연락처) → S-38(비밀번호) 끝의 [회원가입 완료]에서 한 번 부른다.
 * ★ 세션 시작(POST /api/sessions)을 먼저 불러야 한다 — 비회원 세션이면 된다. 마을은 서버가 세션 토큰으로 정한다(보내지 않음).
 * ★ 가입이 끝나면 그 세션이 바로 본인확인(verified)된다 — 응답 identity_status:'verified'. 다시 verifyIdentity 를 부르지 않는다. (BE 10/21)
 * ★ Idempotency-Key 를 받는다(BE 10/21 추가) — 화면에 들어올 때 newRequestKey() 로 한 번 만들고,
 *   같은 가입 시도(다시 보내기 · P-19 confirmed 재전송 포함)에는 같은 키를 쓴다. 두 번 눌러도 한 번만 저장된다.
 *   ⚠ 같은 키로 「다른 내용」(예: confirmed:false → true)을 보내면 서버가 409 IDEMPOTENCY_KEY_REUSED 를 줄 수 있다 →
 *     P-19 재전송은 confirmedKey 처럼 「새 키」로 보낸다 (아래 signupRules.js 설명 참고).
 * @param {string} sessionId
 * @param {{ name:string, birthDate:string, pin:string, phone:string, gender?:string|null, confirmed?:boolean, idempotencyKey?:string }} p
 *   birthDate 'YYYY-MM-DD' · pin 숫자 4자리 '문자열'(Number 금지 — 0으로 시작하는 번호가 깨짐)
 *   phone 필수(숫자 11자리) · gender 선택. 서버는 형식을 안 본다(BE 10/21) → 값 형식은 kiosk/signup/signupRules.js 한 곳에서 정한다.
 *   confirmed 는 P-19 [네, 가입할게요] 때만 true.
 * 실패하면 ApiError:
 *   409 DUPLICATE_REQUEST (같은 마을·이름·생년월일 · details.existing_id) → P-19 → confirmed:true 로 다시
 *   422 PIN_NOT_ALLOWED  (0000 · 같은 숫자 4개 · 1234 · 4321 · 1212 · 0123 · 같은 마을·생년월일 회원과 번호 겹침) → S-38p
 *   400 VALIDATION_FAILED (fieldErrors: pin · birth_date 형식) · 401 SESSION_INVALID (전역 P-01)
 */
export const registerMember = (sessionId, { name, birthDate, pin, gender = null, phone, confirmed = false, idempotencyKey }) =>
  api(`/api/sessions/${sessionId}/member-registration`, {
    method: 'POST',
    // 두 번 눌림·다시 보내기 대비 — 키가 없으면 헤더를 안 붙인다(서버는 키 없이도 받음)
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: {
      name,                        // 이름 — 서버가 암호화 저장. 앞뒤 공백은 화면에서 지운 뒤 넘긴다
      birth_date: birthDate,       // BE 필드는 snake_case 그대로
      pin,
      gender,                      // 선택 — 'F'│'M'│null (프론트가 정함 · BE 10/21 「규칙 없음, 프론트가 정해도 됨」)
      phone,                       // 필수 — '01012345678' (프론트가 정함 · 서버는 형식 검사 없음)
      confirmed,                   // 같은 사람 확인 뒤에만 true
    },
  });
  // → 201 { member_id, registration_status:'REGISTERED', identity_status:'verified', sentences:[…최종 결과 문장] }
  //   성공하면 kiosk/signup/signupRules.js applyRegistered() 로 회원 이름·확인 방법을 남기고 회원 홈으로 간다.

/**
 * 얼굴로 본인 확인 — POST /api/sessions/{id}/identity/verification/face  (BE 10/12 e07787d)
 * 성공 응답은 PIN(verifyIdentity)과 같은 모양이고 identity_method 만 'FACE'.
 * 최상위에 face_registered 가 있다. 얼굴 확인 성공은 항상 true.
 * 실패: 401 IDENTITY_FAILED + details.fallback_reason='FACE_FAILED' → PIN 화면으로
 *       409 ALREADY_VERIFIED → 이미 확인됨(성공처럼 처리) · SESSION_INVALID
 * 얼굴 대조에는 PIN 의 단계별 잠금이 없다(BE 커밋 메시지).
 */
export const verifyIdentityFace = (sessionId, embedding) => {
  assertEmbedding(embedding);
  // [AI 수정] 261105 (임시: 시간 측정 후 제거) 카메라 촬영 시간을 api 로그(docker)에 찍으려고 헤더로 같이 보낸다
  const faceTiming = takeFaceTiming();
  const proof = takeFaceProof();  // [백엔드 추가] 261222 — 보안 점검 B: 카메라 서명을 그대로 넘긴다
  return api(`/api/sessions/${sessionId}/identity/verification/face`, {
    method: 'POST', body: proof ? { embedding, proof } : { embedding },
    headers: faceTiming ? { 'X-Face-Timing': JSON.stringify(faceTiming) } : undefined,
  });
};

/**
 * 얼굴 등록 — POST /api/sessions/{id}/identity/face-registration  (PIN 으로 확인 끝난 세션에서만)
 * 응답 { registered: true }. 서버는 덮어쓰기라 같은 값을 다시 보내도 안전하다.
 * 실패: 401 IDENTITY_REQUIRED(본인 확인 전) · 400 CONSENT_REQUIRED(동의 없음)
 * 403 PIN_REQUIRED — 얼굴로 들어온 세션. 서버가 Redis identity_method 로 막는다(BE 10/14)
 * 동의 시각은 서버가 member.face_consent_at 에 저장하고, 삭제하면 비운다. 프론트는 그 시각을 보내지 않는다.
 */
export const registerFace = (sessionId, { embedding, consent }) => {
  assertEmbedding(embedding);
  const proof = takeFaceProof();  // [백엔드 추가] 261222 — 보안 점검 B: 카메라 서명을 그대로 넘긴다
  return api(`/api/sessions/${sessionId}/identity/face-registration`, {
    method: 'POST', body: proof ? { embedding, consent, proof } : { embedding, consent },
  });
};

/**
 * 얼굴 지우기(동의 철회) — DELETE /api/sessions/{id}/identity/face-registration (BE 8b42aa0)
 * 본인 확인이 끝난 세션에서만. 성공 200 { registered: false } · 본인 확인 전이면 401 IDENTITY_REQUIRED.
 * 403 PIN_REQUIRED — 얼굴로 들어온 세션. 서버가 Redis identity_method 로 막는다(BE 10/14)
 * 동의 시각은 서버가 member.face_consent_at 에 저장하고, 지우면 비운다. 프론트는 그 시각을 보내지 않는다.
 */
export const deleteFaceRegistration = (sessionId) =>
  api(`/api/sessions/${sessionId}/identity/face-registration`, { method: 'DELETE' });

/**
 * MVP-02 종료 — API-SES-05 · 화면 26 이용 종료 확인
 * 버튼을 누르면 end_reason은 'button'. 90초 무응답 경고 뒤 20초가 지나면 'no_touch'.
 * 카메라 앞을 비운 채 10초가 지나면 'leave'. 서버 명세에 leave 가 있는지는 BE 확인이 필요하다.
 * confirmed는 저장 안 된 것이 있을 때 재확인 결과(화면 27 이탈 경고). 자리 비움은 묻지 않으므로 true.
 */
export async function endSession(sessionId, { confirmed = false, reason = 'button' } = {}) {
  // confirmed 는 저장 안 된 내용을 버리겠다고 한 뒤에만 true 로 보낸다.
  // 토큰은 여기서 지우지 않는다. 인사 소리를 읽은 뒤 resetKiosk 가 지운다.
  const res = await api(`/api/sessions/${sessionId}/end`, {
    method: 'POST',
    body: {
      end_reason: reason,
      ...(confirmed ? { confirmed: true } : {}),
    },
  });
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
 * event는 start · complete · stop · fail. fail일 때만 error_code를 붙인다.
 * 응답 stop_required가 참이면 읽는 쪽에서 소리를 끊고 공지 변경 안내를 연다.
 */
export const recordPlayback = (noticeId, { versionNo, event, sentenceIndex, errorCode }) =>
  api(`/api/notices/${noticeId}/playback-events`, {
    method: 'POST',
    body: {
      version_no: versionNo,
      event,
      sentence_index: sentenceIndex,
      ...(errorCode ? { error_code: errorCode } : {}),
    },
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
 * API-HLP-15 모집 현황. 참여 인원만 다시 받는다.
 * 목록·상세를 연 뒤 10초마다 부르고, updated_at 이 같으면 화면은 그대로 둔다.
 */
export const getHelpRequestStatus = (requestId) =>
  api(`/api/help-requests/${requestId}/status`);
  // → { help_request_id, request_version, applied_count, headcount, status, apply_deadline_at, seconds_to_deadline, updated_at, my_application_status? }

/**
 * MVP-09 품앗이 지원 — 미리보기 — API-HLP-05 mode=preview · 화면 16 지원 최종 확인
 * 저장하지 않고 확인 문구와 검사 결과만 받는다.
 * checks.slot_duplicate가 true면 conflict{existing,new} 두 건을 나란히 보여 준다.
 * existing.application_id로 ②-A submit의 replace_application_id를 보낸다.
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

/** 내가 모집한 품앗이. 결과 보고 지원자(applicants)가 여기 온다. */
export const getMyHelpRequests = (q = {}) =>
  api('/api/me/help-requests', { query: { limit: 20, ...q } });

export const getMyHelpRequest = (requestId) =>
  api(`/api/me/help-requests/${requestId}`);
  // → { items[{application_id, help_request_id, task, work_date, time_slot, place, status, applied_at}], is_empty }

/**
 * MVP-14 지원 취소 — API-HLP-07 · 화면 18 내 품앗이
 * 마감 전에는 바로 취소된다. 마감 뒤에는 HELP_DEADLINE_PASSED(next_action: connect_operator).
 */
export const cancelHelpApplication = (applicationId, { reason = null } = {}) =>
  api(`/api/help-applications/${applicationId}/cancellations`, {
    method: 'POST', body: { confirmed: true, reason },
  });

/** API-HLP-11 내가 올린 모집 취소. expected_version 은 목록의 request_version. */
export const cancelHelpRequest = (requestId, { expectedVersion, reason = null }) =>
  api(`/api/help-requests/${requestId}/changes`, {
    method: 'POST',
    body: {
      expected_version: expectedVersion,
      cancel_request: true,
      reason,
      notify: true,
    },
  });
  // → { status{code:'CANCELLED'}, request{applied_count,headcount,status} }

/**
 * MVP-15 품앗이 모집 등록 — 화면 10·11 모집 신청 → 12 최종 확인 → 13 완료
 * ★ MVP는 초안(draft)을 쓰지 않는다 — 화면에서 모은 값을 한 번에 보낸다.
 * timeSlot은 서버가 시작·끝 시간으로 다시 계산한다. workDate는 내일 이후여야 한다(하루 전 마감).
 * 서버가 start_time·end_time 저장 (BE cd915cc, 11/12)
 */
export const createHelpRequest = (p) =>
  api('/api/help-requests', {
    method: 'POST',
    body: {
      task: p.task, task_type: p.taskType ?? 'ETC',
      work_date: p.workDate, time_slot: p.timeSlot,
      // 시작·끝 시간. 서버가 start_time·end_time 저장 (BE cd915cc, 11/12)
      ...(p.startTime && p.endTime && { start_time: p.startTime, end_time: p.endTime }),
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
 * mode는 report(처음 알림) 또는 correct(7일 안 고치기).
 * @param {{application_id:string, attended:boolean}[]} results
 */
export const reportHelpCompletion = (requestId, { results, mode = 'report' }) =>
  api(`/api/help-requests/${requestId}/completion`, {
    method: 'POST', body: { mode, results, confirmed: true },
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
  // → { visits[{visit_id, mart_name, visit_date, arrival_time_text, order_deadline_at, status}] }
  // 상품 목록은 이 응답에 없다. getMarketProducts()만 쓴다.

/** 상품 카탈로그. 방문 일정과 따로 GET /api/market/products 에서 받는다. */
export const getMarketProducts = (q = {}) =>
  api('/api/market/products', { query: { limit: 50, ...q } });

/** 그 방문일의 서버 장바구니. 수량 기준은 이 응답이다. */
export const getMarketCart = (visitId) =>
  api('/api/market/cart', { query: { visit_id: visitId } });

/** 상품을 서버 장바구니에 담는다. requestedName 은 VITE_MARKET_EXTRA_ON=true 일 때만 씀. */
export const addMarketCartItem = ({ visitId, productId, quantity, requestedName, freeText }) =>
  api('/api/market/cart/items', {
    method: 'POST',
    body: {
      visit_id: visitId,
      quantity,
      ...(productId ? { product_id: productId } : {}),
      ...(requestedName ? { requested_name: requestedName } : {}),
      ...(freeText ? { free_text: freeText } : {}),
    },
  });

/** 이미 담긴 줄의 수량만 바꾼다. */
export const patchMarketCartItem = (cartItemId, quantity) =>
  api(`/api/market/cart/items/${cartItemId}`, {
    method: 'PATCH',
    body: { quantity },
  });

/** 수량을 0으로 내리면 그 줄을 지운다. */
export const deleteMarketCartItem = (cartItemId) =>
  api(`/api/market/cart/items/${cartItemId}`, { method: 'DELETE' });

/** 그 방문일의 서버 장바구니를 비운다. 방문일 없이 부르면 화면이 요청을 만들지 않는다. */
export const clearMarketCart = (visitId) =>
  api('/api/market/cart', { method: 'DELETE', query: { visit_id: visitId } });
  // → { products[{product_id, product_name, spec_*, expected_unit_price, is_virtual}], next_cursor }

/** 화면이 같은 방문의 장바구니를 구분하려고 쓰는 키. 주문 본문에는 넣지 않는다. */
export const newRequestKey = () =>
  (crypto.randomUUID?.() ?? `rk-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * API-MKT-04 주문 확정. 담긴 장바구니를 요청으로 만든다.
 * 본문은 cart_id 와 confirmed 만 보낸다. visit_id 와 items 는 넣지 않는다.
 */
export const submitMarketRequest = ({ cartId }) =>
  api('/api/market/requests', {
    method: 'POST',
    body: { cart_id: cartId, confirmed: true },
  });
  // → { market_request_id, visit{}, items[{...expected_unit_price, expected_amount}],
  //     expected_total{amount, label:'예상 가격', excluded_item_count}, requested_at }

/**
 * MVP-13 내 주문 내역 — API-MKT-05 · 화면 24 내 공동구매 신청내역
 * 저장 실패 복구 때 「정말 안 들어갔는지」 확인하는 데도 쓴다.
 */
export const getMyMarketRequests = (q = {}) =>
  api('/api/me/market-requests', { query: q });
  // → { total_request_count, visits[{visit_id, visit_date, items[], expected_total}] }

/**
 * 내 신청 현황 한눈에 보기. GET /api/me/applications
 * 품앗이 지원·마트 주문·농기계 신청을 카테고리로 나눠 준다. 복지 관심은 신청 내역 탭에 섞지 않는다.
 */
export const getMyApplications = () => api('/api/me/applications');
  // → { pumasi[], market[], equipment[], welfare[], total_count }

/** API-MBR-10 내 정보. 생년월일·전화번호는 아직 없다. */
export const getMyProfile = () => api('/api/me/profile');
  // → { display_name, village_name, registration_status{code,label}, interests[], last_confirmed_at, sentences[] }

/** API-HLP-04 내 품앗이 기록. 참여 완료만 센다. */
export const getMyHelpBalance = (limit = 3) => api('/api/me/help-balance', { query: { limit } });
  // → { received, given, to_give, recent[{ help_request_id, role, work_date, task, counterpart_display_name }], sentences[] }

/** API-MKT-06 신청한 품목의 수량을 바꾸거나 그 줄만 취소한다. */
export const patchMarketRequestItem = (itemId, { expectedVersion, action, quantity }) =>
  api(`/api/market/request-items/${itemId}`, {
    method: 'PATCH',
    body: {
      expected_version: expectedVersion,
      action,
      confirmed: true,
      ...(quantity != null ? { quantity } : {}),
    },
  });

// ═══ 복지 정보 ═══════════════════════════════════════════════════════════════

/** MVP-17 복지 정보 목록 */
/**
 * 시연 AI 대화. 키오스크 창의 세션 토큰(Authorization)과 thread_id 를 그대로 쓴다.
 * 소리(tts)는 켜지 않는다. 읽기는 /api/tts 를 따로 부른다.
 */
export const postAiChat = ({
  message, threadId, sessionId, sessionToken, screen, focusRecordId, focusVersionNo, visibleIds, visibleItems, page, pageCount,
  sttTranscriptId,
  marketCartCleared,
}) =>
  api('/api/ai/chat', {
    method: 'POST',
    body: {
      message,
      tts: false,
      // 왜(11/18): 이 문장을 낸 음성 인식 id. 음성이 아니면 칸을 빼 둔다. 화면과 상관없이 보낸다.
      ...(sttTranscriptId ? { stt_transcript_id: String(sttTranscriptId) } : {}),
      // 왜(11/19): F-02 [나가기] 뒤 첫 요청에만 싣는다. 화면과 상관없이 보낸다
      ...(marketCartCleared ? { market_cart_cleared: true } : {}),
      ...(threadId ? { thread_id: threadId } : {}),
      ...(sessionId ? { session_id: sessionId } : {}),
      ...(sessionToken ? { session_token: sessionToken } : {}),
      // 11/09 AI 요청 — 매 요청마다 지금 보고 있는 화면 코드(터치로 바꾼 화면 포함). 안 보내면 AI 는 화면을 모른다
      ...(screen ? { screen } : {}),
      // 그 화면에 띄운 대상(공지 상세면 공지 ID·버전, 복지 상세면 사업 ID). 없으면 보내지 않는다
      ...(screen && focusRecordId ? { focus_record_id: String(focusRecordId) } : {}),
      ...(screen && focusRecordId && focusVersionNo ? { focus_version_no: focusVersionNo } : {}),
      // 11/10 AI 요청 — 쪽 넘기기 목록 화면일 때만. 지금 쪽에 보이는 항목 ID(위→아래). AI 는 「N 번째」를 이 목록에서 센다
      ...(screen && Array.isArray(visibleIds) && visibleIds.length ? { visible_ids: visibleIds.map(String) } : {}),
      // 왜(11/16 FE-F09 AI 0696d1a): 통합 검색(C-08)은 지금 쪽 항목의 전체 번호·분류 { no, type, id }. AI 는 이 no 로 「N번」을 연다
      ...(screen && Array.isArray(visibleItems) && visibleItems.length ? { visible_items: visibleItems } : {}),
      // 왜(11/11): 상세(W-02)는 항목 ID 없이 쪽만 있다. page 는 0부터라 0도 보낸다.
      ...(screen && Number.isInteger(page) && page >= 0 ? { page } : {}),
      ...(screen && Number.isInteger(pageCount) && pageCount > 0 ? { page_count: pageCount } : {}),
    },
  });

export const getWelfarePrograms = (q = {}) =>
  api('/api/welfare-programs', { query: { limit: 5, ...q } });

/** MVP-17 복지 정보 내용 */
export const getWelfareProgram = (programId) =>
  api(`/api/welfare-programs/${programId}`);

/** 복지 관심 등록. 상세의 [소식 저장]이 쓴다. → { program_id, interested:true } */
export const addWelfareInterest = (programId) =>
  api(`/api/welfare-programs/${programId}/interest`, { method: 'POST' });

/** 공지 관심 등록(저장). 공지 상세(C-02)의 [소식 저장]이 쓴다. 회원만 — 비회원은 IDENTITY_NOT_VERIFIED. → { notice_id, interested:true } (11/25 BE 753c8be) */
export const addNoticeInterest = (noticeId) =>
  api(`/api/notices/${noticeId}/interest`, { method: 'POST' });

/** 공지 관심 해제. 내 정보 > 저장한 소식의 [빼기]가 쓴다. → { notice_id, interested:false } (11/25) */
export const removeNoticeInterest = (noticeId) =>
  api(`/api/notices/${noticeId}/interest`, { method: 'DELETE' });

/** 복지 관심 해제. → { program_id, interested:false } */
export const removeWelfareInterest = (programId) =>
  api(`/api/welfare-programs/${programId}/interest`, { method: 'DELETE' });

/**
 * 맞춤 안내에 쓰는 값 하나 저장. PUT /api/me/category-values
 * 가구는 category_code household, field_code lives_alone. 농업은 farming, is_farmer.
 * value_status 가 KNOWN 이면 value 가 있어야 한다. 예는 "true", 아니오는 "false". 모름은 value 없이 UNKNOWN.
 * → { category_code, field_code, value, value_status, last_confirmed_at }
 */
export const saveCategoryValue = ({ categoryCode, fieldCode, value, valueStatus = 'KNOWN' }) =>
  api('/api/me/category-values', {
    method: 'PUT',
    body: {
      category_code: categoryCode,
      field_code: fieldCode,
      value,
      value_status: valueStatus,
    },
  });

/**
 * 맞춤 안내에 쓰는 값 읽기. GET /api/me/category-values (API-INF-10) — 11/25 S-35r 칩에 씀
 * → { items: [{ category_code, field_code, value, value_status, last_confirmed_at }] }
 */
export const getCategoryValues = () => api('/api/me/category-values');

/**
 * 목적별 동의·철회. POST /api/me/consents — 11/25 S-35r [바꾸기] 전 welfare_matching 동의(P-21)
 * → { purpose, agreed, agreed_at, withdrawn_at }
 */
export const saveConsent = ({ purpose, agreed }) =>
  api('/api/me/consents', { method: 'POST', body: { purpose, agreed } });

/** 저장된 분류값을 칩 글자로 바꾼다. 없거나 KNOWN 이 아니면 모름. */
export function categoryValueChip(row) {
  if (!row || row.value_status !== 'KNOWN') return '모름';
  return row.value === 'true' || row.value === 'True' || row.value === '1' ? '예' : '아니오';
}
