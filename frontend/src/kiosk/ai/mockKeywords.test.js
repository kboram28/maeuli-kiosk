import { describe, expect, it } from 'vitest';
import { mockKeywords } from './mockKeywords';

describe('임시 키워드', () => {
  it('이장님 공지는 기간·분류·분야와 공지 의도를 준다', async () => {
    const turn = await mockKeywords('이번 주 이장님 공지가 뭐야?');
    expect(turn.intent).toBe('NOTICE_BROWSE');
    expect(turn.keywords.map((item) => [item.type, item.value, item.word])).toEqual([
      ['date_range', null, '이번 주'],
      ['notice_category', 'VILLAGE_HEAD', '이장님'],
      ['domain', 'NOTICE', '공지'],
    ]);
    expect(turn.keywords.map((item) => [item.start, item.end])).toEqual([[0, 4], [5, 8], [9, 11]]);
  });

  it('장터 문장은 기간·장터·물건·수량을 나온 순서로 준다', async () => {
    const turn = await mockKeywords('나 이번 주 장터에서 계란 한 판, 라면 1봉지 사고 싶어');
    expect(turn.intent).toBe('MARKET_PURCHASE');
    expect(turn.keywords.map((item) => [item.type, item.value ?? item.word])).toEqual([
      ['date_range', '이번 주'],
      ['domain', 'MARKET'],
      ['entity', '계란'],
      ['quantity', '1판'],
      ['entity', '라면'],
      ['quantity', '1봉지'],
    ]);
    const starts = turn.keywords.map((item) => item.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('공지를 신청 방법처럼 물으면 공지 질문이다', async () => {
    const turn = await mockKeywords('이 공지 언제까지야?');
    expect(turn.intent).toBe('NOTICE_QUESTION');
    expect(turn.keywords.some((item) => item.type === 'domain' && item.value === 'NOTICE')).toBe(true);
  });

  it('품앗이 결과 보고는 결과 보고 의도이다', async () => {
    const turn = await mockKeywords('품앗이 결과 보고할래');
    expect(turn.intent).toBe('PUMASI_RESULT_REPORT');
    expect(turn.keywords.map((item) => item.word)).toContain('품앗이');
  });

  it('버스 시간은 짧은 말과 나누지 않고 분류 하나다', async () => {
    const turn = await mockKeywords('버스 시간 알려줘');
    expect(turn.keywords.map((item) => [item.type, item.value, item.word])).toEqual([
      ['notice_category', 'BUS', '버스 시간'],
    ]);
  });

  it('계란 하나는 수량으로 보지 않는다', async () => {
    const turn = await mockKeywords('계란 하나');
    expect(turn.keywords.some((item) => item.type === 'quantity')).toBe(false);
    expect(turn.keywords.map((item) => item.word)).toEqual(['계란']);
  });

  it('월과 일이 붙은 날짜는 하루로 잡고 취소는 칩이 아니다', async () => {
    const turn = await mockKeywords('11월 7일 계란 취소해 줘');
    const dates = turn.keywords.filter((item) => item.type === 'date_range');
    expect(dates.map((item) => item.word)).toEqual(['11월 7일']);
    expect(turn.keywords.some((item) => item.word === '7일')).toBe(false);
    expect(turn.keywords.some((item) => item.type === 'entity' && item.word === '계란')).toBe(true);
    expect(turn.keywords.some((item) => item.word === '취소')).toBe(false);
  });

  it('9월 30일도 하루로 잡는다', async () => {
    const turn = await mockKeywords('9월 30일');
    expect(turn.keywords.filter((item) => item.type === 'date_range').map((item) => item.word)).toEqual(['9월 30일']);
  });

  it('2번은 번호 칩이고 값은 2다', async () => {
    const turn = await mockKeywords('2번');
    expect(turn.keywords.map((item) => [item.type, item.word, item.value])).toEqual([
      ['choice', '2번', '2'],
    ]);
  });

  it('두 번째는 번호 칩이고 값은 2다', async () => {
    const turn = await mockKeywords('두 번째 거');
    const choice = turn.keywords.find((item) => item.type === 'choice');
    expect(choice?.word).toBe('두 번째');
    expect(choice?.value).toBe('2');
  });

  it('번지 주소는 번호가 아니다', async () => {
    const turn = await mockKeywords('2번지 감자밭');
    expect(turn.keywords.some((item) => item.type === 'choice')).toBe(false);
  });

  it('한 번은 번호가 아니다', async () => {
    const turn = await mockKeywords('한 번 더 말할게');
    expect(turn.keywords.some((item) => item.type === 'choice')).toBe(false);
  });

  it('요일과 실제 날짜가 다르면 확인 질문을 붙인다', async () => {
    const now = new Date('2026-11-04T12:00:00+09:00');
    const turn = await mockKeywords('7일 수요일 마을회관 제초', { now });
    expect(turn.confirm_text).toBe('7일은 토요일이에요. 맞나요?');
    expect(turn.date_check.text).toBe('7일 수요일');
    expect(turn.date_check.date).toBe('2026-11-07');
  });

  it('요일과 실제 날짜가 같으면 확인 질문이 없다', async () => {
    const now = new Date('2026-11-04T12:00:00+09:00');
    const turn = await mockKeywords('11월 7일 토요일 제초', { now });
    expect(turn.confirm_text).toBeUndefined();
    expect(turn.date_check).toBeUndefined();
  });

  it('요일 없이 날짜만 있으면 확인 질문이 없다', async () => {
    const now = new Date('2026-11-04T12:00:00+09:00');
    const turn = await mockKeywords('7일 마을회관 제초', { now });
    expect(turn.confirm_text).toBeUndefined();
    expect(turn.date_check).toBeUndefined();
  });
});
