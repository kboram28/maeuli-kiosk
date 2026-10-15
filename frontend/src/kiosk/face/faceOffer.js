// PIN 로그인 뒤에 얼굴 등록을 제안할지. 저장은 화면이 한다.

/**
 * faceRegistered 가 'true' 면 이미 등록된 얼굴이다.
 * 값이 없으면 구버전 서버 — 지금처럼 제안한다.
 */
export function shouldOfferFace({ faceOn, method, declined, faceRegistered }) {
  if (!faceOn) return false;
  if (method !== 'PIN') return false;
  if (declined) return false;
  if (faceRegistered === 'true') return false;
  return true;
}
