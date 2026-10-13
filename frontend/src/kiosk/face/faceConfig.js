// 얼굴 화면 스위치와 시간. 현장에서는 이 파일과 .env 만 고친다.

/** true 일 때만 얼굴 화면으로 간다. 끄면 지금처럼 생년월일(A-02)이다. */
export const FACE_ON = import.meta.env.VITE_FACE_ON === 'true';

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

/** 카메라 프로그램에 이 시간 안에 못 붙으면 카메라가 꺼진 것으로 본다. */
export const CONNECT_TIMEOUT_MS = 2000;

/** 카메라 프로그램은 연결 직후 모델을 불러오고 ready 를 보낸다. 이 시간 안에 안 오면 카메라 없음. FE 제안값 */
export const READY_TIMEOUT_MS = 15000;

/** 같은 안내 문장은 이 시간 안에 다시 읽지 않는다. */
export const SPEAK_GAP_MS = 3000;

/** 한 세션에서 얼굴 401(FACE_FAILED)을 이만큼 받으면 번호로. BE 10/13 */
export const FACE_MAX_FAILS = 3;

/** 길이 512의 유한한 숫자 배열인지. 저장하거나 출력하지 않고 모양만 본다. */
export function isValidEmbedding(arr) {
  if (!Array.isArray(arr) || arr.length !== FACE_EMBEDDING_DIM) return false;
  return arr.every((value) => typeof value === 'number' && Number.isFinite(value));
}
