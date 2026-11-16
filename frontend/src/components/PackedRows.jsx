import { cloneElement, useLayoutEffect, useRef, useState } from 'react';
import { packByHeight, packGrouped } from '../kiosk/paging';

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

// 왜: 제목이 긴 공지가 있어도 스크롤 없이 보이게 (제목은 최대 2줄·넘치면 「…」 — 11/16 PM 확정)
// groupOf(index) 를 주면(11/16 FE-F09 통합 검색) renderRow 의 세 번째 값 { head } 로 분류 제목을 붙일 줄을 알려 준다.
//   쪽 첫 줄이거나 앞 줄과 분류가 다르면 head: true. 제목이 붙은 높이도 따로 재서 쪽을 나눈다.
export default function PackedRows({ items, maxPerPage, gap = FEED_ROW_GAP, page, className, renderRow, onLayout, groupOf }) {
  const hostRef = useRef(null);
  const measureRef = useRef(null);
  const headMeasureRef = useRef(null); // 왜(11/16 FE-F09): 분류 제목을 붙인 줄 높이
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
      const headMeasure = headMeasureRef.current;
      if (groupOf && headMeasure) {
        headMeasure.inert = true;
        headMeasure.style.width = `${host.clientWidth}px`;
      }
      const next = groupOf && headMeasure
        ? packGrouped(
          heights,
          [...headMeasure.children].map((node) => node.getBoundingClientRect().height),
          items.map((_, index) => groupOf(index)),
          limit,
          gap,
          maxPerPage,
        )
        : packByHeight(heights, limit, gap, maxPerPage);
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
  }, [items, maxPerPage, gap, page, onLayout, groupOf]);

  const count = Math.max(1, groups.length);
  const safe = Math.min(Math.max(0, page), count - 1);
  const indexes = groups[safe] || [];

  return (
    <>
      <div className={className} ref={hostRef}>
        {/* 왜(11/16 FE-F09): 두 번째 값은 목록 전체 순번(0부터) — 검색 결과 번호 동그라미가 쪽을 넘겨도 이어지게 */}
        {indexes.map((index, at) => cloneElement(renderRow(items[index], index, {
          // 왜(11/16 FE-F09): 쪽 첫 줄 또는 분류가 바뀌는 줄에만 분류 제목
          head: Boolean(groupOf) && (at === 0 || groupOf(index) !== groupOf(indexes[at - 1])),
        }), { key: index }))}
      </div>
      <div className="photo-notice-measure" ref={measureRef} aria-hidden="true">
        {items.map((item, index) => cloneElement(renderRow(item, index, { head: false }), { key: `m-${index}` }))}
      </div>
      {groupOf ? (
        <div className="photo-notice-measure" ref={headMeasureRef} aria-hidden="true">
          {items.map((item, index) => cloneElement(renderRow(item, index, { head: true }), { key: `h-${index}` }))}
        </div>
      ) : null}
    </>
  );
}
