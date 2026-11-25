// 듣기 숫자와 목록은 전부 여기만 둔다. 현장에서는 이 파일만 고친다.
// 왜: 버튼만 쓰는 화면 목록은 화면(components)도 읽어야 해서 keywordConfig 에 둔다. 화면은 voice 를 가져오면 안 된다(boundaries.test)
import { BUTTON_ONLY_SCREENS } from '../ai/keywordConfig';

/** false 면 마이크를 열지 않는다. 비우거나 true 면 말을 듣는다. */
export const VOICE_ON = import.meta.env.VITE_VOICE_ON !== 'false';

/** 이 크기(0~1 RMS)를 넘으면 말로 본다. 처음은 0.02, 현장에서 맞춘다. */
export const SPEECH_LEVEL = 0.02;

/** 이 시간보다 길게 크면 말이 시작된 것이다. */
export const SPEECH_START_MS = 200;

/** 말이 시작된 뒤 이 시간만큼 조용하면 녹음을 끝낸다. */
export const SILENCE_END_MS = 1200;

/** 듣기 시작 뒤 이 시간 동안 말이 없으면 멈춘다. */
export const NO_SPEECH_MS = 8000;

/** 한 번 녹음의 최대 길이. */
export const MAX_MS = 15000;

/** 터치 뒤 손을 떼고 이 시간이 지나면 다시 듣는다. */
export const TOUCH_RESUME_MS = 3000;

/** 전화번호 · 비밀번호 · 얼굴 화면 + 버튼만 쓰는 화면. 이 목록 화면은 마이크를 끈다. 번호도 남이 들으면 안 된다. */
// 11/25: K-02·K-03(키오스크 연습)은 손으로 눌러 보는 연습이라 마이크를 끈다
export const TOUCH_ONLY_SCREENS = ['A-02', 'A-03', 'A-06', 'A-07', 'A-08', 'A-13', 'K-02', 'K-03', ...BUTTON_ONLY_SCREENS];
