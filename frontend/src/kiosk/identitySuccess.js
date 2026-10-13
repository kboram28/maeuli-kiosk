// 본인 확인이 됐을 때 이름과 확인 방법만 남긴다.
// 얼굴 숫자 값은 여기 두지 않는다. 비밀번호 화면과 얼굴 화면이 같이 쓴다.
import { clearBirthDigits } from './identityDraft';
import { IDENTITY_METHOD_KEY, MEMBER_NAME_KEY } from '../kioskSession';

export function applyVerified(res, method) {
  const name = res?.member?.display_name;
  if (name) window.sessionStorage.setItem(MEMBER_NAME_KEY, name);
  if (method === 'PIN' || method === 'FACE') {
    window.sessionStorage.setItem(IDENTITY_METHOD_KEY, method);
  }
  clearBirthDigits();
}
