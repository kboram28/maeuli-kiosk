import { describe, expect, it } from 'vitest';
import { helpDraftFromAi } from './helpDraftFromAi';

describe('helpDraftFromAi 시간', () => {
  it('시간대만 오면 시작·끝·시간대를 넣지 않는다', () => {
    const draft = helpDraftFromAi({ pumasi_request_state: { time_slot: 'MORNING' } });
    expect(draft?.startTime).toBeUndefined();
    expect(draft?.endTime).toBeUndefined();
    expect(draft?.timeSlot).toBeUndefined();
  });
  it('시작·끝이 오면 그 시간을 쓴다', () => {
    const draft = helpDraftFromAi({
      pumasi_request_state: { start_time: '10:00', end_time: '11:00', time_slot: 'MORNING' },
    });
    expect(draft.startTime).toBe('10:00');
    expect(draft.endTime).toBe('11:00');
  });
});
