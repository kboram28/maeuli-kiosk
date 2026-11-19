import { clearMarketCart } from './api/kiosk';
import { isMember } from './guestAccess';
import { RECRUIT_STEP_SCREENS } from './recruitSteps';
import { MARKET_EXTRA_ON } from './kiosk/market/marketConfig';
import { HELP_DRAFT_KEY, LEAVE_FROM_KEY, LEAVE_TO_KEY, MARKET_CART_CLEARED_KEY, MARKET_CART_KEY } from './kioskSession';
import { logger } from './logging/logger';
import { readMarketCart, saveMarketCart } from './marketCart';

// E-03a(3단계)도 모집 입력 화면이다 — 빠져 있어서 3단계에서 [홈]을 누르면 묻지 않고 나갔다. ISSUE-018 (11/09)
// 6단계 입력 화면 + 확인(E-04). 단계 표는 recruitSteps.js (11/09)
const HELP_SCREENS = [...RECRUIT_STEP_SCREENS, 'E-04'];
// 10/27 스위치 — 꺼지면 6fc8a00 과 같음. D-03 은 목록에 남고, 이동은 resolveScreen 이 D-01 로 보냄.
const MARKET_SCREENS = ['D-01', 'D-02', 'D-03', 'D-04'];

// 품앗이 초안이 실제로 있는지. 화면을 열기만 하고 아무것도 안 고쳤으면 저장된 초안이 없다(기본값만 보임).
// aiFilled(방금 음성으로 채운 칸 표시)만 있는 것은 쓰던 내용으로 보지 않는다. ISSUE-018 (11/09)
export function hasHelpDraft() {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(HELP_DRAFT_KEY) || '{}');
    return Object.entries(stored || {}).some(([key, value]) => key !== 'aiFilled' && value !== '' && value != null);
  } catch {
    return false;
  }
}

// 새 모집을 시작할 때 지난 초안을 비운다. 품앗이 첫 화면 [모집하기]가 부른다. ISSUE-018 (11/09)
export function clearHelpDraft() {
  window.sessionStorage.removeItem(HELP_DRAFT_KEY);
}

export function hasUnsavedWork(screen) {
  if (HELP_SCREENS.includes(screen)) return hasHelpDraft();
  if (!MARKET_SCREENS.includes(screen)) return false;
  try {
    const cart = JSON.parse(window.sessionStorage.getItem(MARKET_CART_KEY) || '{}');
    // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 메모만 있는 장바구니는 작성 중으로 보지 않는다.
    if (MARKET_EXTRA_ON && (cart.memo || '').trim()) return true;
    return Object.values(cart.qtys || {}).some((qty) => Number(qty) > 0);
  } catch {
    return false;
  }
}

// to = 「나가기」를 고르면 갈 곳. [홈]이면 A-05, 품앗이 [뒤로]면 E-01. ISSUE-018 (11/09)
export function rememberLeaveFrom(screen, to = 'A-05') {
  window.sessionStorage.setItem(LEAVE_FROM_KEY, screen);
  window.sessionStorage.setItem(LEAVE_TO_KEY, to);
}

// 쓰던 내용이 있으면 F-02(나갈까요?)부터, 없으면 바로 to 로. 갈 곳(to)은 [나가기]를 고르면 가는 곳으로 기억한다.
// [처음으로 가기](A-05)와 메뉴 [내 정보](A-09)가 같이 쓴다 — FE-F12 · UX-T-003 (11/10)
// 품앗이 모집 초안과 공동구매 장바구니(D-01~D-04) 둘 다 hasUnsavedWork 가 본다.
export function leaveOrAsk(screen, to) {
  if (hasUnsavedWork(screen)) {
    rememberLeaveFrom(screen, to);
    return 'F-02';
  }
  return to;
}

// 말(AI)로 화면을 옮길 때 쓰는 나가기 확인. 버튼(leaveOrAsk)과 같은 규칙에 두 가지를 더한다 — FE-F12 (11/10)
//  ① 같은 구역 안 이동은 묻지 않는다 — AI 가 모집 칸을 채우며 다음 단계로 넘기거나(E-02→E-03…E-05),
//     말로 물건을 담으며 고르기·장바구니·신청내역을 오가는 것(D-00~D-06)은 쓰던 일을 이어 하는 것이다.
//  ② F-02(나갈까요?)가 떠 있는데 AI 가 또 화면을 옮기라고 하면, 묻던 화면 기준으로 다시 본다.
//     같은 구역이면 그 화면으로 가고(이어서 쓰기), 밖이면 F-02 를 그대로 두고 [나가기] 뒤 갈 곳만 새 곳으로 바꾼다.
// 반환: 실제로 갈 화면 — 묻게 되면 'F-02'.
const HELP_AREA = [...HELP_SCREENS, 'E-05'];
const MARKET_AREA = ['D-00', 'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06'];

export function aiLeaveTarget(screen, target) {
  const from = screen === 'F-02' ? readLeaveFrom() : screen; // F-02 위에서는 묻던 화면이 기준
  if (!target || target === from) return target;
  const sameArea = (HELP_AREA.includes(from) && HELP_AREA.includes(target))
    || (MARKET_AREA.includes(from) && MARKET_AREA.includes(target));
  if (sameArea || !hasUnsavedWork(from)) return target;
  rememberLeaveFrom(from, target); // [나가기]를 고르면 AI 가 고른 화면으로 간다
  return 'F-02';
}

export function readLeaveTo() {
  return window.sessionStorage.getItem(LEAVE_TO_KEY) || 'A-05';
}

// [뒤로]가 품앗이 모집 입력 밖으로 나가는데 쓰던 내용이 있으면 true. 공동구매는 지금 동작을 그대로 둔다.
export function backLeavesHelpDraft(screen, target) {
  return HELP_SCREENS.includes(screen) && !HELP_SCREENS.includes(target) && hasHelpDraft();
}

export function readLeaveFrom() {
  return window.sessionStorage.getItem(LEAVE_FROM_KEY) || 'E-02';
}

// 왜(11/19 PM 나가기 비우기): 3초 안에 답을 모르면 비운 것으로 보지 않는다. 다시 누르면 같은 DELETE 를 또 보내도 안전하다
const CLEAR_TIMEOUT_MS = 3000;

// 왜(11/19 PM 나가기 비우기): 비우기 실패를 종료 실패 로그와 같은 모양으로 남긴다. 토큰·회원 번호는 넣지 않는다
export function logMarketCartClearFailed(result, { attempt, kept }) {
  try {
    logger.error('market_cart_clear_failed', {
      status: result?.status ?? 0,
      code: result?.code ?? 'UNKNOWN',
      timed_out: Boolean(result?.timedOut),
      attempt,
      kept,
      visit_id: readMarketCart().visitId || null,
    });
  } catch {
    // 왜(11/19 PM 나가기 비우기): 로그가 실패해도 나가기 창은 막지 않는다
  }
}

function clearWithDeadline(visitId) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), CLEAR_TIMEOUT_MS);
  });
  const request = clearMarketCart(visitId).then(
    () => ({ ok: true }),
    (err) => ({ ok: false, err }),
  );
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

// F-02 [나가기]. 품앗이 초안은 바로 지운다. 공동구매는 서버가 비운 뒤에만 화면 장바구니를 비운다.
// 왜(11/14): 문구는 「지워져요」인데 서버 장바구니가 남아 D-01을 다시 열면 물건이 되살아났다(FE-F51 재시험 3절).
// 왜(11/19 PM 나가기 비우기): 예전에는 화면을 먼저 비워서, 서버가 실패해도 고객에게는 지워진 것처럼 보였다
export async function discardUnsaved(screen) {
  if (screen.startsWith('E')) {
    window.sessionStorage.removeItem(HELP_DRAFT_KEY);
    return { ok: true };
  }
  if (screen.startsWith('D')) {
    // 왜: 화면 장바구니를 비우기 전에 방문 번호를 잡아 둔다. 비운 뒤에는 서버를 못 찾는다.
    const visitId = readMarketCart().visitId;
    const cart = readMarketCart();
    window.sessionStorage.setItem(MARKET_CART_CLEARED_KEY, '1'); // 왜(11/19): AI 도 수량 묻던 물건·「이대로 주문할까요?」 대기를 비우게 표시를 남긴다. 비회원·서버 비우기 실패여도 켠다
    if (!isMember() || !visitId) {
      saveMarketCart({ ...cart, qtys: {}, memo: '' });
      return { ok: true };
    }
    const raced = await clearWithDeadline(visitId);
    if (raced.timedOut) return { ok: false, timedOut: true };
    if (!raced.ok) {
      return { ok: false, status: raced.err?.status ?? 0, code: raced.err?.code ?? 'UNKNOWN' };
    }
    saveMarketCart({ ...cart, qtys: {}, memo: '' });
    return { ok: true };
  }
  return { ok: true };
}
