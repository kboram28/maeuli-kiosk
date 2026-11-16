// 통합 검색 쪽 나누기(11/16 FE-F09) — 분류 제목이 붙는 줄은 그 높이로 센다
import { describe, expect, it } from 'vitest';
import { packGrouped } from './paging';

describe('분류 제목을 넣어 쪽 나누기', () => {
  it('높이가 넉넉하면 3줄씩 나누고, 쪽 첫 줄은 언제나 제목을 붙인다', () => {
    const keys = ['LOCAL_GOV', 'LOCAL_GOV', 'VILLAGE_HEAD', 'VILLAGE_HEAD', 'WELFARE', 'WELFARE', 'WELFARE'];
    const pages = packGrouped(keys.map(() => 200), keys.map(() => 260), keys, 10000, 12, 3);
    expect(pages).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
  });

  it('분류가 바뀌어 제목이 붙으면 그만큼 높아져 넘치는 줄은 다음 쪽으로 간다', () => {
    const keys = ['LOCAL_GOV', 'VILLAGE_HEAD', 'WELFARE'];
    // 260 + 12 + 260 = 532 → 셋째 줄(제목 붙음)을 더하면 804 > 760 이라 다음 쪽
    expect(packGrouped([200, 200, 200], [260, 260, 260], keys, 760, 12, 3)).toEqual([[0, 1], [2]]);
  });

  it('같은 분류가 이어지면 제목 없는 높이로 센다', () => {
    const keys = ['WELFARE', 'WELFARE', 'WELFARE'];
    // 260 + 12 + 200 + 12 + 200 = 684 ≤ 760
    expect(packGrouped([200, 200, 200], [260, 260, 260], keys, 760, 12, 3)).toEqual([[0, 1, 2]]);
  });

  it('줄이 없으면 빈 쪽 하나', () => {
    expect(packGrouped([], [], [], 760, 12, 3)).toEqual([[]]);
  });
});
