// 하단 바 대신 [메뉴]·사이드바를 쓰는 화면. 메인부터 바꾼다(10/14). 넓힐 때는 이 목록만 바꾼다.
// F-03 은 메인 화면(HomeMenuScreen mode="end") 위에 뜨는 이용 종료 확인이라 같이 넣는다.
export const SIDE_MENU_SCREENS = new Set(['A-05', 'F-03']);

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
