import { clearSessionToken } from './api/client';
import { endSession } from './api/kiosk';
import { clearIdentityDraft } from './kiosk/identityDraft';
import { SESSION_ID_KEY } from './kioskSession';

export async function finishSession({ reason = 'button' } = {}) {
  const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
  try {
    if (sessionId) await endSession(sessionId, { reason });
  } catch {
    clearSessionToken();
  }
  clearIdentityDraft(); // 생년월일 등 본인 확인 초안(메모리) 비움
  window.sessionStorage.clear();
}
