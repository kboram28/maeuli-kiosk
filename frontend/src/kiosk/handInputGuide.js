// 번호(전화번호·생년월일) 화면의 「손으로 눌러 주세요」 안내 — 11/25 Back 시험 4번 · Figma 시안 S-06p·S-36b·S-36k·S-37b·S-37k
// 왜: 번호 화면은 남이 듣지 않게 마이크를 끄는데(TOUCH_ONLY_SCREENS·회원가입 키패드),
//     안내가 「눌러 주세요」뿐이라 어르신이 번호를 말로 하려다 막혔다. 회원가입은 이름을 말로 받은 바로 뒤라 더 헷갈렸다.
// 화면 글은 짧게, 소리는 까닭(「다른 사람이 들을 수 있어서」)을 앞에 붙여 읽는다 (11/25 동동 확정).

/** 소리로만 붙이는 까닭 — 화면에는 쓰지 않는다 */
const WHY = '다른 사람이 들을 수 있어서, ';

// screen = 제목 아래 안내 줄(PhotoShell guide) · speech = 그 화면에서 한 번 읽는 문장
export const HAND_INPUT_GUIDE = {
  // A-02 로그인 전화번호 (Figma S-06p)
  loginPhone: {
    screen: '번호는 말하지 말고 손으로 눌러 주세요.',
    speech: `${WHY}번호는 말하지 말고 손으로 눌러 주세요.`,
  },
  // A-11 회원가입 — 이름 뒤 생년월일 [입력하기] 안내 (Figma S-36b)
  birthForm: {
    screen: '생년월일은 [입력하기]를 손으로 눌러 주세요.',
    speech: `${WHY}생년월일은 입력하기 버튼을 손으로 눌러 주세요.`,
  },
  // A-11 회원가입 — 생년월일 키패드 (Figma S-36k)
  birthPad: {
    screen: '생년월일은 말하지 말고 손으로 눌러 주세요.',
    speech: `${WHY}생년월일은 말하지 말고 손으로 눌러 주세요.`,
  },
  // A-12 회원가입 — 성별 뒤 연락처 [입력하기] 안내 (Figma S-37b)
  phoneForm: {
    screen: '번호는 [입력하기]를 손으로 눌러 주세요.',
    speech: `${WHY}번호는 입력하기 버튼을 손으로 눌러 주세요.`,
  },
  // A-12 회원가입 — 연락처 키패드 (Figma S-37k)
  phonePad: {
    screen: '번호는 말하지 말고 손으로 눌러 주세요.',
    speech: `${WHY}번호는 말하지 말고 손으로 눌러 주세요.`,
  },
};

/**
 * 회원가입 화면 상태 → 손 입력 안내 (없으면 null).
 * SignupScreen 의 제목·안내 갈래와 같은 조건이다. 비밀번호(3단계)·이름/성별 듣는 중·다 적은 뒤에는 null.
 * @param {{step:number, phase:string, born:boolean, hasGender:boolean, hasPhone:boolean}} s
 */
export function signupHandGuide({ step, phase, born, hasGender, hasPhone }) {
  if (step === 1) {
    if (phase === 'pad') return HAND_INPUT_GUIDE.birthPad;
    // 이름을 듣는 중(listen)이면 아직 말로 하는 단계라 안내하지 않는다
    if (phase === 'form' && !born) return HAND_INPUT_GUIDE.birthForm;
    return null;
  }
  if (step === 2) {
    if (phase === 'pad') return HAND_INPUT_GUIDE.phonePad;
    // 성별을 듣는 중(성별 아직 없음)이면 말로 하는 단계 · 번호를 이미 적었으면 「잘 적었어요」 단계
    if (phase === 'listen' && !hasGender) return null;
    if (!hasPhone) return HAND_INPUT_GUIDE.phoneForm;
    return null;
  }
  return null;
}
