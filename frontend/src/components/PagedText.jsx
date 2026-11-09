import { useLayoutEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { pageByLines } from '../kiosk/paging';
import DetailPager from './DetailPager';

// 11/09: 요약 칸 3줄(168) → 5줄(294 = 42×1.4×5, Figma S-05sp 「내용 요약 / 5줄 고정 칸」).
// 쪽 넘김은 칸 위에 겹친 작은 버튼(72×44) 대신 칸 아래 큰 버튼(DetailPager 240×96)으로 — 복지 상세와 같은 모양.
const SUMMARY_LINES = 5;
const FALLBACK_LINE = 58.8;

// 왜: 요약 칸 높이는 고정이다. 글을 자르지 않고 그 줄 수만큼만 쪽에 담는다.
export default function PagedText({ text, className = '' }) {
  const measureRef = useRef(null);
  const [pages, setPages] = useState([text || '']);
  const [page, setPage] = useState(0);
  const source = text || '';

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    // 줄 높이는 CSS에서 읽는다(글씨 크기를 바꿔도 줄 수 계산이 맞게).
    const lineHeight = parseFloat(window.getComputedStyle(el).lineHeight) || FALLBACK_LINE;
    const measure = (chunk) => {
      el.textContent = chunk;
      return Math.max(1, Math.round(el.scrollHeight / lineHeight));
    };
    const next = pageByLines(source, measure, SUMMARY_LINES);
    setPages(next);
    setPage(0);
  }, [source]);

  const count = Math.max(1, pages.length);
  const safe = Math.min(page, count - 1);
  const shown = pages[safe] || '';

  return (
    <>
      <div className={`nt-summary ${className}`.trim()}>
        <AccessibleText className="nt-text nt-summary-body">{shown}</AccessibleText>
        <div className="nt-summary-measure" ref={measureRef} aria-hidden="true" />
      </div>
      {count > 1 ? (
        <DetailPager page={safe} count={count} onPrev={() => setPage(safe - 1)} onNext={() => setPage(safe + 1)} />
      ) : null}
    </>
  );
}
