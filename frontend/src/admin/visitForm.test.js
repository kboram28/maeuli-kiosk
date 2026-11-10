// src/admin/visitForm.test.js — 방문 일정 만들기·고치기·취소 계산 (Figma MB-05 · 05b · 06)
import { describe, expect, it } from 'vitest';
import {
  addDays, autoDeadline, buildCancelBody, buildCreateBodies, buildEditBody, canEditVisit, checkCreate, checkEdit,
  deadlineText, editFormFrom, kioskPreview, orderedMemberCount, placeTimeLine, weekdayText,
} from './visitForm';

// 기준 시각: 2026-11-10(화) 15:00 서울
const NOW = new Date('2026-11-10T06:00:00Z');
const TODAY = '2026-11-10';
const base = (patch = {}) => ({
  villageIds: ['V1'], visitDate: '2026-11-17', places: { V1: '마을회관 앞' }, times: { V1: '오전 10시쯤' },
  deadlineMode: 'auto', deadlineDate: '', deadlineTime: '18:00', ...patch,
});

describe('날짜 계산', () => {
  it('자동 마감 = 방문 2일 전 18시 (서울)', () => {
    expect(autoDeadline('2026-11-17')).toBe('2026-11-15T18:00:00+09:00');
    expect(deadlineText(autoDeadline('2026-11-17'))).toBe('11/15(일) 18:00');
  });
  it('달이 바뀌어도 맞게 뺀다', () => {
    expect(addDays('2026-12-01', -2)).toBe('2026-11-29');
  });
  it('요일 글자', () => {
    expect(weekdayText('2026-11-17')).toBe('화요일');
    expect(weekdayText('')).toBe('');
  });
});

describe('키오스크 미리보기', () => {
  it('날짜 · 받는 곳 · 시간 · 돈은 받을 때 내요', () => {
    const p = kioskPreview('2026-11-17', '마을회관 앞', '오전 10시쯤');
    expect(p.title).toBe('11월 17일 화요일 받아요');
    expect(p.sub).toBe('마을회관 앞 · 오전 10시쯤 · 돈은 받을 때 내요');
    expect(p.long).toBe(false);
  });
  it('시간 앞 요일은 뗀다 (키오스크와 같은 규칙)', () => {
    expect(placeTimeLine('경로당 앞', '다음 주 화요일 오후 2시')).toBe('경로당 앞 · 오후 2시');
  });
  it('받는 곳·시간이 21자를 넘으면 잘림 표시', () => {
    expect(kioskPreview('2026-11-17', '마을회관 앞 주차장 옆 정자 아래, 비가 오면', '오후 2시').long).toBe(true);
  });
});

describe('만들기 검사 (MB-05 · 05b)', () => {
  it('다 맞으면 오류 0', () => {
    expect(checkCreate(base(), { today: TODAY, now: NOW }).count).toBe(0);
  });
  it('마을을 안 고르면 막음', () => {
    expect(checkCreate(base({ villageIds: [] }), { today: TODAY, now: NOW }).errors.villages).toBeTruthy();
  });
  it('받는 곳 빈칸 · 100자 넘으면 막음', () => {
    expect(checkCreate(base({ places: { V1: '  ' } }), { today: TODAY, now: NOW }).errors['place:V1']).toBe('받는 곳을 적어 주세요.');
    expect(checkCreate(base({ places: { V1: '가'.repeat(101) } }), { today: TODAY, now: NOW }).errors['place:V1']).toMatch(/100자/);
    expect(checkCreate(base({ places: { V1: '가'.repeat(100) } }), { today: TODAY, now: NOW }).count).toBe(0);
  });
  it('시간이 12자를 넘으면 노란 안내만 (막지 않음)', () => {
    const r = checkCreate(base({ times: { V1: '오후 2시부터 상품 수령 가능' } }), { today: TODAY, now: NOW });
    expect(r.count).toBe(0);
    expect(r.warns['time:V1']).toMatch(/조금 길어요/);
  });
  it('방문일이 너무 가까우면 자동 마감이 지나 막음 — 방문일·마감 두 칸 (MB-05b)', () => {
    const r = checkCreate(base({ visitDate: '2026-11-11' }), { today: TODAY, now: NOW });   // 자동 마감 11/09 18:00
    expect(r.errors.visitDate).toMatch(/자동 마감\(11\/09\(월\) 18:00\)이 이미 지났어요/);
    expect(r.errors.deadline).toMatch(/직접 정하기/);
    expect(r.count).toBe(2);
  });
  it('직접 정한 마감이 지금보다 뒤 · 방문일 전이면 통과', () => {
    const r = checkCreate(base({ visitDate: '2026-11-11', deadlineMode: 'manual', deadlineDate: '2026-11-10', deadlineTime: '20:00' }),
      { today: TODAY, now: NOW });
    expect(r.count).toBe(0);
  });
  it('직접 정한 마감이 방문일보다 늦으면 막음', () => {
    const r = checkCreate(base({ deadlineMode: 'manual', deadlineDate: '2026-11-18', deadlineTime: '09:00' }), { today: TODAY, now: NOW });
    expect(r.errors.deadline).toBe('마감은 방문일 전으로 넣어 주세요.');
  });
  it('지난 날짜는 막음', () => {
    expect(checkCreate(base({ visitDate: '2026-11-09' }), { today: TODAY, now: NOW }).errors.visitDate).toMatch(/지난 날짜/);
  });
  it('같은 날 방문이 있으면 노란 안내', () => {
    const r = checkCreate(base(), { today: TODAY, now: NOW, sameDayVisits: [{ visit_id: 'x' }] });
    expect(r.count).toBe(0);
    expect(r.warns.visitDate).toMatch(/이미 방문 일정이 1개/);
  });
});

describe('만들기 본문', () => {
  it('마을마다 1개 · 받는 곳·시간은 그 마을 것 · 자동 마감이면 마감 칸을 안 보냄', () => {
    const bodies = buildCreateBodies(base({
      villageIds: ['V1', 'V2'], places: { V1: '마을회관 앞 ', V2: '경로당 앞' }, times: { V1: '오전 10시쯤', V2: '' },
    }), { martId: 'MART-001', martName: '가상마트' });
    expect(bodies).toEqual([
      { mart_id: 'MART-001', mart_name: '가상마트', village_ids: ['V1'], visit_date: '2026-11-17',
        pickup_place: '마을회관 앞', arrival_time_text: '오전 10시쯤' },
      { mart_id: 'MART-001', mart_name: '가상마트', village_ids: ['V2'], visit_date: '2026-11-17',
        pickup_place: '경로당 앞', arrival_time_text: null },
    ]);
  });
  it('직접 정한 마감은 +09:00 을 붙여 보냄 (안 붙이면 서버가 UTC 로 읽음)', () => {
    const [b] = buildCreateBodies(base({ deadlineMode: 'manual', deadlineDate: '2026-11-14', deadlineTime: '12:00' }),
      { martId: 'M', martName: null });
    expect(b.order_deadline_at).toBe('2026-11-14T12:00:00+09:00');
  });
});

describe('고치기 (MB-06)', () => {
  const visit = { visit_id: 'VS-1', visit_date: '2026-11-17', pickup_place: '마을회관 앞', arrival_time_text: '오전 10시쯤',
    order_deadline_at: '2026-11-15T18:00:00+09:00', status: { code: 'OPEN', label: '요청 받는 중' } };

  it('처음엔 바뀐 칸 없음 → 저장 꺼짐', () => {
    const r = checkEdit(editFormFrom(visit), visit, { now: NOW });
    expect(r.changed).toEqual([]);
    expect(r.count).toBe(0);
  });
  it('받는 곳만 바꾸면 그 칸만 보냄', () => {
    const form = { ...editFormFrom(visit), place: '경로당 앞' };
    expect(checkEdit(form, visit, { now: NOW }).changed).toEqual(['받는 곳']);
    expect(buildEditBody(form, visit)).toEqual({ pickup_place: '경로당 앞' });
  });
  it('시간을 지우면 빈 글자로 보냄 (null 은 서버가 「안 바꿈」으로 봄)', () => {
    expect(buildEditBody({ ...editFormFrom(visit), time: '' }, visit)).toEqual({ arrival_time_text: '' });
  });
  it('마감을 직접 바꾸면 +09:00 시각으로 보냄 · 같은 시각이면 안 보냄', () => {
    const same = { ...editFormFrom(visit), deadlineMode: 'manual' };
    expect(buildEditBody(same, visit)).toEqual({});
    const moved = { ...same, deadlineDate: '2026-11-16', deadlineTime: '12:00' };
    expect(buildEditBody(moved, visit)).toEqual({ order_deadline_at: '2026-11-16T12:00:00+09:00' });
    expect(checkEdit(moved, visit, { now: NOW }).changed).toEqual(['요청 마감']);
  });
  it('받는 곳을 비우면 막음', () => {
    expect(checkEdit({ ...editFormFrom(visit), place: '' }, visit, { now: NOW }).errors.place).toBeTruthy();
  });
  it('방문 완료·취소는 고칠 수 없음', () => {
    expect(canEditVisit(visit)).toBe(true);
    expect(canEditVisit({ ...visit, status: { code: 'CLOSED' } })).toBe(true);
    expect(canEditVisit({ ...visit, status: { code: 'DONE' } })).toBe(false);
    expect(canEditVisit({ ...visit, status: { code: 'CANCELLED' } })).toBe(false);
  });
});

describe('취소 · 주민 수', () => {
  it('취소 본문 = CANCELLED + 이유(앞뒤 빈칸 뺌)', () => {
    expect(buildCancelBody(' 트럭 고장 ')).toEqual({ visit_status: 'CANCELLED', cancel_reason: '트럭 고장' });
  });
  it('같은 주민의 여러 주문은 1명으로', () => {
    expect(orderedMemberCount([{ member_id: 'a' }, { member_id: 'a' }, { member_id: 'b' }])).toBe(2);
  });
});
