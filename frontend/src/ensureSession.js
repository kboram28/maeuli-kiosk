import { getSessionToken } from './api/client';
import { startSession } from './api/kiosk';
import { SESSION_ID_KEY } from './kioskSession';

export async function ensureSession() {
  if (getSessionToken()) return;
  const res = await startSession();   // village_id 없이 — 단말 키로 마을이 정해진다
  if (res?.session_id) {
    window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
  }
}
