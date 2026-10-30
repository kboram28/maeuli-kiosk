// 얼굴 화면 스위치와 시간. 현장에서는 이 파일과 .env 만 고친다.

/** true 일 때만 얼굴 화면으로 간다. 끄면 지금처럼 전화번호(A-02)이다. */
export const FACE_ON = import.meta.env.VITE_FACE_ON === 'true';

// 대기 화면 자동 얼굴 로그인. FACE_ON 이 켜져 있고 이 값이 'false' 가 아니면 켠다.
export const FACE_AUTO_ON = FACE_ON && import.meta.env.VITE_FACE_AUTO_ON !== 'false';
// 세션이 끝난 뒤 같은 사람이 바로 다시 로그인되지 않게, 얼굴이 이만큼 안 보여야 다시 시도한다.
export const IDLE_LEAVE_MS = 2000;
// 대기 화면에서 카메라가 꺼져 있으면 이 간격으로 조용히 다시 붙는다.
export const IDLE_CAMERA_RETRY_MS = 30000;

// 본인 확인된 세션에서 자리 비움을 지켜본다. FACE_ON 이 켜져 있고 이 값이 'false' 가 아니면 켠다.
export const LEAVE_WATCH_ON = FACE_ON && import.meta.env.VITE_FACE_LEAVE_ON !== 'false';
// 왜: 한 번 깜빡 NO_FACE 가 와도 바로 로그아웃으로 가지 않게 1.5초 기다린다(FE 임시값, 현장에서 맞춤)
export const LEAVE_HIDE_MS = 1500;
// 얼굴이 없는 상태가 이 시간 동안 이어지면 묻지 않고 로그아웃한다.
export const LEAVE_END_MS = 10000;
// 서버 오류 뒤 다시 지켜보기까지 쉬는 시간.
export const IDLE_ERROR_PAUSE_MS = 5000;
// 세션 종료 뒤 대기 화면으로 올 때 남기는 표시(sessionStorage 키).
export const FACE_NEED_LEAVE_KEY = 'kiosk-face-need-leave';

/** true 면 카메라 프로그램 없이 같은 순서를 시간으로 흉내 낸다. 목에는 영상이 없다. */
export const CAMERA_MOCK = import.meta.env.VITE_CAMERA_MOCK === 'true';

/** 카메라 프로그램 주소. 비우면 이 기기에서 띄운 기본 포트를 쓴다. */
export const CAMERA_WS_URL = import.meta.env.VITE_CAMERA_WS_URL || 'ws://127.0.0.1:8765/face';

/**
 * 미리보기 주소. 환경변수가 있으면 그 값.
 * 카메라 프로그램이 원본 영상을 준다(AI 10/13). 거울처럼 보이는 건 화면 CSS가 한다.
 * 목 모드에서는 이 주소를 쓰지 않고 그림만 보여 준다.
 */
export const CAMERA_PREVIEW_URL = import.meta.env.VITE_CAMERA_PREVIEW_URL || 'http://127.0.0.1:8765/preview.mjpg';

/** 서버가 받는 얼굴 숫자 개수. 이 길이가 아니면 요청하지 않는다. */
export const FACE_EMBEDDING_DIM = 512;

/** 정면을 유지하는 시간. 카메라 프로그램에 그대로 넘긴다. 카메라는 3초 고정으로 센다. */
export const HOLD_MS = 3000;

/** 로그인 화면에서 이 시간 안에 결과가 없으면 번호 확인으로 간다. ready 뒤에 센다. */
export const LOGIN_TIMEOUT_MS = 15000;

/** 등록 한 단계가 이 시간을 넘기면 「잘 안 되네요」를 보여 준다. ready 뒤에 센다. */
export const STEP_TIMEOUT_MS = 20000;

/** 한 번 연결 시도의 한도. 이 안에 소켓이 안 열리면 바로 포기하지 않고 다시 붙는다. 10/14 */
export const CONNECT_TIMEOUT_MS = 2000;

/** 연결이 거절되면 이만큼 쉬고 다시 붙는다. 켜지는 중인 프로그램에 바로 또 두드리지 않으려고. 10/14 */
export const CONNECT_RETRY_MS = 1500;

/**
 * 연결 시도와 ready 를 합친 전체 한도.
 * PC를 켜자마자 카메라 프로그램이 늦게 뜰 수 있어, 한 번의 2초로 끊지 않는다(AI 10/14).
 */
export const CAMERA_START_LIMIT_MS = 15000;

/** 같은 안내 문장은 이 시간 안에 다시 읽지 않는다. */
export const SPEAK_GAP_MS = 3000;

/**
 * 한 세션에서 얼굴 401(FACE_FAILED)을 이만큼 받으면 번호로. BE 10/13
 * 세션 기준(프론트) · 단말 기준(서버)은 따로. 10/14
 */
export const FACE_MAX_FAILS = 3;

/** 길이 512의 유한한 숫자 배열인지. 저장하거나 출력하지 않고 모양만 본다. */
export function isValidEmbedding(arr) {
  if (!Array.isArray(arr) || arr.length !== FACE_EMBEDDING_DIM) return false;
  return arr.every((value) => typeof value === 'number' && Number.isFinite(value));
}
