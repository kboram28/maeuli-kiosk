import { describe, expect, it } from 'vitest';
import { noticeDetailFields } from '../detailText';
import { welfareDeadlineLine, welfareDetailRows } from './welfareDetailRows';

const row = (item, label) => welfareDetailRows(item).find((line) => line.label === label).value;

describe('복지 상세 줄', () => {
  it('신청 기간은 날짜가 있으면 날짜, 없으면 원문, 둘 다 없으면 안내 없음', () => {
    expect(row({ application_start: '2026-08-31', application_end: '2026-10-30' }, '신청 기간')).toBe('8월 31일 ~ 10월 30일');
    expect(row({ application_period_text: '상시 신청' }, '신청 기간')).toBe('상시 신청');
    expect(row({}, '신청 기간')).toBe('안내 없음');
  });

  it('문의는 받은 기관·전화만 잇고, 없으면 안내 없음', () => {
    expect(row({ contact_org: 'A', contact_phone: 'B' }, '문의')).toBe('A · B');
    expect(row({ contact_phone: 'B' }, '문의')).toBe('B');
    expect(row({ contact_org: 'A' }, '문의')).toBe('A');
    expect(row({}, '문의')).toBe('안내 없음');
  });

  it('어디는 장소가 없으면 안내 없음이고 담당 부서로 채우지 않는다', () => {
    expect(row({ contact_place: null, contact_org: '해보면사무소' }, '어디')).toBe('안내 없음');
  });

  it('빨간 줄은 신청 마감일이 있을 때만 있다', () => {
    expect(welfareDeadlineLine({ application_end: '2026-10-30' })).toMatch(/^신청 마감 /);
    expect(welfareDeadlineLine({})).toBe('');
    expect(welfareDeadlineLine({ application_period_text: '상시 신청' })).toBe('');
  });
});

describe('공지 상세 줄', () => {
  it('문의가 여섯 번째이고, not_stated 는 안내 없음', () => {
    const lines = noticeDetailFields({ contact: 'not_stated', preparation: '신분증' }, '10월 7일 수요일');
    expect(lines.map((line) => line.label)).toEqual(['언제', '어디', '대상', '준비', '신청', '문의']);
    expect(lines[5].value).toBe('안내 없음');
    expect(lines[3].value).toBe('신분증');
  });
});