// 키워드 확인창의 숫자와 스위치. 화면·듣기 고리는 여기 값만 읽는다.

// 왜: false 로 끄면 예전처럼 말하자마자 바로 실행된다(시연 비상용)
export const KEYWORD_CONFIRM_ON = import.meta.env.VITE_KEYWORD_CONFIRM !== 'false';

// 'mock' 은 임시 규칙, 'api' 는 서버. 회신 전에는 mock 이 기본이다.
export const KEYWORD_SOURCE = import.meta.env.VITE_KEYWORD_SOURCE || 'mock';

// 왜: AI가 확정한 주소다. POST, 본문 { text }, 세션 토큰은 붙이지 않는다
export const KEYWORD_PATH = '/api/ai/keywords';

// 왜: 이보다 늦으면 키워드 없이 문장만 보여 준다
export const KEYWORD_WAIT_MS = 3000;

// 흐르는 속도. 현장에서 맞춘다
export const SENTENCE_FLOW_PX_PER_SEC = 90;

// 반복되는 문장 사이 간격
export const FLOW_GAP_PX = 120;

// 왜: 현장에서 칩 창 폭·흐림 정도를 맞출 때 여기 한 곳만 고치게
export const CHIP_WINDOW_PX = 461;
export const CHIP_GAP_PX = 12;
export const CHIP_EDGE_OPACITY = 0.4;

// 왜: 회원가입 칸은 확인창 없이 입력칸으로 바로 넣는다
export const NO_CONFIRM_SCREENS = ['A-11', 'A-12'];

// 왜: 개인 정보(전화번호·이름·내 신청 내용)가 말풍선에 크게 떠 옆 사람에게 보일 수 있는 화면. 동그라미만 보이고 펼치지 않는다(10/29 결정)
export const KEYWORD_LOCKED_SCREENS = ['A-02', 'A-03', 'A-04', 'A-06', 'A-07', 'A-08', 'A-11', 'A-12', 'A-13', 'E-10', 'A-09'];
// 왜: 취소 대상을 잘못 알아들었는지 봐야 하지만 원문 발화는 옆 사람에게 보이면 안 된다(11/03 결정, 10/30 개인정보 규칙)
export const KEYWORD_CHIPS_ONLY_SCREENS = ['D-06'];
