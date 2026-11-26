import { HELP_SEARCH_SCREENS, clearHelpSearch } from './kiosk/help/helpSearch'; // 11/20 품앗이 지원 후보 목록
import { MARKET_SEARCH_SCREENS, clearMarketSearch } from './kiosk/market/marketSearch'; // 11/25 장터 상품 검색 결과(searched_product_ids)
import { MARKET_EXTRA_ON } from './kiosk/market/marketConfig';
import { stopSpeaking } from './kiosk/speech/speak';
import { markNavigation } from './logging';   // [로그] 화면 이동 방식 알려 주기 (11/06)

// 왜(11/10): C-08은 공지 검색 결과. 화면 연결은 B에서 한다
// 전체 화면 목록 (코드 번호 · 한글 이름). 순서는 예전과 같다 — 화면을 더하거나 빼면 이 배열만 고친다.
export const SCREEN_FLOW = [
  // ── 시작·로그인·회원
  'A-01', // 대기 화면
  'A-02', // 본인 확인 – 생년월일·번호 입력
  'A-03', // 본인 확인 – 비밀번호(PIN)
  'A-04', // 본인 확인 완료
  'A-06', // 얼굴로 로그인
  'A-07', // 얼굴 등록 동의
  'A-08', // 얼굴 등록
  'A-09', // 내 정보
  'A-05', // 홈 메뉴
  'A-10', // 내 마을이
  'A-11', // 회원가입 1단계 (이름·생년월일)
  'A-12', // 회원가입 2단계
  'A-13', // 회원가입 완료
  // ── 편의기능 (11/25 키오스크 교육)
  'K-01', // 편의기능 > 키오스크 교육 (카드 두 개)
  'K-02', // 동명카츠 키오스크 연습 (11/27 실제 동작 화면 — 메뉴·옵션·장바구니·결제)
  'K-03', // 메가커피 키오스크 연습 (11/27 실제 동작 화면 — 상품 상세·옵션·남은 시간·장바구니 조회)
  // ── 공지
  'C-01', // 공지 분류 (지자체·이장·복지)
  'C-02', // 공지 상세
  'C-03', // 공지 질문 답변
  'C-04', // 공지 답 없음 (관리자에게 물어보기)
  'C-05', // 관리자에게 전달 완료
  'C-06', // 지자체 공지 목록
  'C-07', // 마을이장 공지 목록
  'C-08', // 공지 검색 결과
  // ── 품앗이
  'E-01', // 품앗이 첫 화면 (달력)
  'E-02', // 품앗이 모집 1 할 일
  'E-02d', // 품앗이 모집 2 날짜
  'E-03', // 품앗이 모집 3 시간
  'E-03p', // 품앗이 모집 4 장소
  'E-03a', // 품앗이 모집 5 인원
  'E-03e', // 품앗이 모집 6 준비물
  'E-04', // 품앗이 모집 확인
  'E-05', // 품앗이 모집 완료
  'E-06', // 품앗이 함께하기 목록
  'E-07', // 품앗이 함께하기 상세
  'E-08', // 품앗이 함께하기 확인
  'E-09', // 품앗이 함께하기 완료
  'E-10', // 내 품앗이 내역
  // ── 공동구매
  'D-00', // 공동구매 첫 화면
  'D-01', // 공동구매 물품 고르기
  'D-02', // 장바구니
  'D-03', // 물품 메모 (스위치 꺼짐 → D-01)
  'D-04', // 공동구매 신청 확인
  'D-05', // 공동구매 신청 완료
  'D-06', // 공동구매 신청내역
  // ── 복지
  'W-01', // 복지소식 목록
  'W-02', // 복지 상세
  'W-03', // 복지 검색 결과
  // ── 공통
  'F-02', // 작성 중 나가기 확인
  'F-03', // 이용 종료
];

// Figma v0.4 화면 이름(S-xx) → 코드 화면. ?screen=S-19 처럼 열 수 있다.
const FIGMA_TO_SCREEN = {
  'S-00': 'A-05', // 홈 메뉴
  'S-00c': 'A-10', // 내 마을이
  'S-01': 'A-01', // 대기 화면
  'S-02': 'A-01', // 대기 화면
  'S-03': 'A-01', // 대기 화면
  'S-04': 'C-01', // 공지 분류 (지자체·이장·복지)
  'S-04g': 'C-01', // 공지 분류 (지자체·이장·복지)
  'S-04h': 'C-06', // 지자체 공지 목록
  'S-04i': 'C-07', // 마을이장 공지 목록
  'S-04s': 'C-08', // 왜(11/10): 공지 검색 결과 Figma 이름
  'S-04s0': 'C-08', // 왜(11/10): 검색 0건 이름도 같은 화면
  'S-04j': 'W-01', // 복지소식 목록
  'S-05': 'C-02', // 공지 상세
  'S-05d': 'C-02', // 공지 상세 위 팝업
  'S-06': 'A-02', // 본인 확인 – 생년월일·번호 입력
  'S-06p': 'A-02', // 10/22 전화번호 로그인 (Figma S-06p · node 2074:12405)
  'S-07': 'A-03', // 본인 확인 – 비밀번호(PIN)
  'S-08': 'A-04', // 본인 확인 완료
  'S-08F': 'A-04', // 본인 확인 완료
  'S-32': 'A-06', // 얼굴로 로그인
  'S-33': 'A-07', // 얼굴 등록 동의
  'S-34': 'A-08', // 얼굴 등록
  // 회원가입. 같은 단계의 듣기·키패드·완료는 한 화면이 가운데만 바꾼다. P-19 는 완료 화면 위의 창.
  'S-36': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-36a': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-36b': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-36c': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-36k': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-36x': 'A-11', // 회원가입 1단계 (이름·생년월일)
  'S-37': 'A-12', // 회원가입 2단계
  'S-37a': 'A-12', // 회원가입 2단계
  'S-37b': 'A-12', // 회원가입 2단계
  'S-37c': 'A-12', // 회원가입 2단계
  'S-37k': 'A-12', // 회원가입 2단계
  'S-38': 'A-13', // 회원가입 완료
  'S-38a': 'A-13', // 회원가입 완료
  'S-38b': 'A-13', // 회원가입 완료
  'S-38c': 'A-13', // 회원가입 완료
  'S-38p': 'A-13', // 회원가입 완료
  'S-38x': 'A-13', // 회원가입 완료
  'P-19': 'A-13', // 회원가입 완료
  'S-35': 'A-09', // 내 정보
  'S-09': 'E-01', // 품앗이 첫 화면 (달력)
  // 품앗이 모집 6단계 (11/09 · Figma 07 ⑤ 줄 v2.0) — 할 일 → 날짜 → 시간 → 장소 → 인원 → 준비물
  'S-10': 'E-02', // 1 할 일
  'S-10b': 'E-02d', // 2 날짜
  'S-11': 'E-03', // 3 시간
  'S-11n': 'E-03', // 3 시간 — 자정을 넘기는 밤 일
  'S-11b': 'E-03p', // 4 장소
  'S-10c': 'E-03a', // 5 인원
  'S-10g': 'E-03e', // 6 준비물
  'S-12': 'E-04', // 품앗이 모집 확인
  'S-13': 'E-05', // 품앗이 모집 완료
  'S-14': 'E-06', // 품앗이 함께하기 목록
  'S-14a': 'E-06', // 품앗이 함께하기 목록
  'S-15': 'E-07', // 품앗이 함께하기 상세
  'S-16': 'E-08', // 품앗이 함께하기 확인
  'S-17': 'E-09', // 품앗이 함께하기 완료
  'S-18': 'E-10', // 내 품앗이 내역
  'RUN009': 'D-00', // 공동구매 첫 화면
  'S-19': 'D-01', // 공동구매 물품 고르기
  'S-19e': 'D-01', // 카탈로그 빈 상태
  'S-20': 'D-02', // 장바구니
  'S-21': 'D-03', // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 실제 이동은 resolveScreen 이 D-01 로 보냄
  'S-22': 'D-04', // 공동구매 신청 확인
  'S-23': 'D-05', // 공동구매 신청 완료
  'S-24': 'D-06', // 공동구매 신청내역
  'S-26': 'F-03', // 이용 종료
  'S-27': 'F-02', // 작성 중 나가기 확인
  'S-28': 'A-05', // 편의기능 준비 중 → 홈 메뉴
  'S-30': 'W-01', // 복지소식 목록
  'S-31': 'W-02', // 복지 상세
  'S-30s': 'W-03', // 왜(11/16): 복지 검색 결과 Figma 이름
  'S-30s0': 'W-03', // 왜(11/16): 복지 검색 0건 이름도 같은 화면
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
  // 왜(11/20): 말로 찾은 지원 후보 목록은 함께하기(E-06~E-09) 안에서만 쓴다. 밖으로 가면 지워서, 다음에 메뉴로 들어오면 전체 목록이 보이게 한다
  if (!HELP_SEARCH_SCREENS.includes(nextScreen)) clearHelpSearch();
  // 왜(11/25): 말로 찾은 장터 상품 목록은 공동구매(D-01~D-05) 안에서만 쓴다. 장바구니·확인에서 돌아와도 남고, 밖으로 가면 지운다
  if (!MARKET_SEARCH_SCREENS.includes(nextScreen)) clearMarketSearch();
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

// 왜(11/18 FE-F27 캡처 25·26): 신청내역 [닫기]·[뒤로]가 바로 앞 화면을 본다. 기록은 읽기만 하고 빼지 않는다.
export function previousScreen() {
  return trail.length > 1 ? trail[trail.length - 2] : null;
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
