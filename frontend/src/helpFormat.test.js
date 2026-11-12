import { describe, expect, it } from 'vitest';
import {
  applySavedRecruitDraft, helpSortMinutes, helpTimesOverlap, helpTimeText,
} from './helpFormat';

const at = (start, end, slot) => ({ start_time: start, end_time: end, time_slot: slot });

describe('helpTimeText', () => {
  it('시작·끝이 있으면 실제 시간', () => {
    expect(helpTimeText({ start_time: '10:00', end_time: '11:00' })).toBe('오전 10시 ~ 오전 11시');
    expect(helpTimeText({ start_time: '23:00', end_time: '04:00', time_slot: { code: 'EVENING' } })).toBe('오후 11시 ~ 다음 날 오전 4시');
    expect(helpTimeText({ start_time: '19:00', end_time: '00:00' })).toBe('오후 7시 ~ 밤 12시');
  });
  it('시간이 없으면 시간대 글자만. 저녁은 오후, 종일은 하루', () => {
    expect(helpTimeText({ time_slot: { code: 'EVENING', label: '저녁' } })).toBe('오후');
    expect(helpTimeText({ time_slot: { code: 'ALL_DAY', label: '종일' } })).toBe('하루');
    expect(helpTimeText({ time_slot: 'MORNING' })).toBe('오전');
    expect(helpTimeText({ time_slot: { code: 'UNKNOWN' } })).toBe('');
  });
});

describe('helpTimesOverlap', () => {
  it('실제 시간으로 겹침을 본다', () => {
    expect(helpTimesOverlap(at('09:00', '11:00'), at('10:00', '12:00'))).toBe(true);
    expect(helpTimesOverlap(at('09:00', '11:00'), at('11:00', '13:00'))).toBe(false);
    // 자정을 넘기는 일과 겹치는 경우 — 23:00~다음 날 04:00 과 22:00~23:30 은 23시대에 겹친다 (11/12)
    expect(helpTimesOverlap(at('23:00', '04:00'), at('22:00', '23:30'))).toBe(true);
    // 같은 날 01:00~03:00 은 밤 일이 시작하기 전(그날 새벽)이라 겹치지 않는다 — 서버 help_rules.pumasi_times_overlap 과 같음 (11/12)
    expect(helpTimesOverlap(at('23:00', '04:00'), at('01:00', '03:00'))).toBe(false);
  });
  it('시간이 없으면 시간대로 본다. 하루와 저녁은 안 겹친다', () => {
    expect(helpTimesOverlap(
      { time_slot: { code: 'ALL_DAY' } },
      { time_slot: { code: 'EVENING' } },
    )).toBe(false);
    expect(helpTimesOverlap(
      { time_slot: { code: 'MORNING' } },
      { time_slot: { code: 'ALL_DAY' } },
    )).toBe(true);
    expect(helpTimesOverlap(
      at('09:00', '11:00', { code: 'MORNING' }),
      { time_slot: { code: 'AFTERNOON' } },
    )).toBe(false);
  });
});

describe('홈 카드 정렬용 시작 시각', () => {
  it('같은 날은 09:00, 시간 없는 오후, 18:00 순', () => {
    const rows = [
      { start_time: '18:00', end_time: '20:00' },
      { start_time: '09:00', end_time: '11:00' },
      { time_slot: { code: 'AFTERNOON' } },
    ];
    const sorted = [...rows].sort((a, b) => helpSortMinutes(a) - helpSortMinutes(b));
    expect(sorted.map(helpSortMinutes)).toEqual([9 * 60, 13 * 60, 18 * 60]);
  });
});

describe('readDraft 시간대만 있는 옛 초안', () => {
  it('시작·끝을 13:00·17:00 으로 채우지 않고 비운다', () => {
    const draft = applySavedRecruitDraft(
      { startTime: '07:00', endTime: '12:00', timeSlot: 'MORNING' },
      { timeSlot: 'AFTERNOON' },
    );
    expect(draft.startTime).toBe('');
    expect(draft.endTime).toBe('');
    expect(draft.startTime).not.toBe('13:00');
    expect(draft.endTime).not.toBe('17:00');
  });
});
