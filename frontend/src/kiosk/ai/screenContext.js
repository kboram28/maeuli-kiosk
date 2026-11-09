// /api/ai/chat 에 같이 보내는 「지금 보고 있는 화면」.
// 왜: AI 가 화면을 모르면 지자체 공지(C-06)를 보다가 이장 공지(C-07)로 넘어가도 「첫 번째 거」를 지자체 목록에서 센다.
//     터치로 화면을 바꿨거나 「뒤로 가」를 프론트가 먼저 처리한 경우에도 AI 가 기다리던 질문을 지울 수 있게 매번 보낸다.
// BE 요청 필드(app/api/ai.py ChatRequest, 10/29~): screen · focus_record_id · focus_version_no
import { NOTICE_ID_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY } from '../../kioskSession';
import { getScreenFromUrl } from '../../screenFlow';

// 공지 하나를 띄우는 화면 — AI notice_service.NOTICE_DETAIL_SCREENS 와 같은 목록
export const NOTICE_FOCUS_SCREENS = ['C-02', 'C-03', 'C-04', 'C-05'];
// 복지 사업 하나를 띄우는 화면
const WELFARE_FOCUS_SCREEN = 'W-02';

/** sessionStorage 값 읽기. 비었으면 null */
function stored(key) {
  try {
    const value = window.sessionStorage.getItem(key);
    return value == null || value === '' ? null : value;
  } catch {
    return null; // 저장소를 못 쓰는 환경이면 화면 코드만 보낸다
  }
}

/**
 * 지금 화면 코드와, 그 화면에 띄운 대상 ID.
 * @returns {{ screen: string|null, focusRecordId: string|null, focusVersionNo: number|null }}
 */
export function currentScreenContext(screen = getScreenFromUrl()) {
  const context = { screen: screen || null, focusRecordId: null, focusVersionNo: null };
  if (NOTICE_FOCUS_SCREENS.includes(screen)) {
    // 공지 상세는 공지 ID + 버전 — 「이거 읽어 줘」가 이 공지를 가리키게 한다
    context.focusRecordId = stored(NOTICE_ID_KEY);
    const version = Number(stored(NOTICE_VERSION_KEY));
    context.focusVersionNo = Number.isInteger(version) && version > 0 ? version : null;
  } else if (screen === WELFARE_FOCUS_SCREEN) {
    context.focusRecordId = stored(WELFARE_ID_KEY); // 복지 상세는 사업 ID
  }
  return context;
}
