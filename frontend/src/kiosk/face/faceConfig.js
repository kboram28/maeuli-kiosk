// 얼굴 화면 스위치와 시간. 현장에서는 이 파일과 .env 만 고친다.

/** true 일 때만 얼굴 화면으로 간다. 끄면 지금처럼 생년월일(A-02)이다. */
export const FACE_ON = import.meta.env.VITE_FACE_ON === 'true';

/** true 면 카메라 프로그램 없이 같은 순서를 시간으로 흉내 낸다. */
export const CAMERA_MOCK = import.meta.env.VITE_CAMERA_MOCK === 'true';

/** 카메라 프로그램 주소. 비우면 이 기기에서 띄운 기본 포트를 쓴다. */
export const CAMERA_WS_URL = import.meta.env.VITE_CAMERA_WS_URL || 'ws://127.0.0.1:8765/face';

/** 미리보기 주소. 비면 얼굴 그림만 보여 준다. 사진은 우리가 만들지 않는다. */
export const CAMERA_PREVIEW_URL = import.meta.env.VITE_CAMERA_PREVIEW_URL || '';

/** 서버가 받는 얼굴 숫자 개수. 이 길이가 아니면 요청하지 않는다. */
export const FACE_EMBEDDING_DIM = 512;

/** 정면을 유지하는 시간. 카메라 프로그램에 그대로 넘긴다. 10/13 결정. */
export const HOLD_MS = 3000;

/** 로그인 화면에서 이 시간 안에 결과가 없으면 번호 확인으로 간다. */
export const LOGIN_TIMEOUT_MS = 15000;

/** 등록 한 단계가 이 시간을 넘기면 「잘 안 되네요」를 보여 준다. */
export const STEP_TIMEOUT_MS = 20000;

/** 카메라 프로그램에 이 시간 안에 못 붙으면 카메라가 없는 것으로 본다. */
export const CONNECT_TIMEOUT_MS = 2000;

/** 같은 안내 문장은 이 시간 안에 다시 읽지 않는다. */
export const SPEAK_GAP_MS = 3000;

/** 길이 512의 유한한 숫자 배열인지. 저장하거나 출력하지 않고 모양만 본다. */
export function isValidEmbedding(arr) {
  if (!Array.isArray(arr) || arr.length !== FACE_EMBEDDING_DIM) return false;
  return arr.every((value) => typeof value === 'number' && Number.isFinite(value));
}
