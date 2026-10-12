// src/api/fallbackText.js
// ─────────────────────────────────────────────────────────────────────────────
// 프론트가 가진 문장은 전부 여기 한 곳에 있다. (FE 문구집 v1.2 · FE API 명세서 v4.0 15장)
//
// ★ 원칙
//   · 서버가 문장을 주는 자리(대화 응답 · 오류 user_sentences)는 언제나 서버 문장이 우선.
//     → 코드에서는 항상  res.sentences ?? feText(id).screen  모양으로 쓴다.
//   · 프론트 문구는 서버가 문장을 줄 API가 아예 없는 자리에만 쓴다.
//
// ★ 문장 규칙 7가지
//   1. 한 문장 15자 이내 (백엔드 규칙 25자보다 짧게)
//   2. 한 번에 2문장까지 — 세 문장이면 첫 문장을 잊는다
//   3. 존댓말 · 한자어 금지 (「본인 확인」 ✕ → 「누구신지」 ○)
//   4. 다음에 뭘 할지로 끝맺는다
//   5. 음성용 글자는 숫자를 한글로 (`8자리` → `여덟 자리`) — TTS가 「팔자리」로 읽는 사고 방지
//   6. 자막을 음성보다 먼저 띄운다
//   7. 이름이 없으면 그 문장을 「안녕하세요.」로 줄인다
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 최종: 안내도 소리로 읽는다(10/6 결정). 끄려면 VITE_AUDIO_ON=false.
 * 기본은 켜짐. 소리 재생 여부는 speak() 한 곳에서만 이 값을 본다.
 */
export const AUDIO_ON = import.meta.env.VITE_AUDIO_ON !== 'false';

export const FE_TEXT = {
  // 첫 인사. 다 읽은 뒤에만 듣기를 켠다.
  'G-00': { screen: ['안녕하세요?', '무엇을 도와드릴까요?'], speech: 'same' },

  // 대기 화면 — 빈 경로당에서 계속 말하면 시끄러워 읽지 않는다
  'G-01': { screen: ['화면을 눌러 주세요'], speech: null },

  // 세션 시작 · 처음 온 세션
  'G-02': { screen: ['안녕하세요. 저는 마을이예요.', '생년월일 8자리를 눌러 주세요.'],
            speech: ['안녕하세요. 저는 마을이예요.', '생년월일 여덟 자리를 눌러 주세요.'] },

  // 세션 시작 · 오늘 또 온 세션
  'G-03': { screen: ['다시 오셨네요. 반가워요.', '생년월일 8자리를 눌러 주세요.'],
            speech: ['다시 오셨네요. 반가워요.', '생년월일 여덟 자리를 눌러 주세요.'] },

  // 본인 확인 성공 — {name}은 ACC-03 응답의 display_name
  'G-04': { screen: ['{name} 님, 안녕하세요.', '무엇을 도와드릴까요?'], speech: 'same' },

  // 3탭 홈 첫 진입 — 세션당 1회만 (탭을 옮길 때마다 읽으면 시끄럽다)
  'G-05': { screen: ['아래에서 하나를 골라 주세요.'], speech: 'same' },

  // 손님(비회원)으로 계속
  'G-06': { screen: ['손님으로 보고 계세요.', '마을 소식은 그냥 보실 수 있어요.'], speech: 'same' },

  // 마무리
  'G-07': { screen: ['안녕히 가세요. 또 오세요.'], speech: 'same' },

  // SESSION_INVALID — 서버가 문장을 주지 않는 오류 2개 중 하나
  // 매핑표 v6.6 C-14 · Figma P-01. 문장 규칙(2문장·15자)보다 매핑표가 우선 — 10/12 결정
  'G-08': { screen: ['사용 시간이 끝났어요.', '안전을 위해 처음 화면으로 돌아갈게요.', '작성 중인 내용은 사라집니다.'], speech: 'same' },

  // SPEECH_SYNTHESIS_FAILED — 나머지 하나. ★ MVP에는 소리가 없어 발생하지 않는다
  'G-09': { screen: ['소리가 안 나와요.', '글자로 보여 드릴게요.'], speech: null },
};

/** {name} 자리를 채운다. 이름이 없으면 이름이 든 문장을 통째로 기본 문장으로 바꾼다. */
function fill(line, vars) {
  if (!line.includes('{name}')) return line;
  return vars.name ? line.replace('{name}', vars.name) : '안녕하세요.';
}

/** 화면 자막 줄과 음성으로 보낼 줄을 함께 만든다 */
export function feText(id, vars = {}) {
  const t = FE_TEXT[id];
  if (!t) throw new Error(`[fallbackText] 없는 문구 ID: ${id}`);
  const screen = t.screen.map((l) => fill(l, vars));
  // 소리 스위치는 speak() 만 본다. 여기선 음성 줄이 있는지만 가른다.
  const speech = t.speech === null
    ? null
    : (t.speech === 'same' ? screen : t.speech.map((l) => fill(l, vars)));
  return { screen, speech };
}

/** 세션 상태로 첫 인사 ID를 고른다 */
export function greetingId({ isNewSession, identityStatus }) {
  if (identityStatus === 'verified') return 'G-04';    // 이름 부르기
  if (identityStatus === 'unverified') return 'G-06';  // 손님 안내
  return isNewSession ? 'G-02' : 'G-03';               // 본인 확인 전
}
