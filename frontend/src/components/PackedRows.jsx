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
export default function PackedRows({ items, maxPerPage, gap = FEED_ROW_GAP, page, className, renderRow, onLayout }) {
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
      const next = packByHeight(heights, limit, gap, maxPerPage);
      setGroups((prev) => (sameGroups(prev, next) ? prev : next));
      const safe = Math.min(Math.max(0, page), Math.max(0, next.length - 1));
      // 왜: AI 가 「첫 번째 거」를 지금 쪽 맨 위로 세도록, 이번 쪽에 실제로 그린 순번을 알려 준다
      onLayout?.({ pages: Math.max(1, next.length), shown: (next[safe] || []).length, indexes: next[safe] || [] });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(host);
    return () => watch.disconnect();
  }, [items, maxPerPage, gap, page, onLayout]);

  const count = Math.max(1, groups.length);
  const safe = Math.min(Math.max(0, page), count - 1);
  const indexes = groups[safe] || [];

  return (
    <>
      <div className={className} ref={hostRef}>
        {/* 왜(11/16 FE-F09): 두 번째 값은 목록 전체 순번(0부터) — 검색 결과 번호 동그라미가 쪽을 넘겨도 이어지게 */}
        {indexes.map((index) => cloneElement(renderRow(items[index], index), { key: index }))}
      </div>
      <div className="photo-notice-measure" ref={measureRef} aria-hidden="true">
        {items.map((item, index) => cloneElement(renderRow(item, index), { key: `m-${index}` }))}
      </div>
    </>
  );
}
