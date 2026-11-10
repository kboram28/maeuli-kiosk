import { MARKET_EXTRA_ON } from './kiosk/market/marketConfig';
import { stopSpeaking } from './kiosk/speech/speak';
import { markNavigation } from './logging';   // [로그] 화면 이동 방식 알려 주기 (11/06)

// 왜(11/10): C-08은 공지 검색 결과. 화면 연결은 B에서 한다
export const SCREEN_FLOW = ['A-01', 'A-02', 'A-03', 'A-04', 'A-06', 'A-07', 'A-08', 'A-09', 'A-05', 'A-10', 'A-11', 'A-12', 'A-13', 'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', 'E-01', 'E-02', 'E-02d', 'E-03', 'E-03p', 'E-03a', 'E-03e', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-09', 'E-10', 'D-00', 'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06', 'W-01', 'W-02', 'F-02', 'F-03'];

// Figma v0.4 화면 이름(S-xx) → 코드 화면. ?screen=S-19 처럼 열 수 있다.
const FIGMA_TO_SCREEN = {
  'S-00': 'A-05',
  'S-00c': 'A-10', // 내 마을이
  'S-01': 'A-01',
  'S-02': 'A-01',
  'S-03': 'A-01',
  'S-04': 'C-01',
  'S-04g': 'C-01',
  'S-04h': 'C-06',
  'S-04i': 'C-07',
  'S-04s': 'C-08', // 왜(11/10): 공지 검색 결과 Figma 이름
  'S-04s0': 'C-08', // 왜(11/10): 검색 0건 이름도 같은 화면
  'S-04j': 'W-01',
  'S-05': 'C-02',
  'S-05d': 'C-02', // 공지 상세 위 팝업
  'S-06': 'A-02',
  'S-06p': 'A-02', // 10/22 전화번호 로그인 (Figma S-06p · node 2074:12405)
  'S-07': 'A-03',
  'S-08': 'A-04',
  'S-08F': 'A-04',
  'S-32': 'A-06',
  'S-33': 'A-07',
  'S-34': 'A-08',
  // 회원가입. 같은 단계의 듣기·키패드·완료는 한 화면이 가운데만 바꾼다. P-19 는 완료 화면 위의 창.
  'S-36': 'A-11',
  'S-36a': 'A-11',
  'S-36b': 'A-11',
  'S-36c': 'A-11',
  'S-36k': 'A-11',
  'S-36x': 'A-11',
  'S-37': 'A-12',
  'S-37a': 'A-12',
  'S-37b': 'A-12',
  'S-37c': 'A-12',
  'S-37k': 'A-12',
  'S-38': 'A-13',
  'S-38a': 'A-13',
  'S-38b': 'A-13',
  'S-38c': 'A-13',
  'S-38p': 'A-13',
  'S-38x': 'A-13',
  'P-19': 'A-13',
  'S-35': 'A-09',
  'S-09': 'E-01',
  // 품앗이 모집 6단계 (11/09 · Figma 07 ⑤ 줄 v2.0) — 할 일 → 날짜 → 시간 → 장소 → 인원 → 준비물
  'S-10': 'E-02', // 1 할 일
  'S-10b': 'E-02d', // 2 날짜
  'S-11': 'E-03', // 3 시간
  'S-11n': 'E-03', // 3 시간 — 자정을 넘기는 밤 일
  'S-11b': 'E-03p', // 4 장소
  'S-10c': 'E-03a', // 5 인원
  'S-10g': 'E-03e', // 6 준비물
  'S-12': 'E-04',
  'S-13': 'E-05',
  'S-14': 'E-06',
  'S-14a': 'E-06',
  'S-15': 'E-07',
  'S-16': 'E-08',
  'S-17': 'E-09',
  'S-18': 'E-10',
  'RUN009': 'D-00', // 공동구매 첫 화면
  'S-19': 'D-01',
  'S-19e': 'D-01', // 카탈로그 빈 상태
  'S-20': 'D-02',
  'S-21': 'D-03', // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 실제 이동은 resolveScreen 이 D-01 로 보냄
  'S-22': 'D-04',
  'S-23': 'D-05',
  'S-24': 'D-06',
  'S-26': 'F-03',
  'S-27': 'F-02',
  'S-28': 'A-05',
  'S-30': 'W-01',
  'S-31': 'W-02',
};

export function isValidScreen(screenCode) {
  return SCREEN_FLOW.includes(screenCode);
}

export function resolveScreen(screenCode) {
  if (!screenCode) return 'A-01';
  const figma = FIGMA_TO_SCREEN[screenCode];
  const screen = figma || (isValidScreen(screenCode) ? screenCode : 'A-01');
  // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 주소·AI·뒤로·본인 확인 복귀 모두 여기만 막는다.
  if (!MARKET_EXTRA_ON && screen === 'D-03') return 'D-01';
  return screen;
}

export function getScreenFromUrl(search = window.location.search) {
  const screenCode = new URLSearchParams(search).get('screen');
  return resolveScreen(screenCode);
}

export function goToScreen(screenCode, { replace = false, reset = false, keepAudio = false } = {}) {
  // 버튼으로 옮기면 읽고 있는 답을 끊는다. AI가 연 화면은 이어서 읽는다.
  if (!keepAudio) stopSpeaking();
  const nextScreen = resolveScreen(screenCode);
  if (reset) {
    trail.length = 0;
    trail.push(nextScreen);
  } else if (!trail.length) trail.push(nextScreen);
  else if (replace) trail[trail.length - 1] = nextScreen;
  else if (trail[trail.length - 1] !== nextScreen) trail.push(nextScreen);

  const url = new URL(window.location.href);
  url.searchParams.set('screen', nextScreen);
  const method = replace ? 'replaceState' : 'pushState';

  window.history[method]({}, '', `${url.pathname}${url.search}${url.hash}`);
  // [로그] popstate를 쏘기 직전에 "어떻게 옮겼는지"를 알려 둔다 → screenLog가 받아서 기록
  //   reset(처음으로·세션 끝) > keepAudio(AI가 연 화면) > 그 외 버튼
  markNavigation(reset ? 'reset' : keepAudio ? 'ai' : 'button');
  window.dispatchEvent(new PopStateEvent('popstate'));
  return nextScreen;
}

const trail = [getScreenFromUrl()];

export function canGoBack() {
  return trail.length > 1;
}

export function goBack() {
  // 뒤로가기는 사람이 누른 이동이라 소리를 끊는다.
  stopSpeaking();
  if (trail.length < 2) return null;
  trail.pop();
  const prev = trail[trail.length - 1];
  const url = new URL(window.location.href);
  url.searchParams.set('screen', prev);
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  markNavigation('back');                       // [로그] 화면 안 뒤로 버튼
  window.dispatchEvent(new PopStateEvent('popstate'));
  return prev;
}
