import { describe, expect, it } from 'vitest';
import { helpApplyFromChat } from './helpApply';

describe('품앗이 지원 상세로 열 대상', () => {
  it('목록에 품앗이가 하나면 그 날짜와 할 일을 연다', () => {
    expect(helpApplyFromChat({
      action: 'PUMASI_APPLY_LIST',
      response: [
        '지금 지원할 수 있는 품앗이입니다.',
        '1. 마을회관 대청소 / 2026-10-11 / 종일 / 마을회관 / 남은 인원 5명',
        '어떤 품앗이에 지원하시겠어요?',
      ].join('\n'),
    })).toEqual({ task: '마을회관 대청소', workDate: '2026-10-11' });
  });

  it('여러 개면 고르기 화면에 둔다', () => {
    expect(helpApplyFromChat({
      action: 'PUMASI_APPLY_LIST',
      response: [
        '1. 마을회관 대청소 / 2026-10-11 / 종일 / 마을회관 / 남은 인원 5명',
        '2. 고추밭 정리 / 2026-10-12 / 오전 / 고추밭 / 남은 인원 2명',
        '어떤 품앗이에 지원하시겠어요?',
      ].join('\n'),
    })).toBeNull();
  });

  it('지원할지 묻는 답이면 그 품앗이 상세로 연다', () => {
    expect(helpApplyFromChat({
      action: 'pumasi_apply_confirm',
      help_request_id: 'HR-1',
      response: "'마을회관 대청소' 품앗이에 지원하시겠어요?\n날짜: 2026-10-11",
    })).toEqual({ id: 'HR-1', task: '', workDate: '' });
  });
});
