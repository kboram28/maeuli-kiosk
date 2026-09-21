import { clearSessionToken } from './api/client';
import { endSession } from './api/kiosk';
import { SESSION_ID_KEY } from './kioskSession';

export async function finishSession() {
  const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
  try {
    if (sessionId) await endSession(sessionId);
  } catch {
    clearSessionToken();
  }
  window.sessionStorage.clear();
}
