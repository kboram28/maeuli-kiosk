import { cloneElement, useLayoutEffect, useRef, useState } from 'react';
import { packByHeight } from '../kiosk/paging';

export const FEED_ROW_GAP = 16;

function sameGroups(left, right) {
  if (left.length !== right.length) return false;
  return left.every((row, index) => row.length === right[index].length && row.every((value, at) => value === right[index][at]));
}

function chunk(length, size) {
  if (!length) return [[]];
  const pages = [];
  for (let start = 0; start < length; start += size) {
    const bucket = [];
    for (let index = start; index < Math.min(length, start + size); index += 1) bucket.push(index);
    pages.push(bucket);
  }
  return pages;
}

// 왜: 제목이 긴 공지가 있어도 스크롤 없이, 글자 손실 없이 모두 보이게
// reserveWhenPaged: 여러 쪽일 때만 아래에 비워 둘 높이(쪽 넘김 자리). 한 쪽에 다 들어가면 칸 전체를 쓴다. 기본 0 = 예전 그대로
export default function PackedRows({ items, maxPerPage, gap = FEED_ROW_GAP, page, className, renderRow, onLayout, reserveWhenPaged = 0 }) {
  const hostRef = useRef(null);
  const measureRef = useRef(null);
  const [groups, setGroups] = useState(() => chunk(items.length, maxPerPage));

  useLayoutEffect(() => {
    const host = hostRef.current;
    const measure = measureRef.current;
    if (!host || !measure) return undefined;
    const read = () => {
      const limit = host.clientHeight;
      if (!limit) return;
      measure.inert = true;
      measure.style.width = `${host.clientWidth}px`;
      const heights = [...measure.children].map((node) => node.getBoundingClientRect().height);
      let next = packByHeight(heights, limit, gap, maxPerPage);
      // 왜: 한 쪽뿐이면 쪽 넘김이 안 보이니 그 자리까지 카드를 둔다(Figma S-24 · 11/06). 여러 쪽이면 쪽 넘김 자리를 빼고 다시 나눈다
      if (reserveWhenPaged > 0 && next.length > 1) next = packByHeight(heights, limit - reserveWhenPaged, gap, maxPerPage);
      setGroups((prev) => (sameGroups(prev, next) ? prev : next));
      const safe = Math.min(Math.max(0, page), Math.max(0, next.length - 1));
      onLayout?.({ pages: Math.max(1, next.length), shown: (next[safe] || []).length });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(host);
    return () => watch.disconnect();
  }, [items, maxPerPage, gap, page, onLayout, reserveWhenPaged]);

  const count = Math.max(1, groups.length);
  const safe = Math.min(Math.max(0, page), count - 1);
  const indexes = groups[safe] || [];

  return (
    <>
      <div className={className} ref={hostRef}>
        {indexes.map((index) => cloneElement(renderRow(items[index]), { key: index }))}
      </div>
      <div className="photo-notice-measure" ref={measureRef} aria-hidden="true">
        {items.map((item, index) => cloneElement(renderRow(item), { key: `m-${index}` }))}
      </div>
    </>
  );
}
