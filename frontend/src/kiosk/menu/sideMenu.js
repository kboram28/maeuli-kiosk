// 하단 바 대신 [메뉴]·[뒤로]를 쓰는 화면.
// 10/14: 메인(A-05·F-03) → 마을정보 공지(C-01~C-07)·복지(W-01·W-02)까지.
// 10/15 RUN — 대기·본인확인·내 마을이까지.
// 10/16 — 품앗이·공동구매·얼굴 인식·내 정보도 하단 바 대신 [메뉴]·[뒤로] (Figma 07 v0.9 · 1085:4076)
export const SIDE_MENU_SCREENS = new Set([
  'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08', 'A-09', 'A-10', 'A-11', 'A-12', 'A-13', 'F-03',
  'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', // 왜(11/10): 검색 결과도 마을정보라 [메뉴]를 쓴다
  'W-01', 'W-02', 'W-03', // 왜(11/16): 복지 검색 결과도 마을정보라 [메뉴]를 쓴다 — C-08 과 같음
  'E-01', 'E-02', 'E-02d', 'E-03', 'E-03p', 'E-03a', 'E-03e', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-09', 'E-10',
  // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. D-03 은 목록에 남고, 이동은 resolveScreen 이 D-01 로 보냄.
  'D-00', 'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06',
  'K-01', // 11/25 편의기능 > 키오스크 교육
]);

export const usesSideMenu = (screen) => SIDE_MENU_SCREENS.has(String(screen || ''));

// 사이드바 버튼 목록. 화면은 이 목록을 그대로 그린다.
// 뒤로는 사이드바에서 빼 화면 왼쪽 아래로 옮겼다. backEnabled 는 그 [뒤로]가 쓴다.
// member: 본인 확인을 마친 세션
export function sideMenuItems({ member }) {
  const head = [
    { id: 'home', label: '처음으로 가기' },
  ];
  // 10/21 메뉴에서 「문자로 보기」를 뺌. 상시 버튼으로 옮길 예정. onText·ICONS.text 는 그대로 둔다.
  // 비회원은 회원가입, 회원은 내 정보·로그아웃. 둘 다 마지막에 소리와 닫기.
  const middle = member
    ? [
      { id: 'info', label: '내 정보' },
      { id: 'logout', label: '로그아웃' },
    ]
    : [
      { id: 'login', label: '로그인' },
      { id: 'signup', label: '회원가입' },
    ];
  return [...head, ...middle, { id: 'volume', label: '소리' }, { id: 'close', label: '닫기' }];
}
