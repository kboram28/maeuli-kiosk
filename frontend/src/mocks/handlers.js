// src/mocks/handlers.js
// ─────────────────────────────────────────────────────────────────────────────
// MSW 2.x 핸들러 — BE API 명세서 v14 · MVP API 17개 (+ 대기 화면 SES-06)
//
// ★ MVP 범위 메모 (v14 M4장)
//   · MVP API 목록은 MVP-00 ~ MVP-17 (18개). 그중 MVP-05(공지 재생 기록)는
//     읽어 주기가 최종으로 가서 프론트가 부르지 않는다 → 실제 사용 17개.
//   · SES-02(대화) · SES-03(TTS) · SES-04(정보판)는 MVP 목록에 없다 → 최종.
//   · 장바구니 수량은 MKT-16·17·18 서버 장바구니가 기준이다. 주문은 MVP-12에 items[]를 보낸다.
//   · SES-06(대기 화면)은 MVP 목록에 없지만 SC-16이 필요로 한다 → 아래 ⚠ 표시.
//
// ★ 오류 응답 형식 (v14 2장) — 어떤 오류든 이 세 개가 같이 온다
//     { error_code, next_action, user_sentences[] , details? }
//   예외 2개(SESSION_INVALID · SPEECH_SYNTHESIS_FAILED)만 user_sentences가 없고
//   프론트 문구(G-08 · G-09)를 쓴다.
// ─────────────────────────────────────────────────────────────────────────────
import { http, HttpResponse } from 'msw';
import {
  village, members, notices, helpRequests, applications,
  visits, products, marketRequests, welfarePrograms,
  sessions, TIME_SLOT, day, at,
} from './db';
import { helpCancelDeadline, helpTimeText, helpTimesOverlap } from '../helpFormat';
import { normalizeTime, slotForRange } from '../recruitTime';
import { logHandlers } from './logHandlers'; // [로그] 가짜 /api/logs (BE 창구 생기기 전 시험용) 11/06

const BASE = '/api';
const mockCart = new Map();
// 낸 cart_id → 처음 응답 (같은 cart_id 다시 보내기 = 중복 없이 처음 응답)
const submittedByCart = new Map();

// ── 공통 도우미 ──────────────────────────────────────────────────────────────

/**
 * 오류 응답 한 줄로 만들기. next_action이 팝업 종류를 정한다(매핑표 v5.3 §1-1).
 * @param {object} [extra]
 *   - details: details 키로 넣음 (remaining_attempts · lock_level 등)
 *   - field_errors 등 그 외 키: 응답 최상위에 넣음 (실서버 ACC-03 과 동일)
 *   - field_errors 없이 객체만 넘기면 예전처럼 전체를 details 로 넣음 (하위 호환)
 */
const fail = (status, error_code, next_action, sentences, extra) => {
  const body = { error_code, next_action };
  if (sentences !== undefined) body.user_sentences = sentences;
  if (extra && typeof extra === 'object') {
    if ('field_errors' in extra || 'details' in extra) {
      const { details, ...top } = extra;
      if (details !== undefined) body.details = details;
      Object.assign(body, top);
    } else {
      body.details = extra;
    }
  }
  return HttpResponse.json(body, { status });
};

/**
 * 얼굴 등록·삭제 거절. 본인 확인 전이면 401, 얼굴로 들어온 세션이면 403.
 * 번호로 확인한 세션만 null. 10/14
 * @param {{ identity_status?: string, member_id?: string, identity_method?: string } | null | undefined} session
 */
export function faceChangeBlock(session) {
  if (!session || session.identity_status !== 'verified' || !session.member_id) {
    return { status: 401, code: 'IDENTITY_REQUIRED' };
  }
  if (session.identity_method !== 'PIN') {
    return { status: 403, code: 'PIN_REQUIRED' };
  }
  return null;
}

/** Authorization 헤더에서 세션을 꺼낸다. 없으면 null. */
function getSession(request) {
  const raw = request.headers.get('Authorization') || '';
  const token = raw.replace(/^Bearer\s+/i, '');
  return sessions.get(token) || null;
}

/** 세션이 필요한 API 앞에 붙인다. 없으면 SESSION_INVALID(문구 없음 → G-08). */
function requireSession(request) {
  const s = getSession(request);
  if (!s) return { err: fail(401, 'SESSION_INVALID', 'none', undefined) };
  return { session: s };
}

/** verified(본인 확인 완료)가 필요한 API 앞에 붙인다. */
function requireVerified(request) {
  const { err, session } = requireSession(request);
  if (err) return { err };
  if (session.identity_status !== 'verified') {
    return { err: fail(403, 'IDENTITY_NOT_VERIFIED', 'reprompt',
      ['먼저 본인 확인을 해 주세요.', '확인이 끝나면 계속 진행할게요.']) };
  }
  return { session };
}

/**
 * 시연·시험용 저장 실패 스위치. 품앗이 저장 4곳·결과 보고가 쓴다. 장터 주문도 'after' 를 쓴다.
 *   localStorage.setItem('MOCK_SAVE_FAIL','1')     → 다음 저장 한 번을 저장하지 않고 실패시킨다
 *   localStorage.setItem('MOCK_SAVE_FAIL','after') → 저장은 해 두고 응답만 실패시킨다 (저장됐는데 응답을 못 받은 경우). 장터 주문도 같다.
 * 실서버처럼 500 INTERNAL_ERROR · 「잠시 문제가 생겼어요.」로 답한다. 한 번 쓰면 스위치를 지운다.
 *
 *   localStorage.setItem('MOCK_NOTICE_CHANGED','1')
 *     → 다음 공지 상세 한 번을 최신보다 한 단계 뒤인 것처럼 돌려준다. 쓰면 지운다.
 *   localStorage.setItem('MOCK_MARKET_EMPTY','1')
 *     → 상품 목록을 비운다. 켜 둔 동안 계속이다.
 *   localStorage.setItem('MOCK_MARKET_EMPTY','unpriced')
 *     → 상품은 주되 가격은 모두 비운다. 켜 둔 동안 계속이다.
 *
 *   localStorage.setItem('MOCK_CART_FAIL','1')        → 장바구니 저장을 하지 않고 500 (잠시 문제가 생겼어요)
 *   localStorage.setItem('MOCK_CART_FAIL','after')    → 장바구니는 저장하고 응답만 500 (저장됐는데 응답을 못 받음)
 *   localStorage.setItem('MOCK_CART_FAIL','deadline') → 저장하지 않고 409 ORDER_DEADLINE_PASSED
 *   localStorage.setItem('MOCK_CART_FAIL','net')      → 저장하지 않고 네트워크 끊김
 *   장바구니 줄 추가·수량 변경·삭제에만 쓰고, 한 번 쓰면 지운다. MOCK_SAVE_FAIL 과는 따로다.
 */
function takeSaveFail() {
  if (typeof localStorage === 'undefined') return null;
  const mode = localStorage.getItem('MOCK_SAVE_FAIL');
  if (mode !== '1' && mode !== 'after') return null;
  localStorage.removeItem('MOCK_SAVE_FAIL');
  return mode === 'after' ? 'after' : 'before';
}

const internalError = () => fail(500, 'INTERNAL_ERROR', 'retry', ['잠시 문제가 생겼어요.']);

// 왜(ISSUE-017): 수량 저장만 실패시키는 스위치. 주문 확정용 MOCK_SAVE_FAIL 과 섞지 않는다.
function takeCartFail() {
  if (typeof localStorage === 'undefined') return null;
  const mode = localStorage.getItem('MOCK_CART_FAIL');
  if (mode !== '1' && mode !== 'after' && mode !== 'deadline' && mode !== 'net') return null;
  localStorage.removeItem('MOCK_CART_FAIL');
  return mode;
}

// 왜: 스위치를 한 번 읽고, 저장 전에 끊을 실패는 여기서 응답을 만든다. after 는 저장 뒤에 쓴다.
function cartFailResponse(mode) {
  if (mode === '1') return internalError();
  if (mode === 'deadline') {
    return fail(409, 'ORDER_DEADLINE_PASSED', 'connect_operator',
      ['이번 주문은 마감됐어요.', '방문 날 마트 직원에게 말씀해 주세요.']);
  }
  if (mode === 'net') return HttpResponse.error();
  return null;
}

/** 지연을 흉내낸다. 로딩 화면이 실제로 보이는지 확인용. */
const slow = (ms = 300) => new Promise((r) => setTimeout(r, ms));

// 인원이 바뀐 시각. 현황 조회가 이 값이 같을 때 화면을 다시 그리지 않는다.
function markHelpUpdated(item) {
  if (item) item.updated_at = new Date().toISOString();
}

let seq = 1;
const newId = (prefix) => `${prefix}-${Date.now().toString().slice(-5)}${seq++}`;

// ─────────────────────────────────────────────────────────────────────────────
export const handlers = [
  ...logHandlers, // [로그] 맨 앞에 둔다 — 받은 로그를 콘솔에 표로 보여 주고 204로 답한다

  // 왜: 실제 STT 없이 낮은 신뢰도·빈 음성·정상 3가지를 마이크로 시험한다
  http.post(`${BASE}/stt`, () => {
    let mode = '';
    try {
      mode = localStorage.getItem('maeuliMockStt') || '';
    } catch {
      mode = '';
    }
    if (mode === 'empty') {
      return fail(422, 'SPEECH_RECOGNITION_FAILED', 'reprompt',
        ['잘 못 들었어요. 다시 한번 말씀해 주세요.']);
    }
    // 왜: BE 11/11 수정 — 신뢰도 숫자가 없을 때(CLOVA 조각이 모두 null)도 확인창으로 간다. localStorage maeuliMockStt=lownull 로 시험
    if (mode === 'lownull') {
      return HttpResponse.json({
        text: '품앗이 신청할래',
        confidence: null,
        low_confidence: true,
        stt_transcript_id: 'mock-stt-3',
      });
    }
    if (mode === 'low') {
      return HttpResponse.json({
        text: '서비스 신청 마감이 언제야',
        confidence: 0.32,
        low_confidence: true,
        stt_transcript_id: 'mock-stt-1',
      });
    }
    return HttpResponse.json({
      text: '이번 주 공지 알려줘',
      confidence: 0.91,
      low_confidence: false,
      stt_transcript_id: 'mock-stt-2',
    });
  }),

  // ⚠ SES-06 대기 화면 — MVP API 18개 목록에는 없으나 SC-16이 필요로 한다.
  //   백엔드 확인 전까지 목으로 둔다. 세션 토큰 없이 단말 키만으로 부른다.
  http.get(`${BASE}/idle-panel`, () => {
    const n = notices[0];
    const v = visits[0];
    // ★ 명세 SES-06 응답 모양 그대로. 여기에 없는 필드를 더하면 화면이 그걸 읽게 되고,
    //   목에서는 돌다가 실서버에서 깨진다 (2026-09-21 백엔드 지적 — help_total_count·event_*·mart_name·request_count).
    return HttpResponse.json({
      village_name: village.village_name,
      today: { date: day(0), weekday_label: ['일','월','화','수','목','금','토'][new Date().getDay()] + '요일' },
      notice: {
        notice_id: n.notice_id, version_no: n.version_no, category: n.category, title: n.title,
        publish_start: n.publish_start,
      },
      next_visit: {
        visit_date: v.visit_date, days_left: 2, order_deadline_at: v.order_deadline_at,
      },
      help_open_count: helpRequests.filter((h) => h.status.code === 'RECRUITING').length,
      // 홈 손님 카드가 이 두 칸을 읽는다. 없으면 그 줄만 숨긴다. 실서버도 같은 칸을 준다.
      notice_count: notices.length,
      welfare_program_count: welfarePrograms.length,
      greeting_sentences: ['화면을 눌러 주세요'],   // G-01과 같은 문구
      refresh_after_sec: 60,
    });
  }),

  // ── MVP-00 세션 시작 (= API-SES-01) ────────────────────────────────────────
  http.post(`${BASE}/sessions`, async ({ request }) => {
    const body = await request.json();
    // 단말 키가 없으면 세션을 만들지 않는다 → DEVICE_UNAUTHORIZED
    if (!request.headers.get('X-Kiosk-Key')) {
      return fail(401, 'DEVICE_UNAUTHORIZED', 'connect_operator',
        ['기기 확인이 필요해요.', '담당자에게 말씀해 주세요.']);
    }
    // ★ 실서버와 같게 — village_id는 확인용이라 등록 안 된 값이면 400 (보내지 않는 게 기본)
    if (body?.village_id && body.village_id !== village.village_id) {
      return fail(400, 'VALIDATION_FAILED', 'reprompt',
        ['입력한 내용에 틀린 부분이 있어요.', '다시 말씀해 주세요.'],
        { field_errors: [{ field: 'village_id', reason: 'NOT_REGISTERED' }] });
    }
    const session_id = newId('SS');
    const session_token = `tok_${session_id}`;
    sessions.set(session_token, { session_id, identity_status: 'unverified', member_id: null });
    await slow(200);
    return HttpResponse.json({
      session_id, session_token, started_at: at(0, '00:00:00'),
      identity_status: 'unverified',
      input_mode: 'TOUCH',            // ★ MVP는 TOUCH 고정
      is_new_session: true,           // false로 바꾸면 G-03(다시 오셨네요) 시연
    });
  }),

  // ── MVP-01 본인 확인 (= API-ACC-03) ───────────────────────────────────────
  http.post(`${BASE}/sessions/:sessionId/identity/verification`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const { phone, pin } = await request.json();

    // 실서버 (2) 모양 — field_errors 최상위, 문장 고정
    const field_errors = [];
    const phoneDigits = String(phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 9) {
      field_errors.push({ field: 'phone', reason: 'string_too_short' });
    }
    if (!/^\d{4}$/.test(pin || '')) {
      field_errors.push({ field: 'pin', reason: 'string_pattern_mismatch' });
    }
    if (field_errors.length) {
      return fail(400, 'VALIDATION_FAILED', 'reprompt',
        ['입력한 내용을 다시 확인해 주세요.'],
        { field_errors });
    }

    const m = members.find((x) => String(x.phone || '').replace(/\D/g, '') === phoneDigits && x.pin === pin);

    // 잠금 계정 시연 — details.lock_level 3종에 따라 서버가 문장을 다르게 준다
    if (m?.locked) {
      return fail(423, 'IDENTITY_LOCKED', 'connect_operator',
        ['비밀번호를 여러 번 틀렸어요.', '면사무소 담당자에게 말씀해 주세요.'],
        { lock_level: 'account', unlock_by: 'LOCAL_GOV' });
    }
    // 실패 — 없는 전화번호도 같은 모양으로 응답한다(회원 존재 여부가 드러나지 않게)
    if (!m) {
      session.fail_count = (session.fail_count || 0) + 1;
      const remaining = Math.max(5 - session.fail_count, 0);
      if (remaining === 0) {
        return fail(423, 'IDENTITY_LOCKED', 'connect_operator',
          ['비밀번호를 여러 번 틀렸어요.', '잠시 뒤에 다시 해 주세요.'],
          { lock_level: '1min' });
      }
      return fail(401, 'IDENTITY_FAILED', 'reprompt',
        ['비밀번호를 다시 입력해 주세요.', `남은 횟수는 ${remaining}번이에요.`],
        { remaining_attempts: remaining });
    }

    session.identity_status = 'verified';
    session.member_id = m.member_id;
    // 등록·삭제는 이 값이 PIN 일 때만 통과한다. 10/14
    session.identity_method = 'PIN';
    session.fail_count = 0;
    await slow(400);
    return HttpResponse.json({
      identity_status: 'verified',
      identity_method: 'PIN',                    // ★ MVP는 PIN 고정
      face_registered: Array.isArray(m.face_embedding) && m.face_embedding.length > 0,
      member: { member_id: m.member_id, display_name: m.display_name, village_name: village.village_name },
      personal_access: true,
      sentences: [`${m.display_name} 님, 반가워요.`],
    });
  }),

  // ── 회원가입(키오스크 셀프 등록) ─────────────────────────────────────────────
  http.post(`${BASE}/sessions/:sessionId/member-registration`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const body = await request.json();
    const phone = String(body?.phone || '').replace(/\D/g, '');
    if (phone.length < 9) {
      return fail(400, 'VALIDATION_FAILED', 'reprompt',
        ['입력한 내용을 다시 확인해 주세요.'],
        { field_errors: [{ field: 'phone', reason: 'missing' }] });
    }
    session.identity_status = 'verified';
    session.identity_method = 'PIN';
    await slow(200);
    return HttpResponse.json({
      member_id: 'M-NEW',
      registration_status: 'REGISTERED',
      identity_status: 'verified',
      sentences: ['가입이 끝났어요.'],
    }, { status: 201 });
  }),

  // ── 시연·시험용 얼굴 본인 확인 ─────────────────────────────────────────────
  // 등록된 임베딩과 첫 숫자만 비교한다. 값은 응답·저장소에 다시 적지 않는다.
  http.post(`${BASE}/sessions/:sessionId/identity/verification/face`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    if (window.localStorage.getItem('MOCK_FACE_FAIL') === '1') {
      return fail(401, 'IDENTITY_FAILED', 'reprompt',
        ['확인이 안 돼요.', '번호로 다시 확인해 주세요.'],
        { details: { fallback_reason: 'FACE_FAILED' } });
    }
    if (session.identity_status === 'verified') {
      return fail(409, 'ALREADY_VERIFIED', 'none', ['이미 확인이 끝났어요.']);
    }
    const { embedding } = await request.json();
    const probe = Array.isArray(embedding) ? embedding[0] : undefined;
    const m = members.find((item) => Array.isArray(item.face_embedding) && item.face_embedding[0] === probe);
    if (!m) {
      return fail(401, 'IDENTITY_FAILED', 'reprompt',
        ['확인이 안 돼요.', '번호로 다시 확인해 주세요.'],
        { details: { fallback_reason: 'FACE_FAILED' } });
    }
    session.identity_status = 'verified';
    session.member_id = m.member_id;
    // 얼굴로 들어온 세션은 등록·삭제를 403으로 막는다. 10/14
    session.identity_method = 'FACE';
    return HttpResponse.json({
      identity_status: 'verified',
      identity_method: 'FACE',
      face_registered: true,
      member: { member_id: m.member_id, display_name: m.display_name, village_name: village.village_name },
      personal_access: true,
      sentences: [`${m.display_name} 님, 반가워요.`],
    });
  }),

  // ── 시연·시험용 얼굴 등록 ─────────────────────────────────────────────────
  http.post(`${BASE}/sessions/:sessionId/identity/face-registration`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    // 본인 확인 전이면 PIN_REQUIRED 보다 401이 먼저다. 10/14
    const registerBlock = faceChangeBlock(session);
    if (registerBlock?.code === 'IDENTITY_REQUIRED') {
      return fail(401, 'IDENTITY_REQUIRED', 'none', ['먼저 본인 확인을 해 주세요.']);
    }
    if (registerBlock) {
      return fail(403, 'PIN_REQUIRED', 'none', ['번호로 다시 확인해 주세요.']);
    }
    const { embedding, consent } = await request.json();
    if (consent !== true) {
      return fail(400, 'CONSENT_REQUIRED', 'none', ['얼굴 정보를 등록하려면 동의가 필요해요.']);
    }
    const m = members.find((item) => item.member_id === session.member_id);
    if (m) m.face_embedding = embedding;
    return HttpResponse.json({ registered: true });
  }),

  // ── 시연·시험용 얼굴 지우기 ───────────────────────────────────────────────
  http.delete(`${BASE}/sessions/:sessionId/identity/face-registration`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const deleteBlock = faceChangeBlock(session);
    if (deleteBlock?.code === 'IDENTITY_REQUIRED') {
      return fail(401, 'IDENTITY_REQUIRED', 'none', ['먼저 본인 확인을 해 주세요.']);
    }
    if (deleteBlock) {
      return fail(403, 'PIN_REQUIRED', 'none', ['번호로 다시 확인해 주세요.']);
    }
    const m = members.find((item) => item.member_id === session.member_id);
    if (m) m.face_embedding = null;
    return HttpResponse.json({ registered: false });
  }),

  // ── MVP-02 종료 (= API-SES-05) ────────────────────────────────────────────
  http.post(`${BASE}/sessions/:sessionId/end`, async ({ request }) => {
    const { err } = requireSession(request);
    if (err) return err;
    const { end_reason } = await request.json();
    const raw = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    sessions.delete(raw);
    return HttpResponse.json({
      saved_items: [], unsaved_drafts: [],      // MVP는 초안이 없어 항상 빈 배열
      sentences: ['안녕히 가세요.'],
      status: 'END',
      end_reason: end_reason ?? 'button',
    });
  }),

  // ── MVP-03 공지 목록 ──────────────────────────────────────────────────────
  http.get(`${BASE}/notices`, async ({ request }) => {
    const { err } = requireSession(request);
    if (err) return err;
    const url = new URL(request.url);
    const category = url.searchParams.get('category');
    const list = category ? notices.filter((n) => n.category.code === category) : notices;
    await slow();
    return HttpResponse.json({
      items: list.map((n) => ({
        notice_id: n.notice_id, version_no: n.version_no, category: n.category,
        origin: n.origin,
        title: n.title, publish_start: n.publish_start, as_of: n.as_of,
        ...(n.member_only ? { member_only: true } : {}),
      })),
      next_cursor: null,
      is_empty: list.length === 0,              // ★ 정상적으로 없는 것 — 오류가 아니다
    });
  }),

  // ── MVP-04 공지 내용 ──────────────────────────────────────────────────────
  http.get(`${BASE}/notices/:noticeId`, async ({ request, params }) => {
    const { err } = requireSession(request);
    if (err) return err;
    const n = notices.find((x) => x.notice_id === params.noticeId);
    if (!n) return fail(410, 'NOTICE_UNAVAILABLE', 'none',
      ['게시가 끝났거나 중단된 공지예요.', '다른 공지를 보여드릴게요.']);
    const asked = Number(new URL(request.url).searchParams.get('version_no'));
    const askedNo = Number.isFinite(asked) ? asked : n.version_no;
    // 고른 번호가 목의 최신보다 작으면 스위치 없이도 changed 가 된다.
    let latest = n.version_no;
    const forceChanged = typeof localStorage !== 'undefined'
      && localStorage.getItem('MOCK_NOTICE_CHANGED') === '1'
      && askedNo === n.version_no;
    if (forceChanged) latest = n.version_no + 1;
    else if (askedNo > n.version_no) {
      // 새 내용 보기가 한 단계 큰 번호를 다시 묻는다. 목 글은 같고 그 번호를 최신으로 인정한다.
      latest = askedNo;
    }
    await slow();
    // 개발 모드가 같은 요청을 두 번 보내도 둘 다 바뀐 내용으로 답한 뒤에 스위치를 지운다.
    if (forceChanged && typeof localStorage !== 'undefined') localStorage.removeItem('MOCK_NOTICE_CHANGED');
    return HttpResponse.json({
      category: n.category, origin: n.origin, title: n.title,
      easy_description: n.easy_description, original_text: n.original_text,
      provider_org: n.provider_org, as_of: n.as_of,
      fields: n.fields,                          // ★ 값이 'not_stated'면 화면에 "안내 없음"
      version_no: askedNo, latest_version_no: latest, changed: askedNo < latest,
      read_sentences: [n.easy_description],
    });
  }),

  // ── MVP-05 읽기 기록 — ★ MVP에서 프론트가 부르지 않는다 (읽어 주기가 최종) ──
  http.post(`${BASE}/notices/:noticeId/playback-events`, () =>
    HttpResponse.json({ recorded: true, latest_version_no: 3, stop_required: false })),

  // 공지 읽어 주기. 목에서는 짧은 무음이라 본문은 그대로 남고 재생 기록만 남긴다.
  // 시연 조종은 키오스크 창만 이 주소를 부른다. 목은 화면 번호만 돌려준다.
  http.post(`${BASE}/ai/chat`, async ({ request }) => {
    const body = await request.json();
    const message = String(body?.message || '');
    const sentences = (text) => {
      const parts = String(text).split('.').map((part) => part.trim()).filter(Boolean);
      return parts.length ? parts : [text];
    };
    const reply = (payload) => {
      const response = payload.response;
      return HttpResponse.json({
        ...payload,
        response_sentences: sentences(response),
        thread_id: body?.thread_id || 'mock-thread',
      });
    };
    const plusDay = (count) => {
      const date = new Date();
      date.setDate(date.getDate() + count);
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const dayNum = String(date.getDate()).padStart(2, '0');
      return `${date.getFullYear()}-${month}-${dayNum}`;
    };
    const mineRecruit = helpRequests.find((item) => item.requester_member_id === 'M-001');
    // 시연 문장은 기존 화면 번호 분기보다 먼저 본다.
    if (message.includes('결과 보고')) {
      return reply({
        response: '모집한 일의 결과를 알려 주세요.',
        action: 'PUMASI_RESULT_REPORT',
        screen: 'E-10',
        help_request_id: mineRecruit?.help_request_id || null,
      });
    }
    if (message.includes('쌀 취소')) {
      const saved = marketRequests.find((row) => (row.items || []).some((item) => String(item.product_name || '').includes('쌀')));
      const rice = saved?.items?.find((item) => String(item.product_name || '').includes('쌀'));
      if (rice) rice.status = { code: 'CANCELLED', label: '취소' };
      return reply({
        response: '쌀 신청을 취소했어요.',
        action: 'MARKET_CANCEL_COMPLETED',
        screen: 'D-06',
      });
    }
    if (message.includes('계란') && message.includes('물')) {
      const visitId = visits[0]?.visit_id || '';
      mockCart.set(visitId, [
        { cart_item_id: 'CI-EGG', product_id: 'PD-EGG', quantity: 1, expected_unit_price: 7250 },
        { cart_item_id: 'CI-WATER', product_id: 'PD-WATER', quantity: 1, expected_unit_price: 4500 },
        { cart_item_id: 'CI-MILK', product_id: 'PD-MILK', quantity: 1, expected_unit_price: 3000 },
      ]);
      return reply({
        response: '계란, 물, 우유를 장바구니에 담았어요.',
        action: 'market_confirm',
        screen: 'D-02',
      });
    }
    if (message.includes('내가 신청한')) {
      return reply({
        response: '함께 신청한 품앗이를 보여 드릴게요.',
        action: 'PUMASI_MY_APPLICATION_LIST',
        screen: 'E-10',
      });
    }
    if (message.includes('마을회관 앞') && message.includes('5명')) {
      return reply({
        response: '장소와 인원, 준비물을 적었어요. 내용을 확인해 주세요.',
        action: 'PUMASI_REQUEST_COLLECTED',
        screen: 'E-02',
        pumasi_request_state: {
          task: '고추 따기',
          work_date: plusDay(2),
          time_slot: 'MORNING',
          place: '마을회관 앞',
          headcount: 5,
          equipment: '장갑',
        },
      });
    }
    // 할 일·날짜·시간이 모두 있으면 화면은 E-03 으로 간다. 여기 screen 은 서버가 주는 E-02 그대로다.
    if (message.includes('모레 오전')) {
      return reply({
        response: '모레 오전으로 적어 둘게요.',
        action: 'PUMASI_REQUEST_COLLECTING',
        screen: 'E-02',
        pumasi_request_state: {
          task: '고추 따기',
          work_date: plusDay(2),
          time_slot: 'MORNING',
        },
      });
    }
    if (message.includes('품앗이 모집')) {
      return reply({
        response: '고추 따기 모집을 시작할게요.',
        action: 'PUMASI_REQUEST_COLLECTING',
        screen: 'E-02',
        pumasi_request_state: { task: '고추 따기' },
      });
    }
    const screen = message.includes('공지') ? 'C-01'
      : message.includes('장바구니') ? 'D-02'
        : message.includes('그만') ? 'F-03'
          : null;
    return reply({
      response: screen ? `${message} 화면으로 갈게요.` : '알겠어요.',
      should_end: screen === 'F-03',
      screen,
    });
  }),

  http.post(`${BASE}/tts`, async () => {
    await slow(800);
    return HttpResponse.json({
      url: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
    });
  }),

  // ── MVP-06 공지 추가 질문 ─────────────────────────────────────────────────
  http.post(`${BASE}/notices/:noticeId/questions`, async ({ request, params }) => {
    const { err } = requireSession(request);
    if (err) return err;
    const { version_no, topic, question_text } = await request.json();
    if (!version_no) return fail(400, 'NOTICE_NOT_SELECTED', 'reprompt',
      ['질문할 공지를 선택하지 않았어요.', '목록에서 공지를 골라 주세요.']);
    const n = notices.find((x) => x.notice_id === params.noticeId);
    const hit = n?.qna.find((q) => q.topic === topic);
    await slow();
    if (!hit) {
      // ★ 답이 없으면 지어내지 않는다 — 없다고 말하고 문의처를 준다
      return HttpResponse.json({
        result_type: 'no_answer',
        answer_sentences: ['그 내용은 공지에 안 적혀 있어요.'],
        evidence: null,
        contact_method: n?.fields.contact ?? null,
        admin_connect_option: true,
      });
    }
    return HttpResponse.json({
      result_type: 'answered',
      answer_sentences: [hit.answer],
      evidence: { qna_id: hit.qna_id, version_no: n.version_no, as_of: n.as_of },
      contact_method: n.fields.contact, admin_connect_option: false,
    });
  }),

  // ── MVP-07 품앗이 모집 목록 ───────────────────────────────────────────────
  http.get(`${BASE}/help-requests`, async ({ request }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const url = new URL(request.url);
    const includeFull = url.searchParams.get('include_full') === 'true';
    const verified = session.identity_status === 'verified';

    let list = helpRequests.filter((h) => includeFull || h.status.code === 'RECRUITING');
    // verified면 ① 나를 도와준 분의 모집 → ② 나머지 순 (v14 HLP-03 정렬 규칙)
    if (verified) list = [...list].sort((a, b) => Number(b.helped_me) - Number(a.helped_me));
    await slow();

    return HttpResponse.json({
      personalized: verified,
      items: list.map((h) => ({
        help_request_id: h.help_request_id, request_version: h.request_version,
        work_date: h.work_date, time_slot: h.time_slot,
        start_time: h.start_time ?? null, end_time: h.end_time ?? null, place: h.place,
        task: h.task, task_type: h.task_type, equipment: h.equipment,
        headcount: h.headcount, applied_count: h.applied_count,
        status: h.status, apply_deadline_at: h.apply_deadline_at,
        // verified일 때만 붙는 항목 — 공개 목록에는 이름을 넣지 않는다
        ...(verified && {
          requester_display_name: h.requester_display_name,
          helped_me: h.helped_me,
          my_application_status: applications.find(
            (a) => a.help_request_id === h.help_request_id && a.member_id === session.member_id,
          )?.status ?? null,
        }),
      })),
      ...(verified && { help_balance: { received: 2, given: 1, to_give: 1 } }),
      next_cursor: null, is_empty: list.length === 0,
    });
  }),

  // ── API-HLP-15 모집 현황 (인원만) ─────────────────────────────────────────
  http.get(`${BASE}/help-requests/:requestId/status`, async ({ request, params }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const h = helpRequests.find((x) => x.help_request_id === params.requestId);
    if (!h) return fail(404, 'RESOURCE_NOT_FOUND', 'retry',
      ['내용이 없어졌거나 시간이 지났어요.', '처음부터 다시 진행해 주세요.']);
    const mine = session.identity_status === 'verified'
      ? applications.find((a) => a.help_request_id === h.help_request_id && a.member_id === session.member_id)
      : null;
    return HttpResponse.json({
      help_request_id: h.help_request_id,
      request_version: h.request_version,
      applied_count: h.applied_count,
      headcount: h.headcount,
      status: h.status,
      apply_deadline_at: h.apply_deadline_at,
      seconds_to_deadline: 0,
      updated_at: h.updated_at ?? null,
      ...(mine?.status ? { my_application_status: mine.status } : {}),
    });
  }),

  // ── MVP-08 품앗이 모집 내용 ───────────────────────────────────────────────
  http.get(`${BASE}/help-requests/:requestId`, async ({ request, params }) => {
    const { err, session } = requireSession(request);
    if (err) return err;
    const h = helpRequests.find((x) => x.help_request_id === params.requestId);
    if (!h) return fail(404, 'RESOURCE_NOT_FOUND', 'retry',
      ['내용이 없어졌거나 시간이 지났어요.', '처음부터 다시 진행해 주세요.']);
    await slow();
    return HttpResponse.json({
      help_request_id: h.help_request_id, request_version: h.request_version,
      task: h.task, task_type: h.task_type, work_date: h.work_date, time_slot: h.time_slot,
      start_time: h.start_time ?? null, end_time: h.end_time ?? null,
      place: h.place,
      // ★ 세부 위치는 본인 확인한 사람에게만
      ...(session.identity_status === 'verified' && { place_detail: h.place_detail }),
      headcount: h.headcount, applied_count: h.applied_count,
      remaining_count: Math.max(h.headcount - h.applied_count, 0),
      equipment: h.equipment, other_notes: h.other_notes,
      apply_deadline_at: h.apply_deadline_at, status: h.status,
    });
  }),

  // ── MVP-09 품앗이 지원 (preview → submit · 겹침 전환 포함) ────────────────
  http.post(`${BASE}/help-requests/:requestId/applications`, async ({ request, params }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const body = await request.json();
    const h = helpRequests.find((x) => x.help_request_id === params.requestId);
    if (!h) return fail(404, 'RESOURCE_NOT_FOUND', 'retry',
      ['내용이 없어졌거나 시간이 지났어요.', '처음부터 다시 진행해 주세요.']);

    // 모집 내용이 그사이 바뀌었는지 — 자동 재요청 금지(R8)
    if (body.request_version && body.request_version !== h.request_version) {
      return fail(409, 'VERSION_CONFLICT', 'retry',
        ['그사이 내용이 변경됐어요.', '새 내용을 다시 확인해 주세요.'],
        { latest_version: h.request_version });   // ★ 이 오류만 필드가 latest_version (예외)
    }
    if (h.requester_member_id === session.member_id) {
      return fail(422, 'SELF_PARTICIPATION', 'reprompt',
        ['자신이 모집한 품앗이에는', '참여 신청을 할 수 없어요.']);
    }
    if (h.status.code !== 'RECRUITING') {
      return fail(409, h.status.code === 'FULL' ? 'HELP_FULL' : 'HELP_NOT_OPEN', 'reprompt',
        h.status.code === 'FULL'
          ? ['참여할 수 있는 인원이 모두 찼어요.', '다른 품앗이를 볼까요?']
          : ['지금은 참여할 수 없는 품앗이예요.', '다른 모집을 확인해 주세요.']);
    }

    // 같은 날 시간이 겹치면 막는다. 시간이 있으면 실제 시간, 없으면 시간대 (11/12)
    const dup = applications.find(
      (a) => a.member_id === session.member_id && a.status.code === 'APPLIED'
        && a.work_date === h.work_date && helpTimesOverlap(a, h),
    );

    // preview — 확인 문구와 검사 결과만 돌려준다 (저장하지 않음)
    if (body.mode === 'preview') {
      await slow();
      if (dup) {
        return HttpResponse.json({
          checks: { slot_duplicate: true, capacity_ok: true, deadline_ok: true },
          conflict: {
            existing: {
              application_id: dup.application_id,
              help_request_id: dup.help_request_id, work_date: dup.work_date,
              time_slot: dup.time_slot, place: dup.place, task: dup.task,
              requester_display_name: '박영수',
            },
            new: {
              help_request_id: h.help_request_id, work_date: h.work_date,
              time_slot: h.time_slot, place: h.place, task: h.task,
              requester_display_name: h.requester_display_name,
            },
          },
        });
      }
      return HttpResponse.json({
        confirm: {
          sentences: [`${h.work_date} ${helpTimeText(h)}에 ${h.task} 맞나요?`],
          items: [
            { field: 'work_date', label: '날짜', display: h.work_date },
            { field: 'time_slot', label: '시간', display: helpTimeText(h) },
            { field: 'place',     label: '장소', display: h.place },
            { field: 'task',      label: '하는 일', display: h.task },
          ],
        },
        checks: { slot_duplicate: false, capacity_ok: true, deadline_ok: true },
      });
    }

    // submit — 저장
    if (!body.confirmed) {
      return fail(400, 'CONFIRMATION_REQUIRED', 'reprompt',
        ['내용을 확인해 주세요.', '고칠 내용이 있으면 말씀해 주세요.']);
    }
    // 시연·시험용 저장 실패 (미리보기에서는 쓰지 않는다)
    const saveFail = takeSaveFail();
    if (saveFail === 'before') return internalError();
    // 겹치는데 바꾸겠다는 뜻이 없으면 409로 막고 두 건을 함께 돌려준다
    if (dup && !body.replace_application_id) {
      return fail(409, 'SLOT_DUPLICATE_APPLICATION', 'reprompt',
        ['두 품앗이의 시간이 겹쳐요.', '참여할 품앗이 하나를 골라 주세요.'],
        { existing: { application_id: dup.application_id, help_request_id: dup.help_request_id,
                      work_date: dup.work_date, time_slot: dup.time_slot, task: dup.task },
          new: { help_request_id: h.help_request_id, work_date: h.work_date,
                 time_slot: h.time_slot, task: h.task } });
    }

    let replaced = null;
    if (body.replace_application_id) {
      const old = applications.find((a) => a.application_id === body.replace_application_id);
      if (old) {
        old.status = { code: 'CANCELLED', label: '지원 취소' };
        const oh = helpRequests.find((x) => x.help_request_id === old.help_request_id);
        if (oh) {
          oh.applied_count = Math.max(oh.applied_count - 1, 0);
          markHelpUpdated(oh);
        }
        replaced = old.application_id;
      }
    }

    const application_id = newId('AP');
    applications.push({
      application_id, help_request_id: h.help_request_id, member_id: session.member_id,
      task: h.task, work_date: h.work_date, time_slot: h.time_slot,
      start_time: h.start_time ?? null, end_time: h.end_time ?? null, place: h.place,
      status: { code: 'APPLIED', label: '지원 완료' }, applied_at: at(0, '12:00:00'),
    });
    h.applied_count += 1;
    if (h.applied_count >= h.headcount) h.status = { code: 'FULL', label: '모집 완료' };
    markHelpUpdated(h);
    await slow(500);
    if (saveFail === 'after') return internalError();

    return HttpResponse.json({
      application_id,
      status: { code: 'APPLIED', label: '지원 완료' },
      ...(replaced && { replaced_application_id: replaced }),  // ★ 요청은 replace_, 응답은 replaced_
      request: { applied_count: h.applied_count, headcount: h.headcount, status: h.status },
      sentences: [`지원했어요. ${h.headcount}명 중 ${h.applied_count}번째예요.`],
    });
  }),

  // ── MVP-10 내 지원 내역 ───────────────────────────────────────────────────
  http.get(`${BASE}/me/help-applications`, async ({ request }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const mine = applications.filter((a) => a.member_id === session.member_id);
    await slow();
    return HttpResponse.json({
      items: mine.map((a) => ({
        application_id: a.application_id, help_request_id: a.help_request_id,
        task: a.task, work_date: a.work_date, time_slot: a.time_slot,
        start_time: a.start_time ?? null, end_time: a.end_time ?? null,
        place: a.place, status: a.status, applied_at: a.applied_at,
      })),
      is_empty: mine.length === 0,
    });
  }),

  // ── 내가 모집한 품앗이 · 결과 보고 지원자 ─────────────────────────────────
  http.get(`${BASE}/me/help-requests`, async ({ request }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    await slow();
    const items = helpRequests
      .filter((item) => item.requester_member_id === session.member_id)
      .map((item) => ({
        help_request_id: item.help_request_id,
        request_version: item.request_version,
        task: item.task,
        work_date: item.work_date,
        time_slot: item.time_slot,
        start_time: item.start_time ?? null,
        end_time: item.end_time ?? null,
        place: item.place,
        status: item.status,
        apply_deadline_at: item.apply_deadline_at,
        applicants: applications
          .filter((row) => row.help_request_id === item.help_request_id && row.status?.code === 'APPLIED')
          .map((row) => ({
            application_id: row.application_id,
            display_name: members.find((member) => member.member_id === row.member_id)?.display_name || '이름 없음',
          })),
      }));
    return HttpResponse.json({ items, is_empty: items.length === 0 });
  }),
  http.get(`${BASE}/me/help-requests/:requestId`, async ({ request, params }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const item = helpRequests.find((row) => row.help_request_id === params.requestId);
    if (!item || item.requester_member_id !== session.member_id) {
      return fail(403, 'OWNER_MISMATCH', 'reprompt', ['내가 모집한 일만 알릴 수 있어요.']);
    }
    await slow();
    return HttpResponse.json({
      ...item,
      applicants: applications
        .filter((row) => row.help_request_id === item.help_request_id && row.status?.code === 'APPLIED')
        .map((row) => ({
            application_id: row.application_id,
            display_name: members.find((member) => member.member_id === row.member_id)?.display_name || '이름 없음',
            // 왜: 결과 알리기 저장 확인은 참석 여부까지 본다. 저장 때 적어 둔 attended 를 조회에 실어 준다.
            ...((item.applicants || []).some((person) => person.application_id === row.application_id && typeof person.attended === 'boolean')
              ? { attended: (item.applicants || []).find((person) => person.application_id === row.application_id).attended }
              : {}),
          })),
    });
  }),

  // ── MVP-11 마트 방문 일정·상품 목록 ───────────────────────────────────────
  http.get(`${BASE}/market/products`, async ({ request }) => {
    const { err } = requireSession(request);
    if (err) return err;
    await slow();
    const emptyMode = typeof localStorage === 'undefined' ? null : localStorage.getItem('MOCK_MARKET_EMPTY');
    if (emptyMode === '1') return HttpResponse.json({ products: [] });
    if (emptyMode === 'unpriced') {
      return HttpResponse.json({
        products: products.map((product) => ({ ...product, expected_unit_price: null })),
      });
    }
    return HttpResponse.json({ products });
  }),

  http.get(`${BASE}/market/visits`, async ({ request }) => {
    const { err } = requireSession(request);
    if (err) return err;
    await slow();
    return HttpResponse.json({
      visits,
      sentences: [`다음 트럭은 ${visits[0].visit_date}에 와요.`],
    });
  }),

  // ── MVP-12 주문 신청 ──────────────────────────────────────────────────────
  http.get(`${BASE}/market/cart`, ({ request }) => {
    const visitId = new URL(request.url).searchParams.get('visit_id') || '';
    const items = mockCart.get(visitId) || [];
    return HttpResponse.json({ cart: { cart_id: `CART-${visitId}`, visit_id: visitId }, items, expected_total: { amount: 0 } });
  }),

  http.post(`${BASE}/market/cart/items`, async ({ request }) => {
    const body = await request.json();
    const cartFail = takeCartFail();
    // 왜: 1·마감·끊김은 저장하지 않는다. after 만 저장한 뒤 응답을 실패로 만든다.
    const blocked = cartFailResponse(cartFail);
    if (blocked) return blocked;
    const visitId = body.visit_id || '';
    const items = mockCart.get(visitId) || [];
    const cartItemId = `CI-${items.length + 1}`;
    const item = {
      cart_item_id: cartItemId,
      product_id: body.product_id || null,
      requested_name: body.requested_name || null,
      quantity: body.quantity,
      expected_unit_price: body.product_id ? 1000 : null,
    };
    items.push(item);
    mockCart.set(visitId, items);
    if (cartFail === 'after') return internalError();
    return HttpResponse.json({ success: true, cart_id: `CART-${visitId}`, cart_item_id: cartItemId, quantity: body.quantity, item });
  }),

  http.patch(`${BASE}/market/cart/items/:cartItemId`, async ({ request, params }) => {
    const body = await request.json();
    const cartFail = takeCartFail();
    const blocked = cartFailResponse(cartFail);
    if (blocked) return blocked;
    for (const items of mockCart.values()) {
      const item = items.find((row) => row.cart_item_id === params.cartItemId);
      if (!item) continue;
      item.quantity = body.quantity;
      if (cartFail === 'after') return internalError();
      return HttpResponse.json(item);
    }
    return fail(404, 'RESOURCE_NOT_FOUND', 'retry', ['장바구니에 없는 상품이에요.']);
  }),

  http.delete(`${BASE}/market/cart/items/:cartItemId`, ({ params }) => {
    const cartFail = takeCartFail();
    const blocked = cartFailResponse(cartFail);
    if (blocked) return blocked;
    for (const [visitId, items] of mockCart.entries()) {
      mockCart.set(visitId, items.filter((row) => row.cart_item_id !== params.cartItemId));
    }
    if (cartFail === 'after') return internalError();
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete(`${BASE}/market/cart`, ({ request }) => {
    const visitId = new URL(request.url).searchParams.get('visit_id');
    if (!visitId) return fail(400, 'VALIDATION_FAILED', 'reprompt', ['어느 날 장바구니인지 필요해요.']);
    mockCart.delete(visitId);
    return HttpResponse.json({ items: [] });
  }),

  http.post(`${BASE}/market/requests`, async ({ request }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const { cart_id, confirmed } = await request.json();
    if (!confirmed || !cart_id) return fail(400, 'VALIDATION_FAILED', 'reprompt',
      ['입력한 내용을 다시 확인해 주세요.']);
    // 왜: 같은 장바구니를 다시 보내도 주문을 하나 더 만들지 않는다. 실서버가 처음 응답을 다시 주는 것과 같다.
    if (submittedByCart.has(cart_id)) return HttpResponse.json(submittedByCart.get(cart_id));

    let visitId = '';
    let items = [];
    for (const [id, rows] of mockCart.entries()) {
      if (`CART-${id}` === cart_id) {
        visitId = id;
        items = rows;
      }
    }
    const v = visits.find((x) => x.visit_id === visitId);
    if (!v || v.status.code !== 'OPEN') {
      return fail(409, 'ORDER_DEADLINE_PASSED', 'connect_operator',
        ['이번 주문은 마감됐어요.', '방문 날 마트 직원에게 말씀해 주세요.']);
    }

    // 왜: 'after' 는 저장은 하고 응답만 500이다. 한 번 쓰면 스위치를 지운다.
    const failAfter = typeof localStorage !== 'undefined' && localStorage.getItem('MOCK_SAVE_FAIL') === 'after';
    if (failAfter) localStorage.removeItem('MOCK_SAVE_FAIL');
    // 저장 실패 시연 스위치 — localStorage.setItem('MOCK_SAVE_FAIL','1') 해두면 한 번 실패
    if (typeof localStorage !== 'undefined' && localStorage.getItem('MOCK_SAVE_FAIL') === '1') {
      localStorage.removeItem('MOCK_SAVE_FAIL');
      return fail(500, 'SAVE_FAILED', 'retry',
        ['신청 내용이 저장되지 않았어요.', '다시 확인해 주세요.']);
    }

    // 예상 가격 계산 — 단가가 없는 품목은 합계에서 빼고 개수만 센다
    let amount = 0, excluded = 0;
    const saved = (items || []).map((it) => {
      const p = products.find((x) => x.product_id === it.product_id);
      const unit = p?.expected_unit_price ?? null;
      const line = unit == null ? null : unit * it.quantity;
      if (line == null) excluded += 1; else amount += line;
      return {
        item_id: newId('IT'),
        item_version: 1,
        product_name: p?.product_name ?? it.requested_name ?? '이름 미상',
        quantity: it.quantity,
        package_unit: p ? `${p.spec_capacity}${p.spec_package}` : '',
        expected_unit_price: unit,            // ★ null이면 화면에 「가격 미정」(0원 금지)
        expected_price_as_of: p?.expected_price_as_of ?? null,
        expected_amount: line,
        status: { code: 'REQUESTED', label: '요청 접수' },
      };
    });

    const res = {
      market_request_id: newId('MR'),
      visit: { visit_id: v.visit_id, visit_date: v.visit_date },
      items: saved,
      expected_total: { amount, label: '예상 가격', excluded_item_count: excluded },
      requested_at: at(0, '12:00:00'),
      sentences: [`${v.visit_date} 트럭에 요청했어요.`],
    };
    marketRequests.push({ ...res, member_id: session.member_id, visit_date: v.visit_date });
    mockCart.delete(visitId);
    submittedByCart.set(cart_id, res);
    await slow(600);
    if (failAfter) return internalError();
    return HttpResponse.json(res);
  }),

  // ── MVP-13 내 주문 내역 ───────────────────────────────────────────────────
  http.patch(`${BASE}/market/request-items/:itemId`, async ({ request, params }) => {
    const { err } = requireVerified(request);
    if (err) return err;
    const body = await request.json();
    for (const saved of marketRequests) {
      const item = (saved.items || []).find((row) => row.item_id === params.itemId);
      if (!item) continue;
      const version = item.item_version || 1;
      if (body.expected_version != null && body.expected_version !== version) {
        return fail(409, 'VERSION_CONFLICT', 'retry', ['수량이 방금 바뀌었어요.', '다시 확인해 주세요.']);
      }
      if (body.action === 'cancel') {
        saved.items = saved.items.filter((row) => row.item_id !== params.itemId);
        return HttpResponse.json({ item: { ...item, quantity: 0, status: { code: 'CANCELLED', label: '취소' } } });
      }
      item.quantity = body.quantity;
      item.item_version = version + 1;
      item.expected_amount = item.expected_unit_price == null ? null : item.expected_unit_price * item.quantity;
      return HttpResponse.json({ item });
    }
    return fail(404, 'RESOURCE_NOT_FOUND', 'retry', ['신청한 품목을 찾지 못했어요.']);
  }),

  http.get(`${BASE}/me/market-requests`, async ({ request }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const mine = marketRequests.filter((r) => r.member_id === session.member_id);
    await slow();
    return HttpResponse.json({
      total_request_count: mine.length,
      visits: mine.map((r) => ({
        visit_id: r.visit?.visit_id || '',
        mart_name: '',
        visit_date: r.visit_date,
        status: { code: 'OPEN', label: '요청 접수' },
        request_count: 1,
        items: r.items,
        expected_total: r.expected_total,
      })),
    });
  }),

  // ── MVP-14 지원 취소 ──────────────────────────────────────────────────────
  http.post(`${BASE}/help-applications/:applicationId/cancellations`, async ({ request, params }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const a = applications.find((x) => x.application_id === params.applicationId);
    if (!a) return fail(404, 'RESOURCE_NOT_FOUND', 'retry',
      ['내용이 없어졌거나 시간이 지났어요.', '처음부터 다시 진행해 주세요.']);
    if (a.member_id !== session.member_id) return fail(403, 'OWNER_MISMATCH', 'none',
      ['다른 사람의 기록은 확인할 수 없어요.', '목록으로 돌아갈게요.']);
    if (a.status.code !== 'APPLIED') return fail(409, 'ALREADY_PROCESSED', 'none',
      ['완료된 내용을 다시 처리할 수 없어요.', '현재 상태를 확인해 주세요.']);
    // 시연·시험용 저장 실패
    const saveFail = takeSaveFail();
    if (saveFail === 'before') return internalError();

    a.status = { code: 'CANCELLED', label: '지원 취소' };
    const h = helpRequests.find((x) => x.help_request_id === a.help_request_id);
    if (h) {
      h.applied_count = Math.max(h.applied_count - 1, 0);
      h.status = { code: 'RECRUITING', label: '모집 중' };
      markHelpUpdated(h);
    }
    await slow();
    if (saveFail === 'after') return internalError();
    return HttpResponse.json({
      status: { code: 'CANCELLED', label: '지원 취소' },
      request: h ? { applied_count: h.applied_count, headcount: h.headcount, status: h.status } : null,
    });
  }),

  // ── MVP-15 품앗이 모집 등록 ───────────────────────────────────────────────
  http.post(`${BASE}/help-requests`, async ({ request }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const b = await request.json();
    // 작업일은 내일 이후 (하루 전 마감)
    if (!b.work_date || b.work_date <= day(0)) {
      return fail(400, 'INVALID_WORK_DATE', 'reprompt',
        // 왜: 화면 안내와 같은 문장으로 맞춘다. AI·서버 문장도 같게 바꿔 달라고 요청함(11/04 회신문)
        ['날짜는 내일부터 고를 수 있어요.'],
        { field_errors: [{ field: 'work_date', reason: 'PAST_OR_TODAY' }] });
    }
    if (!b.confirmed) return fail(400, 'CONFIRMATION_REQUIRED', 'reprompt',
      ['내용을 확인해 주세요.', '고칠 내용이 있으면 말씀해 주세요.']);

    const start = normalizeTime(b.start_time);
    const end = normalizeTime(b.end_time);
    // 11/12: 시작·끝이 있으면 서버처럼 시간대로 다시 계산한다
    const slotCode = (start && end && slotForRange(start, end)) || b.time_slot;
    const slot = TIME_SLOT[slotCode] ?? TIME_SLOT.MORNING;
    const incoming = { start_time: start, end_time: end, time_slot: slot };
    const dup = helpRequests.find((item) => (
      item.requester_member_id === session.member_id
      && item.status?.code !== 'CANCELLED'
      && item.status?.code !== 'COMPLETED'
      && item.work_date === b.work_date
      && helpTimesOverlap(item, incoming)
    ));
    if (dup) {
      return fail(409, 'SLOT_DUPLICATE_REQUEST', 'reprompt',
        ['같은 시간에 모집한 일이 있어요.', '다른 시간을 골라 주세요.']);
    }
    // 시연·시험용 저장 실패
    const saveFail = takeSaveFail();
    if (saveFail === 'before') return internalError();

    const help_request_id = newId('HR');
    helpRequests.push({
      help_request_id, request_version: 1,
      work_date: b.work_date, time_slot: slot, start_time: start, end_time: end,
      place: b.place, place_detail: b.place_detail ?? '',
      task: b.task, task_type: b.task_type ?? 'ETC',
      equipment: b.equipment || '없음', other_notes: b.other_notes ?? '',
      headcount: b.headcount, applied_count: 0,
      status: { code: 'RECRUITING', label: '모집 중' },
      apply_deadline_at: `${b.work_date}T00:00:00+09:00`,
      requester_member_id: session.member_id, requester_display_name: '나',
      helped_me: false,
      updated_at: new Date().toISOString(),
    });
    await slow(500);
    if (saveFail === 'after') return internalError();
    return HttpResponse.json({
      help_request_id, status: { code: 'RECRUITING', label: '모집 중' },
      apply_deadline_at: `${b.work_date}T00:00:00+09:00`,
      sentences: ['모집 글이 올라갔어요.'],
    });
  }),

  // ── API-HLP-11 내가 올린 모집 취소 ────────────────────────────────────────
  http.post(`${BASE}/help-requests/:requestId/changes`, async ({ request, params }) => {
    const { err, session } = requireVerified(request);
    if (err) return err;
    const body = await request.json();
    const item = helpRequests.find((row) => row.help_request_id === params.requestId);
    if (!item || item.requester_member_id !== session.member_id) {
      return fail(403, 'OWNER_MISMATCH', 'reprompt', ['내가 모집한 일만 취소할 수 있어요.']);
    }
    if (body.expected_version && body.expected_version !== item.request_version) {
      return fail(409, 'VERSION_CONFLICT', 'retry',
        ['그사이 내용이 바뀌었어요.', '목록을 다시 확인해 주세요.'],
        { latest_version: item.request_version });
    }
    if (!body.cancel_request) {
      return fail(400, 'VALIDATION_FAILED', 'reprompt', ['취소할 내용이 없어요.']);
    }
    if (item.status?.code === 'CANCELLED' || item.status?.code === 'COMPLETED') {
      return fail(409, 'ALREADY_PROCESSED', 'none',
        ['완료된 내용을 다시 처리할 수 없어요.', '현재 상태를 확인해 주세요.']);
    }
    const deadline = helpCancelDeadline(item);
    if (deadline && Date.now() >= deadline.at) {
      return fail(409, 'HELP_DEADLINE_PASSED', 'connect_operator',
        ['취소 마감이 지났어요.', '이장님께 말씀해 주세요.']);
    }
    // 시연·시험용 저장 실패
    const saveFail = takeSaveFail();
    if (saveFail === 'before') return internalError();
    item.status = { code: 'CANCELLED', label: '모집 취소' };
    item.request_version += 1;
    await slow();
    if (saveFail === 'after') return internalError();
    return HttpResponse.json({
      help_request_id: item.help_request_id,
      request_version: item.request_version,
      status: item.status,
      sentences: ['모집을 취소했어요.'],
    });
  }),

  // ── MVP-16 품앗이 결과 보고 ───────────────────────────────────────────────
  http.post(`${BASE}/help-requests/:requestId/completion`, async ({ request, params }) => {
    const { err } = requireVerified(request);
    if (err) return err;
    const { results, confirmed, mode } = await request.json();
    if (!confirmed || !results?.length) return fail(400, 'VALIDATION_FAILED', 'reprompt',
      ['입력한 내용에 틀린 부분이 있어요.', '다시 말씀해 주세요.']);
    const h = helpRequests.find((x) => x.help_request_id === params.requestId);
    // 왜: 이미 결과를 알린 모집은 고치기(correct)가 아니면 다시 저장하지 않는다. 실서버와 같다.
    if (h?.status?.code === 'COMPLETED' && mode !== 'correct') {
      return fail(409, 'ALREADY_PROCESSED', 'none', ['이미 결과를 보고했어요.']);
    }
    // 시연·시험용 저장 실패
    const saveFail = takeSaveFail();
    if (saveFail === 'before') return internalError();
    if (h) {
      h.status = { code: 'COMPLETED', label: '완료' };
      const attendedById = new Map(results.map((row) => [row.application_id, Boolean(row.attended)]));
      if (Array.isArray(h.applicants)) {
        h.applicants = h.applicants.map((person) => (
          attendedById.has(person.application_id)
            ? { ...person, attended: attendedById.get(person.application_id) }
            : person
        ));
      }
    }
    const attended = results.filter((r) => r.attended);
    await slow();
    if (saveFail === 'after') return internalError();
    return HttpResponse.json({
      status: { code: 'COMPLETED', label: '완료' },
      attended_count: attended.length,
      no_show_count: results.length - attended.length,
      results,
      correctable_until: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      counted: attended.map((r) => ({ application_id: r.application_id })),
    });
  }),

  // ── MVP-17 복지 정보 목록·내용 ────────────────────────────────────────────
  http.get(`${BASE}/welfare-programs`, async ({ request }) => {
    const { err } = requireSession(request);
    if (err) return err;
    await slow();
    return HttpResponse.json({
      items: welfarePrograms.map((p) => ({
        program_id: p.program_id, title: p.title, target_summary: p.target_summary,
        application_start: p.application_start, application_end: p.application_end,
      })),
      next_cursor: null, is_empty: false,
    });
  }),
  http.get(`${BASE}/welfare-programs/:programId`, async ({ request, params }) => {
    const { err } = requireSession(request);
    if (err) return err;
    const p = welfarePrograms.find((x) => x.program_id === params.programId);
    if (!p) return fail(404, 'RESOURCE_NOT_FOUND', 'retry',
      ['내용이 없어졌거나 시간이 지났어요.', '처음부터 다시 진행해 주세요.']);
    await slow();
    return HttpResponse.json({
      ...p, read_sentences: [p.target_summary, p.how_to_apply],
    });
  }),
];
