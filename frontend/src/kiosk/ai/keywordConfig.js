// 키워드 확인창의 숫자와 스위치. 화면·듣기 고리는 여기 값만 읽는다.

// 왜: false 로 끄면 예전처럼 말하자마자 바로 실행된다(시연 비상용)
export const KEYWORD_CONFIRM_ON = import.meta.env.VITE_KEYWORD_CONFIRM !== 'false';

// 'mock' 은 임시 규칙, 'api' 는 서버. 회신 전에는 mock 이 기본이다.
export const KEYWORD_SOURCE = import.meta.env.VITE_KEYWORD_SOURCE || 'mock';

// 왜: AI가 확정한 주소다. POST, 본문 { text, screen }, 세션 토큰은 붙이지 않는다
export const KEYWORD_PATH = '/api/ai/keywords';

// 왜: 이보다 늦으면 키워드 없이 문장만 보여 준다
export const KEYWORD_WAIT_MS = 3000;

export const CONFIRM_ANSWER_WAIT_MS = 5000; // 왜: 질문을 읽은 뒤 말 시작을 기다리는 시간(27번 2)
export const CONFIRM_ANSWER_RETRY = 1; // 왜: 못 알아들으면 한 번만 다시 묻는다(27번 3)
export const CONFIRM_YES_WORDS = ['응', '네', '예', '맞아', '맞아요', '그래', '그래요', '좋아요'];
export const CONFIRM_NO_WORDS = ['아니', '아니요', '아니야', '아뇨'];
export const CONFIRM_RETRY_LINE = '맞으면 "응", 아니면 "아니"라고 말씀해 주세요.';
export const CONFIRM_ASK_DATE_LINE = '며칠에 하실까요?';

// 흐르는 속도. 현장에서 맞춘다
export const SENTENCE_FLOW_PX_PER_SEC = 90;

// 반복되는 문장 사이 간격
export const FLOW_GAP_PX = 120;

export const KEYWORD_CHIP_MAX = 3; // 왜: 칩 최대 3개(26번 4)
export const KEYWORD_PANEL = { left: 283, top: 1615, width: 771, height: 273 }; // 왜: 펼친 말풍선 자리(26번 2)
export const KEYWORD_CLOSE = { left: 994, top: 1575, size: 80 }; // 왜: 닫기 동그라미(26번 2 · B안)
export const KEYWORD_SENTENCE_WIDTH = 687; // 왜: 문장 칸 폭(26번 5). 흐르기가 오른쪽 끝에서 시작하게
export const CHIP_GAP_PX = 12;

// 왜: 회원가입 칸은 확인창 없이 입력칸으로 바로 넣는다
export const NO_CONFIRM_SCREENS = ['A-11', 'A-12'];

// 왜: 개인 정보(전화번호·이름·내 신청 내용)가 말풍선에 크게 떠 옆 사람에게 보일 수 있는 화면. 동그라미만 보이고 펼치지 않는다(10/29 결정)
export const KEYWORD_LOCKED_SCREENS = ['A-02', 'A-03', 'A-04', 'A-06', 'A-07', 'A-08', 'A-11', 'A-12', 'A-13', 'E-10', 'A-09'];
// 왜: 취소 대상을 잘못 알아들었는지 봐야 하지만 원문 발화는 옆 사람에게 보이면 안 된다(11/03 결정, 10/30 개인정보 규칙)
export const KEYWORD_CHIPS_ONLY_SCREENS = ['D-06'];

// 왜: 키워드창을 펼치지 않거나 원문을 보이지 않아 [맞아요]를 누를 수 없는 화면(28번 4)
export const LOW_CONFIDENCE_RETRY_SCREENS = [...new Set([
  ...KEYWORD_LOCKED_SCREENS,
  ...KEYWORD_CHIPS_ONLY_SCREENS,
  ...NO_CONFIRM_SCREENS,
])];
export const LOW_CONFIDENCE_HEARD_LINE = '제가 이렇게 들었어요';
export const LOW_CONFIDENCE_RETRY_TITLE = '다시 말씀해 주세요';
export const STT_RETRY_LINE = '잘 못 들었어요. 다시 말씀해 주세요.';
export const STT_REST_LINE = '잘 못 들었어요. 화면을 눌러서 하셔도 돼요.';
