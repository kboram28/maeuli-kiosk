// 키워드 확인창의 숫자와 스위치. 화면·듣기 고리는 여기 값만 읽는다.

// 왜: false 로 끄면 예전처럼 말하자마자 바로 실행된다(시연 비상용)
export const KEYWORD_CONFIRM_ON = import.meta.env.VITE_KEYWORD_CONFIRM !== 'false';

// 'mock' 은 임시 규칙, 'api' 는 서버. 값이 없으면 mock(로컬·목 서버). 실서버 빌드는 .env.production 에서 api (11/09)
export const KEYWORD_SOURCE = import.meta.env.VITE_KEYWORD_SOURCE || 'mock';

// 왜: AI가 확정한 주소다. POST, 본문 { text, screen }, 세션 토큰을 붙인다(서버가 세션 확인 · 11/09)
export const KEYWORD_PATH = '/api/ai/keywords';

// 왜: 이보다 늦으면 키워드 없이 문장만 보여 준다
export const KEYWORD_WAIT_MS = 3000;

export const CONFIRM_ANSWER_WAIT_MS = 5000; // 왜: 질문을 읽은 뒤 말 시작을 기다리는 시간(27번 2)
export const CONFIRM_ANSWER_RETRY = 1; // 왜: 못 알아들으면 한 번만 다시 묻는다(27번 3)
export const CONFIRM_YES_WORDS = ['응', '네', '예', '맞아', '맞아요', '그래', '그래요', '좋아요'];
export const CONFIRM_NO_WORDS = ['아니', '아니요', '아니야', '아뇨'];
// 왜(11/18): 버튼 글 「다시 말할게요」를 말해도 버튼과 같게(11/03 FE→AI 요청 5).
//     「아니」와 달리 날짜만 다시 묻지 않고 문장을 버린 뒤 바로 다시 듣는다. 띄어쓰기는 빼고 비교한다.
//     「말할께요」는 음성 인식이 자주 내는 틀린 맞춤법이라 같이 받는다.
export const CONFIRM_REDO_WORDS = [
  '다시', '다시요',
  '다시말할게요', '다시말할께요', '다시말할게', '다시말할께',
  '다시말할래요', '다시말할래', '다시할게요', '다시할께요', '다시할게', '다시할께',
];
export const CONFIRM_RETRY_LINE = '맞으면 "응", 아니면 "아니"라고 말씀해 주세요.';
export const CONFIRM_ASK_DATE_LINE = '며칠에 하실까요?';

// 왜: 문장 흐르기는 없앴다(11/05 A안). 넘치면 끝을 「…」로 자른다 → 흐르는 속도·간격 값도 지웠다

export const KEYWORD_CHIP_MAX = 3; // 왜: 칩 최대 3개(26번 4)
export const KEYWORD_PANEL = { left: 283, top: 1615, width: 771, height: 273 }; // 왜: 펼친 말풍선 자리(26번 2)
export const KEYWORD_CLOSE = { left: 994, top: 1575, size: 80 }; // 왜: 닫기 동그라미(26번 2 · B안)
export const KEYWORD_SENTENCE_WIDTH = 687; // 왜: 문장 칸 폭(26번 5). 이 폭을 넘으면 끝을 「…」로 자른다(keywordBar.css 와 같은 값)
export const CHIP_GAP_PX = 12;
// 왜: 긴 말을 앞·가운데·끝 조각으로 바꿔 보여 주는 간격. 어르신이 한 조각을 읽을 시간(11/06 결정 · 현장에서 맞춘다)
export const KEYWORD_CHUNK_MS = 4000;

// 왜: 01 듣기 상태 안내 두 줄(Figma 부품 「01 듣기」). 화면마다 무엇을 말하면 되는지 알려 준다.
//     Figma에 문장이 있는 화면만 적는다 — 새 화면 문장은 Figma에 먼저 넣고 여기에 옮긴다
//     (품앗이 모집 6개는 11/09 말풍선 미리보기로 먼저 확정 → Figma 01 듣기 반영은 뒤따라 함)
export const LISTEN_GUIDE_DEFAULT = ['말씀해 주세요', '짧게 말씀하셔도 돼요'];
export const LISTEN_GUIDES = {
  // 품앗이 모집 6단계 — 화면마다 묻는 것 한 줄 + 예) 한 줄 (11/09 동윤 확정 · 말풍선 폭 안에 한 줄씩 들어가는 것 확인)
  // 왜: 화면 본문에 큰 질문이 이미 있어 말풍선은 짧게. 말을 시작하면 이 안내 대신 들은 문장·키워드 칩이 뜬다
  'E-02': ['무슨 일인지 말씀해 주세요', '예) 풀 뽑기'], // 1 할 일
  'E-02d': ['며칠인지 말씀해 주세요', '예) 15일, 다음 주 월요일'], // 2 날짜
  'E-03': ['몇 시부터 몇 시까지요?', '예) 오전 8시부터 오후 3시까지'], // 3 시간 — 오전·오후를 빼고 말하면 AI가 되묻는다 (11/13)
  'E-03p': ['어디서 하는지 말씀해 주세요', '예) 경로당 앞'], // 4 장소
  'E-03a': ['몇 명 필요한지 말씀해 주세요', '예) 두 명'], // 5 인원
  'E-03e': ['준비물을 말씀해 주세요', '예) 장갑, 모자'], // 6 준비물
  'D-01': ['무엇을 사실까요?', '물건과 개수를 짧게 말씀해 주세요'], // Figma S-19bp1
};
export const LISTEN_STATUS_LINE = '듣는 중';

// 왜: 회원가입 칸은 확인창 없이 입력칸으로 바로 넣는다
export const NO_CONFIRM_SCREENS = ['A-11', 'A-12'];

// 왜: 개인 정보(전화번호·이름·내 신청 내용)가 말풍선에 크게 떠 옆 사람에게 보일 수 있는 화면. 동그라미만 보이고 펼치지 않는다(10/29 결정)
export const KEYWORD_LOCKED_SCREENS = ['A-02', 'A-03', 'A-04', 'A-06', 'A-07', 'A-08', 'A-11', 'A-12', 'A-13', 'E-10', 'A-09'];
/**
 * 내 정보(A-09) · 내 품앗이(E-10). 개인정보(이름·전화번호·신청 내용)가 보이는 화면이라 버튼으로만 쓴다.
 * 들어올 때부터 나갈 때까지 마이크를 끈다(voiceConfig TOUCH_ONLY_SCREENS 에 들어간다).
 * 들어오면 안내 한 줄을 한 번 읽고, 동그라미를 누르면 짧은 한 줄(BUTTON_ONLY_HINT)을 보여 준다. 키워드 말풍선은 접힌 채로 둔다.
 * 왜: 11/15 PM 확정(C안) · 규칙 26번
 */
export const BUTTON_ONLY_SCREENS = ['A-09', 'E-10'];
// 왜: 버튼만 쓰는 화면 안내. 들어올 때 한 번 읽고, 동그라미를 누르면 한 줄로 보여 준다(11/15 PM 확정 C안)
export const BUTTON_ONLY_LINE = '이 화면에서는 버튼을 눌러 이용해 주세요.';
// 왜: 동그라미 옆 한 줄은 짧게 — 긴 문장이면 왼쪽 끝이 [뒤로] 버튼과 19px 겹쳐서(11/16 다안). 읽어 주는 문장은 BUTTON_ONLY_LINE 그대로
export const BUTTON_ONLY_HINT = '버튼을 눌러 이용해 주세요.';
// 왜: 동그라미를 눌러 띄운 한 줄 안내가 저절로 사라지는 시간. 한 줄을 읽을 시간(말풍선 조각과 같은 4초)
export const BUTTON_ONLY_HINT_MS = KEYWORD_CHUNK_MS;
// 왜(11/23 UX-011 · UI/UX 지정): 마이크를 못 쓸 때 · 두 번 못 알아들어 쉴 때 화면에 아무 표시가 없었다.
//  새 말풍선을 만들지 않고 위 「버튼만 사용」 한 줄(.kw-hint · 4초 · 소리 없음)을 그대로 쓴다.
//  읽어 주는 소리는 voiceLoop 의 긴 문장 그대로, 화면 한 줄은 [뒤로]와 안 겹치게 짧게(Figma 시안 3569:30302 — 뒤로와 122px·196px 떨어짐)
export const VOICE_HINT_EVENT = 'kiosk-voice-hint';
// 왜(11/23 15:49 PM 확정 A안 · PDF 「두 줄 안내로 버튼 공간 확보」): 한 줄로 넣으면 [뒤로]와 37px·29px 겹침 →
//  문장 사이에서 두 줄로 나눈다(Figma S-00k·S-00r v0.2). 읽어 주는 소리도 화면과 같은 두 문장(기존 재생 때 한 번)
export const VOICE_HINT_LINES = {
  mic: ['마이크를 쓸 수 없어요.', '버튼을 눌러 주세요.'],   // 마이크 없음·거부·https 아님
  rest: ['듣기를 잠시 멈췄어요.', '버튼을 눌러 주세요.'],   // 두 번 못 알아들음 · 말 없음 두 번 · STT 서버 오류 뒤 쉼
};
// 화면 글자 = 두 줄(\n). AiKeywordBar 가 kw-hint--two 로 그린다
export const VOICE_HINTS = {
  mic: VOICE_HINT_LINES.mic.join('\n'),
  rest: VOICE_HINT_LINES.rest.join('\n'),
};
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
// 왜(11/23 UX-011 PM 확정): 두 번 못 알아들어 쉴 때 소리도 화면 두 줄과 같은 글로 맞춤 (voiceLoop 는 VOICE_HINT_LINES.rest 를 읽음)
export const STT_REST_LINE = VOICE_HINT_LINES.rest.join(' ');
