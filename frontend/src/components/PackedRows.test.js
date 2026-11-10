// @vitest-environment jsdom
// PackedRows 가 이번 쪽에 그린 순번을 onLayout.indexes 로 알려 주는지 본다.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PackedRows from './PackedRows';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('PackedRows 이번 쪽 순번', () => {
  let host;
  let root;

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    vi.restoreAllMocks();
  });

  it('칸 높이에 맞게 묶은 이번 쪽 순번을 onLayout 에 넘긴다', async () => {
    // 줄 높이 100, 칸 300, 간격 16 → 한 쪽에 2개. page × 3 이 아니다.
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 100, width: 800, top: 0, left: 0, bottom: 100, right: 800, x: 0, y: 0, toJSON() { return {}; },
    });

    const layouts = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(createElement(PackedRows, {
        items: ['가', '나', '다', '라'],
        maxPerPage: 3,
        page: 1,
        renderRow: (item) => createElement('div', null, item),
        onLayout: (layout) => layouts.push(layout),
      }));
    });

    expect(layouts.at(-1)).toEqual({ pages: 2, shown: 2, indexes: [2, 3] });
  });
});
