import idleIcon from '../assets/photo/ai-status/ai-status-idle.svg?url';
import listeningIcon from '../assets/photo/ai-status/ai-status-listening.svg?url';
import processingIcon from '../assets/photo/ai-status/ai-status-processing.svg?url';
import speakingIcon from '../assets/photo/ai-status/ai-status-speaking.svg?url';

/** 들어온 상태 이름을 idle · listen · process · speak 네 개로 맞춘다. */
export function normalizeAiStatus(status) {
  // done·recheck 는 전용 그림이 없어 대기·생각하는 중으로 합친다.
  if (status === 'done') return 'idle';
  if (status === 'recheck') return 'process';
  if (status === 'idle' || status === 'listen' || status === 'process' || status === 'speak') return status;
  // 빈 값이나 모르는 이름은 대기 그림으로 둔다.
  return 'idle';
}

/* 상태 → 그림 주소. import 는 ?url 이라 SVG 안의 style·id 가 그대로 남는다. */
export const AI_STATUS_ICON = {
  idle: idleIcon,
  listen: listeningIcon,
  // 10/23 생각하는 중 전용 그림
  process: processingIcon,
  speak: speakingIcon,
};

/** normalizeAiStatus 를 거친 뒤 그림 주소를 찾는다. */
export function getAiStatusIcon(status) {
  return AI_STATUS_ICON[normalizeAiStatus(status)];
}

// 상태가 바뀔 때 빈칸이 생기지 않게, 이 파일이 처음 불릴 때 네 그림을 한 번만 받아 둔다.
// 테스트 실행기에는 Image 가 없어 브라우저에서만 미리 받는다.
if (typeof Image !== 'undefined') {
  [...new Set(Object.values(AI_STATUS_ICON))].forEach((src) => {
    const image = new Image();
    image.src = src;
  });
}
