// @vitest-environment jsdom
// 품앗이 지원 후보 목록 저장 — searched_help_ids (11/20)
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHelpSearch, orderByIds, readHelpSearch, sameTask, saveHelpSearch } from './helpSearch';
import { goToScreen } from '../../screenFlow';

describe('후보 목록 저장', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('읽어 준 순서 그대로 저장하고, 같은 ID는 첫 자리만 남긴다', () => {
    saveHelpSearch(['HR011', 'HR014', 'HR011']);
    expect(readHelpSearch().ids).toEqual(['HR011', 'HR014']);
  });

  it('null 은 지난 후보를 지우지 않고, 빈 배열은 0건으로 저장한다', () => {
    saveHelpSearch(['HR011']);
    saveHelpSearch(null);
    expect(readHelpSearch().ids).toEqual(['HR011']);
    saveHelpSearch([]);
    expect(readHelpSearch().ids).toEqual([]);
    clearHelpSearch();
    expect(readHelpSearch()).toBeNull();
  });

  it('함께하기(E-06~E-09) 안에서는 남고, 밖으로 가면 지운다', () => {
    saveHelpSearch(['HR011', 'HR014']);
    goToScreen('E-07');
    goToScreen('E-08');
    goToScreen('E-06');
    expect(readHelpSearch().ids).toEqual(['HR011', 'HR014']);
    goToScreen('E-01');
    expect(readHelpSearch()).toBeNull();
  });

  it('후보 순서대로 모집을 고르고, 목록에 없으면 따로 조회한 것에서, 둘 다 없으면 뺀다', () => {
    const items = [{ help_request_id: 'HR014', task: '풀 뽑기' }, { help_request_id: 'HR020', task: '의자 정리' }];
    const extra = { HR011: { help_request_id: 'HR011', task: '풀 뽑기' }, HR099: null };
    expect(orderByIds(['HR011', 'HR014', 'HR099'], items, extra).map((x) => x.help_request_id)).toEqual(['HR011', 'HR014']);
  });

  it('할 일이 모두 같을 때만 이름을 돌려준다', () => {
    expect(sameTask([{ task: '풀 뽑기' }, { task: '풀 뽑기' }])).toBe('풀 뽑기');
    expect(sameTask([{ task: '풀 뽑기' }, { task: '의자 정리' }])).toBeNull();
    expect(sameTask([])).toBeNull();
  });
});
