// 하단 바 대신 [메뉴]·사이드바를 쓰는 화면.
// 10/14: 메인(A-05·F-03) → 마을정보 공지(C-01~C-07)·복지(W-01·W-02)까지. 품앗이·공동구매는 아직.
export const SIDE_MENU_SCREENS = new Set([
  'A-05', 'F-03',
  'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07',
  'W-01', 'W-02',
]);

export const usesSideMenu = (screen) => SIDE_MENU_SCREENS.has(String(screen || ''));

// 사이드바 버튼 목록. 화면은 이 목록을 그대로 그린다.
// member: 본인 확인을 마친 세션 · backEnabled: 뒤로 갈 곳이 있음
export function sideMenuItems({ member, backEnabled }) {
  const back = { id: 'back', label: '뒤로' };
  if (!backEnabled) back.disabled = true;
  const head = [
    { id: 'home', label: '처음으로 가기' },
    back,
    { id: 'text', label: '문자로 보기' },
  ];
  // 비회원은 「내 정보」를 넣지 않는다. 회원 전용 화면이라.
  const middle = member
    ? [
      { id: 'info', label: '내 정보' },
      { id: 'logout', label: '로그아웃' },
    ]
    : [
      { id: 'login', label: '로그인' },
    ];
  return [...head, ...middle, { id: 'close', label: '닫기' }];
}
