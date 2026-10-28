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
export const CHIP_FLOW_PX_PER_SEC = 90;

// 반복되는 문장 사이 간격
export const FLOW_GAP_PX = 120;

// 왜: 회원가입 칸은 확인창 없이 입력칸으로 바로 넣는다
export const NO_CONFIRM_SCREENS = ['A-11', 'A-12'];
