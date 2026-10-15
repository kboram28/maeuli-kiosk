import { IDENTITY_METHOD_KEY } from '../../kioskSession';

/**
 * 403 PIN_REQUIRED 를 저장 실패로 보지 않는다.
 * 서버가 얼굴 세션이라고 했으므로 화면의 확인 방법을 FACE 로 맞추고, 내 정보 안내로 보낸다.
 * 같은 세션에서 번호 확인은 409라 팝업으로 다시 시도하지 않는다. 10/14
 * @param {{ code?: string }} err
 * @returns {{ screen: 'A-09', replace: true, popup: false, closePopup: true } | null}
 */
export function planPinRequired(err) {
  if (err?.code !== 'PIN_REQUIRED') return null;
  window.sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
  return { screen: 'A-09', replace: true, popup: false, closePopup: true };
}
