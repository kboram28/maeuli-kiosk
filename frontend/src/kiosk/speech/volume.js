// 소리 5단계. 3단계가 지금까지 듣던 크기(1.0)다. 4·5는 그보다 크게. 10/21
// 단계는 sessionStorage 에만 둔다. resetKiosk 가 세션을 비우면 다음 사람은 다시 3단계다.

export const VOLUME_GAINS = { 1: 0.4, 2: 0.7, 3: 1.0, 4: 1.4, 5: 1.8 };
export const DEFAULT_VOLUME_LEVEL = 3;
const STORAGE_KEY = 'kiosk-volume-level';

let audioContext = null;
let warned = false;
let currentAudio = null;
const routed = new WeakMap();

export function clampVolumeLevel(level) {
  const n = Number(level);
  return VOLUME_GAINS[n] ? n : DEFAULT_VOLUME_LEVEL;
}

export function getVolumeLevel() {
  if (typeof window === 'undefined') return DEFAULT_VOLUME_LEVEL;
  return clampVolumeLevel(window.sessionStorage.getItem(STORAGE_KEY));
}

function warnOnce() {
  if (warned) return;
  warned = true;
  console.warn('소리를 더 키우지 못해 기본 크기로 둡니다.');
}

function context() {
  if (audioContext) return audioContext;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    warnOnce();
    return null;
  }
  try {
    audioContext = new AudioCtx();
    return audioContext;
  } catch {
    warnOnce();
    return null;
  }
}

/** 첫 터치에서 한 번만 깨운다. 재생마다 새 AudioContext 를 만들지 않는다. */
export function resumeVolumeContext() {
  const ctx = audioContext || context();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

/** 지금 읽는 소리. 단계를 바꾸면 이 소리의 크기도 바로 바꾼다. */
export function setVolumeTarget(audio) {
  currentAudio = audio;
}

export function applyElementVolume(audio) {
  if (!audio) return;
  const gainValue = VOLUME_GAINS[getVolumeLevel()] ?? 1;
  const existing = routed.get(audio);
  // 1.0 이하는 요소 볼륨으로 충분하다. 한 번 키운 소리는 그래프에 붙어 있으므로 게인으로만 줄인다.
  if (gainValue <= 1 && !existing) {
    audio.volume = gainValue;
    return;
  }
  try {
    const ctx = context();
    if (!ctx) {
      audio.volume = 1;
      return;
    }
    let gain = existing;
    if (!gain) {
      const source = ctx.createMediaElementSource(audio);
      gain = ctx.createGain();
      source.connect(gain);
      gain.connect(ctx.destination);
      routed.set(audio, gain);
    }
    audio.volume = 1;
    gain.gain.value = gainValue;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {
    warnOnce();
    audio.volume = Math.min(1, gainValue);
  }
}

export function setVolumeLevel(level) {
  const next = clampVolumeLevel(level);
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(STORAGE_KEY, String(next));
  }
  applyElementVolume(currentAudio);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kiosk-volume', { detail: { level: next } }));
  }
  return next;
}

export function changeVolume(delta) {
  const current = getVolumeLevel();
  const next = Math.min(5, Math.max(1, current + delta));
  return setVolumeLevel(next);
}
