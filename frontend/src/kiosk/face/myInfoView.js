// 내 정보(A-09)에서 어떤 버튼을 보일지. 화면은 이 결과만 그린다.

/**
 * off — 얼굴 인식을 쓰지 않는 기기
 * face-session — 얼굴로 들어온 세션. 안내만
 * manage — 번호로 확인했고 얼굴이 있음. 다시 등록·지우기
 * register — 번호로 확인했고 얼굴이 없음. 등록하기
 */
export function myInfoView({ faceOn, method, registered }) {
  if (!faceOn) return 'off';
  if (method !== 'PIN') return 'face-session';
  if (registered) return 'manage';
  return 'register';
}

// S-35n [얼굴 등록 관리]. 번호 로그인에 얼굴이 있을 때만 P-20 팝업. 나머지는 face 패널.
export function faceManageEntry(view) {
  return view === 'manage' ? 'popup' : 'face';
}
