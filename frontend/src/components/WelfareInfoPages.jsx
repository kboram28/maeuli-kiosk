import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { clearDetailPages, setDetailPages } from '../kiosk/ai/screenContext';
import { PAGE_TURN, on } from '../kiosk/events';
import { guideText } from '../kiosk/detailText';
import { pageWelfareRows } from '../kiosk/welfarePaging';
import { logger } from '../logging';
import DetailPager from './DetailPager';

// 복지 상세(W-02) 항목 칸 — 11/09 A안 (Figma S-31p 1쪽 · S-31p2 2쪽).
// 이름 220 | 내용 628 한 줄에 나란히. 항목 칸은 515 고정, 넘치면 쪽을 나눈다(스크롤 없음).
const INFO_LIMIT = 515;
const INFO_GAP = 28;
const FALLBACK_LINE = 58.8; // 42 × 1.4 — 스타일을 못 읽을 때만 쓴다

// voicePaging: 말로 쪽 넘기기를 받을지. 기본 false — C-02 공지 요약은 이번에 켜지 않는다.
// voiceScreen: 지금 쪽을 AI 에 알릴 화면 코드 (예: 'W-02')
export default function WelfareInfoPages({ rows, voicePaging = false, voiceScreen = null }) {
  const measureRef = useRef(null);
  // 왜(11/11): 빈 값도 줄을 남긴다. 재기 전에는 「안내 없음」으로 채워 둔다.
  const [pages, setPages] = useState(() => [rows.map((row) => ({ ...row, value: guideText(row.value) }))]);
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

  // 말로 쪽 넘기기 — DetailPager [이전]/[다음]과 같은 동작. 첫 쪽·끝 쪽에서는 그대로.
  useEffect(() => {
    if (!voicePaging) return undefined;
    return on(PAGE_TURN, (event) => {
      const dir = event.detail?.dir === -1 ? -1 : 1;
      setPage((current) => {
        const bounded = Math.min(current, count - 1);
        const next = Math.min(count - 1, Math.max(0, bounded + dir));
        logger.info('voice_page_turn', { screen: voiceScreen, dir, from: bounded, to: next, page_count: count });
        return next;
      });
    });
  }, [voicePaging, voiceScreen, count]);

  // 왜(11/11): AI 는 요청에 page_count 가 있어야 「다음 장으로」를 쪽 넘기기로 고른다.
  //   상세는 항목 ID 목록이 없으므로 visible_ids 없이 page·page_count 만 알린다.
  //   쪽이 1개여도 page_count 1 을 보내야 AI 가 「이 화면은 넘길 쪽이 없어요」로 답한다.
  useEffect(() => {
    if (!voicePaging || !voiceScreen) return undefined;
    setDetailPages({ screen: voiceScreen, page: safe, pageCount: count });
    return () => clearDetailPages(voiceScreen); // [요약 보기] 전환·화면 떠남이면 지운다
  }, [voicePaging, voiceScreen, safe, count]);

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
