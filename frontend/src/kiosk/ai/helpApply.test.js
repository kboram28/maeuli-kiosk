import { describe, expect, it } from 'vitest';
import { helpAlreadyFromChat, helpApplyFromChat } from './helpApply';

describe('이미 지원한 품앗이 답', () => {
  it('같은 품앗이에 다시 지원했다는 답이면 팝업을 연다', () => {
    expect(helpAlreadyFromChat({ action: 'PUMASI_APPLY_FAILED', response: '이미 지원한 품앗이예요.' })).toBe(true);
    expect(helpAlreadyFromChat({ action: 'PUMASI_APPLY_DUPLICATE', response: '이미 이 품앗이에 지원하셨어요.' })).toBe(true);
  });

  it('같은 시간대의 다른 품앗이와 겹친 답이나 다른 실패는 빼 둔다', () => {
    expect(helpAlreadyFromChat({ action: 'PUMASI_APPLY_FAILED', response: '같은 시간에 이미 지원한 품앗이가 있어요.' })).toBe(false);
    expect(helpAlreadyFromChat({ action: 'PUMASI_APPLY_FAILED', response: '인원이 다 찼어요.' })).toBe(false);
  });
});

describe('품앗이 지원 상세로 열 대상', () => {
  it('목록에 품앗이가 하나면 그 날짜와 할 일을 연다', () => {
    expect(helpApplyFromChat({
      action: 'pumasi_apply_selection', // 지원할 품앗이를 고르는 중
      response: [
        '지금 지원할 수 있는 품앗이입니다.',
        '1. 마을회관 대청소 / 2026-10-11 / 종일 / 마을회관 / 남은 인원 5명',
        '어떤 품앗이에 지원하시겠어요?',
      ].join('\n'),
    })).toEqual({ task: '마을회관 대청소', workDate: '2026-10-11' });
  });

  it('옛 이름 PUMASI_APPLY_LIST 로 품앗이 하나가 와도 같은 결과를 연다', () => {
    expect(helpApplyFromChat({
      action: 'PUMASI_APPLY_LIST', // 별칭 표 없이 옛 이름이 바로 오는 경우
      response: [
        '지금 지원할 수 있는 품앗이입니다.',
        '1. 마을회관 대청소 / 2026-10-11 / 종일 / 마을회관 / 남은 인원 5명',
        '어떤 품앗이에 지원하시겠어요?',
      ].join('\n'),
    })).toEqual({ task: '마을회관 대청소', workDate: '2026-10-11' });
  });

  it('목록 단계에 번호가 같이 오고 품앗이가 둘이면 상세로 가지 않는다', () => {
    expect(helpApplyFromChat({
      action: 'pumasi_apply_selection', // 목록 단계
      help_request_id: 'HR-1',
      response: [
        '1. 마을회관 대청소 / 2026-10-11 / 종일 / 마을회관 / 남은 인원 5명',
        '2. 고추밭 정리 / 2026-10-12 / 오전 / 고추밭 / 남은 인원 2명',
        '어떤 품앗이에 지원하시겠어요?',
      ].join('\n'),
    })).toBeNull();
  });

  it('여러 개면 고르기 화면에 둔다', () => {
    expect(helpApplyFromChat({
      action: 'pumasi_apply_selection', // 지원할 품앗이를 고르는 중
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
