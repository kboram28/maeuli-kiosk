export const BLOCKING_DIALOG = '[role="dialog"]:not([data-voice-allowed])';

// 왜: 신청내역은 동그라미만 보이고 마이크는 멈춘 채로 둔다 — 듣기 기준(BLOCKING_DIALOG)과 가림 기준을 나눈다
export const COVERING_DIALOG = '[role="dialog"]:not([data-voice-allowed]):not([data-keyword-icon])';

// 왜: voiceLoop·AiKeywordBar 가 같은 기준으로 「듣기를 멈출 팝업」을 세게 한다. 예외 팝업은 data-voice-allowed 로만 표시한다
export function blockingDialogOpen() {
  return Boolean(document.querySelector(BLOCKING_DIALOG));
}

export function coveringDialogOpen() {
  return Boolean(document.querySelector(COVERING_DIALOG));
}
