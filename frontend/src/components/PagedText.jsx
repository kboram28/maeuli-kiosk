import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { clearDetailPages, setDetailPages } from '../kiosk/ai/screenContext';
import { PAGE_TURN, on } from '../kiosk/events';
import { pageByLines } from '../kiosk/paging';
import { logger } from '../logging';
import DetailPager from './DetailPager';

// 11/09: 요약 칸 3줄(168) → 5줄(294 = 42×1.4×5, Figma S-05sp 「내용 요약 / 5줄 고정 칸」).
// 쪽 넘김은 칸 위에 겹친 작은 버튼(72×44) 대신 칸 아래 큰 버튼(DetailPager 240×96)으로 — 복지 상세와 같은 모양.
const SUMMARY_LINES = 5;
const FALLBACK_LINE = 58.8;

// 왜: 요약 칸 높이는 고정이다. 글을 자르지 않고 그 줄 수만큼만 쪽에 담는다.
// voicePaging: 말로 쪽 넘기기를 받을지. 기본 false — C-02 공지 요약은 이번에 켜지 않는다.
// voiceScreen: 지금 쪽을 AI 에 알릴 화면 코드 (예: 'W-02')
export default function PagedText({ text, className = '', voicePaging = false, voiceScreen = null }) {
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
