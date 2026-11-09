// 본인 확인을 취소하면 갈 화면만 정한다. 화면 이동이나 저장은 하지 않는다.

// 대기·본인 확인 화면. 여기서 다시 열면 앞서 적어 둔 화면을 그대로 쓴다.
export const IDENTITY_SCREENS = ['A-01', 'A-02', 'A-03', 'A-04', 'A-06', 'A-07', 'A-08'];
// 본인 확인 뒤에만 볼 수 있는 화면. 취소하면 이 화면이 아니라 구역 홈으로 간다.
// 10/27 스위치 — 꺼지면 6fc8a00 과 같음. D-03 은 목록에 남고, 이동은 resolveScreen 이 D-01 로 보냄.
const MEMBER_SCREENS = ['A-09', 'E-02', 'E-02d', 'E-03', 'E-03p', 'E-03a', 'E-03e', 'E-04', 'E-05', 'E-08', 'E-09', 'E-10', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06'];
const ZONE_HOME = { E: 'E-01', D: 'D-01', C: 'C-01', W: 'W-01' };

function zoneHome(screen) {
  return ZONE_HOME[String(screen || '').charAt(0)] || 'A-05';
}

/**
 * 들어가려던 구역과 같은 구역에서 열었고 비회원도 보는 화면이면 그 화면,
 * 아니면 들어가려던 구역의 홈이다. 예) 품앗이 상세 → 상세, 홈에서 공동구매 장바구니 → 공동구매.
 */
export function identityCancelScreen(from, target) {
  const zoneScreen = target && !IDENTITY_SCREENS.includes(target) ? target : from;
  const fromOpen = Boolean(from) && !IDENTITY_SCREENS.includes(from) && !MEMBER_SCREENS.includes(from);
  if (fromOpen && from.charAt(0) === String(zoneScreen || '').charAt(0)) return from;
  return zoneHome(zoneScreen);
}
