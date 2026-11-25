import { NOTICE_RETURN_KEY, WELFARE_RETURN_KEY } from './kioskSession';
import { previousScreen } from './screenFlow';
import { RECRUIT_BACK } from './recruitSteps';
// 키오스크 [뒤로]의 목적지. 브라우저 방문 기록은 쓰지 않는다.
// 대분류 첫 화면은 홈(A-05)이 여는 화면이다. flowRoutes A-05.
// 그 안의 화면은 한 번에 그 첫 화면으로 간다. 첫 화면에서는 홈으로 간다.

const HOME = 'A-05';

// 홈(A-05)은 맨 처음 화면이라 [뒤로]가 없다. 지나온 기록(trail)으로 돌아가면 홈↔분류 첫 화면을 끝없이 오간다 (11/18 FE-F27 캡처 17·18)
export function isBackOff(screen) {
  return screen === HOME;
}

// 품앗이 모집 입력은 [뒤로]가 입력을 지우지 않고 입력 단계 안에서 돌아간다. ISSUE-018 (11/09)
//  · E-04 확인 → E-02 (PM 11/06 지시: 「다시 고치기」와 같은 곳)
//  · 6단계 안에서 한 단계씩 (E-03e → E-03a → E-03p → E-03 → E-02d → E-02) — 표는 recruitSteps.js (11/09)
//  · E-02 에서 [뒤로]는 품앗이 첫 화면(E-01)으로 나가는 것 — 쓰던 내용이 있으면 KioskBar 가 「계속 작성·나가기」(F-02)부터 묻는다

const CATEGORY_ROOT = {
  C: 'C-01', // 공지
  E: 'E-01', // 품앗이
  D: 'D-00', // 공동구매
  K: 'K-01', // 편의기능 > 키오스크 교육 (11/25)
};

function noticeListReturn() {
  try {
    const value = window.sessionStorage.getItem(NOTICE_RETURN_KEY);
    // 왜(11/10): 검색 결과에서 연 공지만 C-08로 돌아간다. C-06·C-07은 그대로 C-01
    // 왜(11/25): 내 정보 > 저장한 소식에서 연 공지는 내 정보(A-09)로 돌아간다 (패널은 MY_INFO_PANEL_KEY 로 복원)
    return value === 'C-08' || value === 'A-09' ? value : null;
  } catch {
    return null;
  }
}

function welfareListReturn() {
  try {
    const value = window.sessionStorage.getItem(WELFARE_RETURN_KEY);
    // 왜(11/16): 검색 결과에서 연 복지 상세만 그 검색 결과로 돌아간다 — W-03(복지 검색) · C-08(통합 검색, FE-F09)
    return value === 'W-03' || value === 'C-08' ? value : null;
  } catch {
    return null;
  }
}

// 왜(11/18 FE-F27 캡처 25·26): [닫기]와 [뒤로]는 같다. 바로 앞 화면이 D-00이면 D-00, D-01이면 D-01(분류 고르기), D-02~D-05·그 밖·앞 화면 없음이면 D-00.
export function marketHistoryBack() {
  const prev = previousScreen();
  if (prev === 'D-00' || prev === 'D-01') return prev;
  return 'D-00';
}

export function kioskBackTarget(screen) {
  if (screen === 'W-02' && welfareListReturn()) return welfareListReturn(); // 왜(11/16): 검색 결과에서 연 복지 상세의 [뒤로]
  if (screen === 'C-02' && noticeListReturn()) return noticeListReturn(); // 왜(11/10·11/25): 검색 목록·저장한 소식에서 연 자세히 보기의 [뒤로]
  // 내 마을이는 화면이 하나라 그 자체가 첫 화면이다.
  if (screen === 'A-10') return HOME;
  // 회원가입은 한 단계씩 돌아간다. 첫 단계에서는 대기로 나간다.
  if (screen === 'A-11') return 'A-01';
  if (screen === 'A-12') return 'A-11';
  if (screen === 'A-13') return 'A-12';
  if (RECRUIT_BACK[screen]) return RECRUIT_BACK[screen];
  // 왜(11/18 FE-F27 캡처 25·26): 대분류 첫 화면(D-00)으로 고정하면, D-01에서 연 신청내역도 주문 화면으로 나간다.
  if (screen === 'D-06') return marketHistoryBack();
  const root = CATEGORY_ROOT[String(screen || '').charAt(0)];
  if (!root) return null;
  return screen === root ? HOME : root;
}

// D-01 뒤로. 상품을 고르는 중이면 화면을 옮기지 않고, 분류를 고르는 중이면 공동구매 첫 화면이다.
export function marketCatalogBack(pickCategory) {
  return pickCategory ? null : 'D-00';
}
