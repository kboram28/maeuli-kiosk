import { useLayoutEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { pageByLines } from '../kiosk/paging';
import HelpPress from './HelpPress';

const SUMMARY_LINES = 3;
const SUMMARY_LINE_PX = 56;

// 왜: 요약 칸은 168(56×3)으로 고정이다. 글을 자르지 않고 그 줄 수만큼만 쪽에 담는다.
export default function PagedText({ text, className = '' }) {
  const measureRef = useRef(null);
  const [pages, setPages] = useState([text || '']);
  const [page, setPage] = useState(0);
  const source = text || '';

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const measure = (chunk) => {
      el.textContent = chunk;
      return Math.max(1, Math.ceil(el.scrollHeight / SUMMARY_LINE_PX));
    };
    const next = pageByLines(source, measure, SUMMARY_LINES);
    setPages(next);
    setPage(0);
  }, [source]);

  const count = Math.max(1, pages.length);
  const safe = Math.min(page, count - 1);
  const shown = pages[safe] || '';

  return (
    <div className={`nt-summary ${className}`.trim()}>
      <AccessibleText className="nt-text nt-summary-body">{shown}</AccessibleText>
      <div className="nt-summary-measure" ref={measureRef} aria-hidden="true" />
      {count > 1 ? (
        <div className="nt-summary-pager">
          <HelpPress className="photo-notice-page" label="이전" disabled={safe <= 0} onActivate={() => setPage(safe - 1)} />
          <AccessibleText className="photo-notice-page-label">{`${safe + 1}/${count}`}</AccessibleText>
          <HelpPress className="photo-notice-page" label="다음" disabled={safe >= count - 1} onActivate={() => setPage(safe + 1)} />
        </div>
      ) : null}
    </div>
  );
}
