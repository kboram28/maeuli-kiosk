import { describe, expect, it } from 'vitest';
import { clockText, crossesMidnight, hour12, isPm, isValidRange, normalizeTime, periodLabel, periodOf, rangeText, slotForRange, stepHour, stepMinute } from './recruitTime';

// 품앗이 모집 시작·끝 시간 (11/09 — 오전·오후·하루 버튼 삭제)
describe('recruitTime', () => {
  it('시간 글자를 HH:MM 으로 맞춘다', () => {
    expect(normalizeTime('8:00')).toBe('08:00');
    expect(normalizeTime('15:30:00')).toBe('15:30');
    expect(normalizeTime('25:00')).toBeNull();
  });

  it('▲▼: 시는 한 시간씩 돌고, 분은 10분씩 그 시 안에서 돈다', () => {
    expect(stepHour('23:00', 1)).toBe('00:00');
    expect(stepHour('00:30', -1)).toBe('23:30');
    expect(stepMinute('07:50', 1)).toBe('07:00');
    expect(stepMinute('07:00', -1)).toBe('07:50');
  });

  it('같은 시간은 안 되고, 다음 날로 넘기는 것은 저녁 6시 이후 시작만 된다', () => {
    expect(isValidRange('08:00', '15:00')).toBe(true);
    expect(isValidRange('15:00', '15:00')).toBe(false);
    expect(isValidRange('23:00', '04:00')).toBe(true); // 양계장 밤 일 — 다음 날 새벽 4시
    expect(crossesMidnight('23:00', '04:00')).toBe(true);
    expect(isValidRange('07:00', '06:00')).toBe(false); // 아침 7시~다음 날 6시는 잘못 맞춘 것으로 본다
  });

  it('서버 시간대는 예전 「시간 정하기」 규칙으로 계산한다', () => {
    expect(slotForRange('07:00', '12:00')).toBe('MORNING');
    expect(slotForRange('19:00', '22:00')).toBe('AFTERNOON'); // 밤 일도 서버 칸이 생기기 전에는 오후로 들어간다
    expect(slotForRange('08:00', '15:00')).toBe('ALL_DAY');
    expect(slotForRange('23:00', '04:00')).toBe('AFTERNOON'); // 자정 넘김도 「저녁」 값이 생기기 전엔 오후
  });

  it('오전 AM · 오후 PM 두 가지 — 12시를 넘으면 저절로 바뀐다', () => {
    expect([periodLabel('11:00'), periodLabel(stepHour('11:00', 1))]).toEqual(['오전 AM', '오후 PM']); // 정오
    expect([periodLabel('23:00'), periodLabel(stepHour('23:00', 1))]).toEqual(['오후 PM', '오전 AM']); // 자정
    expect([isPm('12:00'), isPm('00:30'), hour12('23:00'), hour12('00:30')]).toEqual([true, false, '11', '12']);
  });

  it('읽는 글자는 오전·오후, 12시 두 경우만 낮·밤', () => {
    expect(clockText('07:00')).toBe('오전 7시');
    expect(clockText('19:30')).toBe('오후 7시 30분');
    expect(clockText('12:00')).toBe('낮 12시');
    expect(clockText('00:00')).toBe('밤 12시');
    expect(clockText('04:00')).toBe('오전 4시');
    expect(rangeText('08:00', '15:00')).toBe('오전 8시 ~ 오후 3시');
    expect(rangeText('23:00', '04:00')).toBe('오후 11시 ~ 다음 날 오전 4시');
    expect(rangeText('19:00', '00:00')).toBe('오후 7시 ~ 밤 12시'); // 자정에 끝나면 다음 날 아님
  });
});
