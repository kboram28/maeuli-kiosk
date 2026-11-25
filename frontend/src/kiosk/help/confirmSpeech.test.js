// E-08 진입 안내 문장 시험 — AI 재질문과 같은 문장인지, FE 정규식이 알아보는지, 화면에 없는 [확인]을 말하지 않는지.
import { describe, expect, it } from 'vitest';
import { confirmSpokenLines } from './confirmSpeech';

const item = { task: '고추밭 고추 따기', work_date: '2026-11-26', start_time: '09:00', end_time: '12:00', place: '마을회관', place_detail: '앞마당' };

describe('confirmSpokenLines (E-08 진입 안내)', () => {
  it('제목·날짜·시간·장소를 AI 재질문과 같은 꼴로 읽는다', () => {
    const lines = confirmSpokenLines(item);
    expect(lines[0]).toBe("'고추밭 고추 따기' 품앗이에 지원하시겠어요?");
    expect(lines[1]).toMatch(/^11월 26일/); // 2026-11-26 을 그대로 읽지 않는다
    expect(lines[1]).toContain('마을회관 (앞마당)');
    expect(lines[2]).toBe('맞으면 신청하기를 눌러 주세요');
  });
  it('helpApply.js 가 쓰는 정규식으로 제목을 알아본다', () => {
    expect(confirmSpokenLines(item)[0].match(/'([^']+)'\s*품앗이에 지원하시겠어요/)[1]).toBe('고추밭 고추 따기');
  });
  it('화면에 없는 [확인] 버튼을 말하지 않는다', () => {
    expect(confirmSpokenLines(item).join(' ')).not.toMatch(/확인을 눌러/);
  });
  it('날짜·시간·장소가 없으면 빈 줄을 넣지 않는다', () => {
    expect(confirmSpokenLines({ task: '풀 뽑기' })).toEqual(["'풀 뽑기' 품앗이에 지원하시겠어요?", '맞으면 신청하기를 눌러 주세요']);
  });
  it('시간이 겹치면 기존 겹침 안내를 그대로 읽는다', () => {
    expect(confirmSpokenLines(item, true)).toEqual(['같은 시간에 신청한 일이 있어요', '두 품앗이의 시간이 겹쳐요. 하나를 골라 주세요.']);
  });
});
