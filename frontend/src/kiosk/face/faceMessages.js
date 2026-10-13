// 카메라 상태 코드와 단계 → 화면에 쓸 문장.
// title 은 화면과 소리, sub 는 화면에만 둔다.
// 「왼쪽」은 어르신 기준 왼쪽이다. 미리보기는 거울처럼 반전되므로 화면 왼쪽 화살표와 같다.

const NO_FACE = {
  title: '얼굴이 안 보여요. 카메라 쪽으로 와 주세요',
  sub: '',
};

const STATUS = {
  NO_FACE,
  TOO_FAR: { title: '조금 더 가까이 와 주세요', sub: '' },
  TOO_CLOSE: { title: '조금만 뒤로 가 주세요', sub: '' },
  MULTI_FACE: { title: '한 분만 화면에 나오게 해 주세요', sub: '' },
  OCCLUDED: { title: '모자나 마스크를 잠깐 벗어 주세요', sub: '' },
  TOO_DARK: { title: '얼굴이 어두워요. 밝은 쪽을 봐 주세요', sub: '' },
  MOVED: { title: '움직이셨어요. 다시 그대로 계세요', sub: '' },
  WRONG_ANGLE: { title: '조금만 더 돌려 주세요', sub: '' },
  TOO_MUCH_ANGLE: { title: '너무 많이 돌리셨어요. 조금만 돌아오세요', sub: '' },
  HOLDING: { title: '그대로 계세요', sub: '' },
  CAMERA_ERROR: { title: '카메라가 준비되지 않았어요', sub: '번호로 확인할게요' },
};

const LINES = {
  LOGIN_START: { title: '카메라를 봐 주세요', sub: '얼굴을 동그라미 안에 맞춰 주세요' },
  VERIFYING: { title: '확인하고 있어요', sub: '' },
  FACE_FAILED: { title: '얼굴로 확인이 안 됐어요', sub: '번호로 확인할게요' },
  LOGIN_TIMEOUT: { title: '번호로 확인할게요', sub: '' },
  STEP_front: { title: '정면을 봐 주세요', sub: '3초만 그대로 계세요' },
  STEP_left: { title: '고개를 왼쪽으로 살짝 돌려 주세요', sub: '' },
  STEP_right: { title: '이번엔 오른쪽으로 살짝 돌려 주세요', sub: '' },
  STEP_DONE: { title: '잘 됐어요', sub: '' },
  SAVING: { title: '등록하고 있어요', sub: '' },
  REGISTERED: { title: '얼굴 등록이 끝났어요', sub: '다음부터는 카메라만 보시면 돼요' },
  STEP_SLOW: { title: '잘 안 되네요', sub: '다시 해 볼까요?' },
  SAVE_FAILED: { title: '등록이 안 됐어요', sub: '다시 해 볼까요?' },
};

/** 모르는 상태 코드는 얼굴이 안 보이는 안내로 돌린다. */
export function statusCopy(code) {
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
  'MOVED',
  'WRONG_ANGLE',
  'TOO_MUCH_ANGLE',
  'CAMERA_ERROR',
]);
