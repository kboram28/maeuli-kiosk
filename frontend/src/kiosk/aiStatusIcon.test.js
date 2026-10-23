import { describe, expect, it } from 'vitest';
import idleIcon from '../assets/photo/ai-status/ai-status-idle.svg?url';
import listeningIcon from '../assets/photo/ai-status/ai-status-listening.svg?url';
import processingIcon from '../assets/photo/ai-status/ai-status-processing.svg?url';
import speakingIcon from '../assets/photo/ai-status/ai-status-speaking.svg?url';
import { getAiStatusIcon } from './aiStatusIcon';

describe('getAiStatusIcon', () => {
  it('done 은 대기 그림을 쓴다', () => {
    expect(getAiStatusIcon('done')).toBe(idleIcon);
  });

  it('recheck 는 생각하는 중과 같고, 생각하는 중은 전용 그림이다', () => {
    expect(getAiStatusIcon('recheck')).toBe(getAiStatusIcon('process'));
    expect(getAiStatusIcon('process')).toBe(processingIcon);
  });

  it('이상한 값과 빈 값은 대기 그림이다', () => {
    expect(getAiStatusIcon('nope')).toBe(idleIcon);
    expect(getAiStatusIcon('')).toBe(idleIcon);
    expect(getAiStatusIcon(undefined)).toBe(idleIcon);
  });

  it('listen 과 speak 는 각자 그림이다', () => {
    expect(getAiStatusIcon('listen')).toBe(listeningIcon);
    expect(getAiStatusIcon('speak')).toBe(speakingIcon);
  });
});
