import { useLayoutEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { pageWelfareRows } from '../kiosk/welfarePaging';
import DetailPager from './DetailPager';

// 복지 상세(W-02) 항목 칸 — 11/09 A안 (Figma S-31p 1쪽 · S-31p2 2쪽).
// 이름 220 | 내용 628 한 줄에 나란히. 항목 칸은 515 고정, 넘치면 쪽을 나눈다(스크롤 없음).
const INFO_LIMIT = 515;
const INFO_GAP = 28;
const FALLBACK_LINE = 58.8; // 42 × 1.4 — 스타일을 못 읽을 때만 쓴다

export default function WelfareInfoPages({ rows }) {
  const measureRef = useRef(null);
  const [pages, setPages] = useState(() => [rows.filter((row) => row.value)]);
  const [page, setPage] = useState(0);
  // 왜: rows 배열은 그릴 때마다 새로 만들어지므로 글 내용으로 다시 잴지 정한다.
  const contentKey = rows.map((row) => `${row.label}\u0000${row.value || ''}`).join('\u0001');

  useLayoutEffect(() => {
    const probe = measureRef.current;
    if (!probe) return;
    const lineHeight = parseFloat(window.getComputedStyle(probe).lineHeight) || FALLBACK_LINE;
    // 숨긴 칸에 글을 넣어 실제 줄 수를 잰다(화면 배율과 상관없이 CSS 크기 기준).
    const linesOf = (text) => {
      probe.textContent = text;
      return Math.max(1, Math.round(probe.scrollHeight / lineHeight));
    };
    setPages(pageWelfareRows(rows, linesOf, { lineHeight, limit: INFO_LIMIT, gap: INFO_GAP }));
    setPage(0); // 다른 사업으로 바뀌면 1쪽부터
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  const count = Math.max(1, pages.length);
  const safe = Math.min(page, count - 1);
  const shown = pages[safe] || [];

  return (
    <>
      <div className="welfare-info-rows">
        {shown.map((row, index) => (
          <div className="welfare-row" key={`${safe}-${index}-${row.label}`}>
            <AccessibleText className="welfare-label">{row.label}</AccessibleText>
            <AccessibleText className="welfare-value">{row.value}</AccessibleText>
          </div>
        ))}
        <div className="welfare-measure" ref={measureRef} aria-hidden="true" />
      </div>
      {count > 1 ? (
        <DetailPager page={safe} count={count} onPrev={() => setPage(safe - 1)} onNext={() => setPage(safe + 1)} />
      ) : null}
    </>
  );
}
