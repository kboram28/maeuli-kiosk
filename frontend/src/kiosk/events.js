// 키오스크 안의 신호 이름과 보내기·받기.
// 읽기(speech)와 듣기(voice), 조종 창은 서로를 함수로 부르지 않고 여기 이름으로만 알린다.
// 이미 쓰이던 글자 값(kiosk-ai-status 등)은 바꾸지 않는다. 받는 쪽 문자열이 그대로 맞게 한다.

export const AI_STATUS = 'kiosk-ai-status';
export const ACTIVITY = 'kiosk-activity';
export const BUSY = 'kiosk-busy';
// 왜(무응답 규칙 11/10): 저장 요청 중에는 무응답 시간을 멈춘다. 말하는 중(kiosk-busy)과 따로 둔다.
export const SAVE_BUSY = 'kiosk-save-busy';
export const PRESENCE = 'kiosk-presence';
export const SPEAKING = 'kiosk-speaking';
export const LISTEN_REQUEST = 'kiosk-listen-request';
// 왜(11/18 목서버 1번): 로그인 확인 뒤 듣기 고리를 켠다. 화면은 voice 를 가져오지 못해 이 신호로만 알린다.
export const VOICE_ARM = 'kiosk-voice-arm';
export const VOICE_TOGGLE = 'kiosk-voice-toggle';
// 예전 이름 kiosk-demo-ended 는 세션이 조종 창을 모르게 하려고 이 값으로 바꾼다.
export const SESSION_ENDED = 'kiosk-session-ended';
// 주문 취소 확인 팝업. 화면은 이 신호로만 열고 닫는다.
export const MARKET_CANCEL = 'kiosk-market-cancel';
export const MARKET_CANCEL_CLOSE = 'kiosk-market-cancel-close';
// 취소 후보가 여러 개일 때 D-06 위에 번호 목록을 연다. TTS가 목록을 읽지 않아 화면이 유일한 안내다.
export const MARKET_CANCEL_PICK = 'kiosk-market-cancel-pick';
export const MARKET_CANCEL_PICK_CLOSE = 'kiosk-market-cancel-pick-close';
// 말로 쪽 넘기기(11/11). detail.dir: 1 = 다음 쪽, -1 = 이전 쪽.
// 왜: 쪽 번호는 각 화면 안의 상태라 handleAiResponse 가 직접 못 바꾼다. 신호로 알리고 화면이 setPage 한다.
export const PAGE_TURN = 'kiosk-page-turn';
// 왜(11/25 Back 시험): 말로 담은 물건이 물품 고르기(D-01) 「지금까지 고른 물건」 띠에 안 보여 같은 말을 또 했다.
// AI 답이 D-01 에서 오면 이 신호를 보내고, 공동구매 화면이 서버 장바구니만 다시 읽어 띠를 맞춘다.
export const MARKET_CART_SYNC = 'kiosk-market-cart-sync';
// 왜(11/25 AI 654d671): 말로 「저장해 줘·저장 취소해 줘」 하면 AI 가 SAVE_NEWS·UNSAVE_NEWS 를 보낸다(screen null, 안내 말만).
// 저장·삭제 API 는 AI 가 이미 불렀다(4899b95). 화면 이동은 없고, 공지 상세(C-02)·복지 상세(W-02)가 버튼 글자만 맞춘다.
// detail.saved: true = 저장(「저장했어요」), false = 저장 취소(「소식 저장」으로 되돌림).
export const NEWS_SAVED = 'kiosk-news-saved';
// 팝업 버튼이 고른 말. 듣기 없이 같은 대화로 보낸다.
export const AI_REPLY = 'kiosk-ai-reply';
// 지원할 품앗이 상세. 목록이 번호를 찾은 뒤 함께하기 상세로 연다.
export const HELP_APPLY_DETAIL = 'kiosk-help-apply-detail';
// 이미 지원한 품앗이. 함께하기 화면이 '이미 신청한 내용이에요' 팝업을 연다.
export const HELP_APPLY_ALREADY = 'kiosk-help-apply-already';
// 사이드바 열림. 열려 있는 동안 키워드 표시창을 숨긴다.
export const SIDE_MENU = 'kiosk-side-menu';
// 왜(11/17 A-04F): 얼굴 등록 제안에 대한 말 대답. detail.answer 는 'no' 또는 'unclear'.
export const FACE_OFFER_ANSWER = 'kiosk-face-offer-answer';

/** 상세가 없으면 이름만 보내고, 있으면 detail 을 붙인다. */
export function emit(name, detail) {
  const event = detail === undefined ? new Event(name) : new CustomEvent(name, { detail });
  window.dispatchEvent(event);
}

/** 상단 AI 아이콘. id 는 idle · listen · process · speak. done·recheck 는 normalizeAiStatus 에서 idle·process 로 바뀜. */
export function setAiStatus(id) {
  emit(AI_STATUS, { id });
}

/** 대화도 화면을 쓴 것으로 본다. 무응답 종료 시간을 다시 재기 위해서다. */
export function markActivity() {
  emit(ACTIVITY);
}

/** true 면 답을 읽는 동안 무응답 종료를 세지 않는다. */
export function markBusy(busy) {
  emit(BUSY, { busy });
}

/** 왜(무응답 규칙 11/10): true 면 저장 요청이 나가는 동안 무응답 시간을 멈춘다. 음성 멈춤과 따로다. */
export function markSaving(on) {
  emit(SAVE_BUSY, { on: Boolean(on) });
}

/** 구독을 켠다. 돌려받은 함수를 부르면 끈다. */
export function on(name, handler) {
  window.addEventListener(name, handler);
  return () => window.removeEventListener(name, handler);
}
