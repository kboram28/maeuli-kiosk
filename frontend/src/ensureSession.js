import { getSessionToken } from './api/client';
import { startSession } from './api/kiosk';
import { SESSION_ID_KEY } from './kioskSession';

// 왜(11/18): 공동구매 화면(D-06)이 열릴 때 방문 일정·신청내역 두 곳이 같은 순간 이 함수를 불러
//           세션 표가 아직 없다고 보고 둘 다 POST /api/sessions 를 보냈다(8002 11/16·11/17·11/18 16:19:34 · 세션 2개 생성).
//           만드는 중인 요청이 있으면 새로 보내지 않고 그 결과를 같이 기다린다.
let pending = null;

export async function ensureSession() {
  if (getSessionToken()) return;          // 이미 세션 표가 있으면 그대로 쓴다
  if (!pending) {
    pending = startSession()              // village_id 없이 — 단말 키로 마을이 정해진다
      .then((res) => {
        if (res?.session_id) {
          window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
        }
      })
      .finally(() => { pending = null; }); // 끝나면(실패해도) 비워서 다음 호출은 새로 시도할 수 있게 한다
  }
  return pending;
}
