// 카메라 상태 코드와 단계 → 화면에 쓸 문장.
// title 은 화면과 소리, sub 는 화면에만 둔다.
// 「왼쪽」은 어르신 기준 왼쪽이다. 미리보기는 거울처럼 반전되므로 화면 왼쪽 화살표와 같다.

const NO_FACE = {
  title: '얼굴이 안 보여요. 카메라 쪽으로 와 주세요',
  sub: '',
};

// 위아래는 LOOKING_UP / LOOKING_DOWN 으로 따로 온다(10/15). WRONG_ANGLE 은 좌우 각도만
const WRONG_ANGLE = {
  front: { title: '정면을 바라봐 주세요', sub: '' },
  left: { title: '왼쪽으로 고개를 조금 더 돌려 주세요', sub: '' },
  right: { title: '오른쪽으로 고개를 조금 더 돌려 주세요', sub: '' },
};

const STATUS = {
  NO_FACE,
  TOO_FAR: { title: '조금 더 가까이 와 주세요', sub: '' },
  TOO_CLOSE: { title: '조금만 뒤로 가 주세요', sub: '' },
  MULTI_FACE: { title: '한 분만 화면에 나오게 해 주세요', sub: '' },
  // AI 10/13 — 가림은 정확히 못 잡아서 흐릿할 때도 이 코드를 쓴다
  OCCLUDED: { title: '얼굴이 흐릿해요. 잠깐 그대로 계세요', sub: '모자나 마스크가 있으면 잠깐 벗어 주세요' },
  TOO_DARK: { title: '얼굴이 어두워요. 밝은 쪽을 봐 주세요', sub: '' },
  // 빛이 너무 세서 얼굴이 하얗게 날아갈 때 (BE·AI 10/15 추가)
  TOO_BRIGHT: { title: '빛이 너무 강해요', sub: '조금 옆으로 서 주세요' },
  MOVED: { title: '움직이셨어요. 다시 그대로 계세요', sub: '' },
  TOO_MUCH_ANGLE: { title: '고개를 너무 돌리셨어요', sub: '조금만 돌아오세요' },
  // ★ 코드는 「지금 고개 상태」, 문구는 「해야 할 행동」이라 방향이 반대다. 헷갈려서 바꾸지 말 것.
  // 고개를 위로 들고 있음 → 숙이라고 안내 (BE·AI 10/15)
  LOOKING_UP: { title: '고개를 조금 숙여 주세요', sub: '' },
  // 고개를 아래로 숙이고 있음 → 들라고 안내 (BE·AI 10/15)
  LOOKING_DOWN: { title: '고개를 조금 들어 주세요', sub: '' },
  // AI 10/14 — --liveness 켰을 때만 옴. 조명 때문에 진짜 사람에게도 가끔 뜸
  NOT_LIVE: { title: '카메라를 직접 봐 주세요', sub: '사진이나 화면은 안 돼요' },
  HOLDING: { title: '그대로 계세요', sub: '' },
  CAMERA_ERROR: { title: '카메라가 준비되지 않았어요', sub: '번호로 확인할게요' },
  CAMERA_OFF: { title: '카메라가 꺼져 있어요', sub: '번호로 확인할게요' },
};

const LINES = {
  LOGIN_START: { title: '카메라를 봐 주세요', sub: '얼굴을 동그라미 안에 맞춰 주세요' },
  PREPARING: { title: '카메라를 준비하고 있어요', sub: '잠시만 기다려 주세요' },
  VERIFYING: { title: '확인하고 있어요', sub: '' },
  FACE_RETRY: { title: '얼굴로 확인이 안 됐어요', sub: '한 번 더 볼게요' },
  FACE_FAILED: { title: '얼굴로 확인이 안 됐어요', sub: '번호로 확인할게요' },
  LOGIN_TIMEOUT: { title: '번호로 확인할게요', sub: '' },
  STEP_front: { title: '정면을 봐 주세요', sub: '3초만 그대로 계세요' },
  STEP_left: { title: '고개를 왼쪽으로 살짝 돌려 주세요', sub: '' },
  STEP_right: { title: '이번엔 오른쪽으로 살짝 돌려 주세요', sub: '' },
  STEP_DONE: { title: '잘 됐어요', sub: '' },
  SAVING: { title: '등록하고 있어요', sub: '' },
  REGISTERED: { title: '얼굴 등록이 끝났어요', sub: '다음부터는 카메라만 보시면 돼요' },
  REREGISTERED: { title: '얼굴을 다시 등록했어요', sub: '다음부터는 새 얼굴로 확인해요' },
  STEP_SLOW: { title: '잘 안 되네요', sub: '다시 해 볼까요?' },
  SAVE_FAILED: { title: '등록이 안 됐어요', sub: '다시 해 볼까요?' },
  // 서버 문장 「번호로 다시 확인해 주세요.」는 읽지 않는다.
  // 같은 세션에서 번호 확인을 다시 하면 409 ALREADY_VERIFIED 라, 바로 되는 것처럼 오해를 준다. 10/14
  PIN_REQUIRED: {
    title: '얼굴을 바꾸거나 지우려면 번호로 로그인해 주세요',
    sub: '로그아웃한 뒤 다시 로그인할 때 [번호로 확인하기]를 눌러 주세요',
  },
};

/** 모르는 상태 코드는 얼굴이 안 보이는 안내로 돌린다. step 이 없으면 정면 문구다. */
export function statusCopy(code, step) {
  if (code === 'WRONG_ANGLE') return WRONG_ANGLE[step] || WRONG_ANGLE.front;
  return STATUS[code] || NO_FACE;
}

/** 로그인·등록 단계에서 쓰는 고정 문장. */
export function lineCopy(key) {
  return LINES[key] || NO_FACE;
}

/** 동그라미를 주황으로 둘 상태. 유지 중(HOLDING)은 여기 없다. */
export const WARN_CODES = new Set([
  'NO_FACE',
  'TOO_FAR',
  'TOO_CLOSE',
  'MULTI_FACE',
  'OCCLUDED',
  'TOO_DARK',
  'TOO_BRIGHT',
  'MOVED',
  'WRONG_ANGLE',
  // WRONG_ANGLE 이 주황이라 위아래 고개도 같이 주황으로 둔다
  'LOOKING_UP',
  'LOOKING_DOWN',
  'TOO_MUCH_ANGLE',
  'NOT_LIVE',
  'CAMERA_ERROR',
  'CAMERA_OFF',
]);
