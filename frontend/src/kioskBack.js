// 키오스크 [뒤로]의 목적지. 브라우저 방문 기록은 쓰지 않는다.
// 대분류 첫 화면은 홈(A-05)이 여는 화면이다. flowRoutes A-05.
// 그 안의 화면은 한 번에 그 첫 화면으로 간다. 첫 화면에서는 홈으로 간다.

const HOME = 'A-05';

const CATEGORY_ROOT = {
  C: 'C-01', // 공지
  E: 'E-01', // 품앗이
  D: 'D-00', // 공동구매
};

export function kioskBackTarget(screen) {
  // 내 마을이는 화면이 하나라 그 자체가 첫 화면이다.
  if (screen === 'A-10') return HOME;
  const root = CATEGORY_ROOT[String(screen || '').charAt(0)];
  if (!root) return null;
  return screen === root ? HOME : root;
}
