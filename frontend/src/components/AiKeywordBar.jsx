// 말한 문장과 키워드를 보여 주고, 맞아요를 눌러야 AI 가 실행된다.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import keywordBubble from '../assets/photo/keyword-bubble.svg';
import textIcon from '../assets/photo/text.svg';
import { coveringDialogOpen } from '../kiosk/dialogs';
import { SIDE_MENU, on } from '../kiosk/events';
import {
  CHIP_EDGE_OPACITY,
  CHIP_WINDOW_PX,
  FLOW_GAP_PX,
  KEYWORD_CHIPS_ONLY_SCREENS,
  KEYWORD_LOCKED_SCREENS,
  LOW_CONFIDENCE_HEARD_LINE,
  LOW_CONFIDENCE_RETRY_TITLE,
  SENTENCE_FLOW_PX_PER_SEC,
} from '../kiosk/ai/keywordConfig';
import { chipLabel, chipState, revealedCountAt, splitByKeywords } from '../kiosk/ai/keywordParts';
import {
  collapse,
  confirmYes,
  expand,
  retryLowConfidence,
  getKeywordBar,
  subscribeKeywordBar,
} from '../kiosk/ai/keywordStore';
import { getScreenFromUrl } from '../screenFlow';
import '../styles/keywordBar.css';

const PHRASE = {
  listening: '듣고 있어요',
  recognizing: '알아듣는 중이에요',
  empty: '말씀하시면 여기에 보여요',
};

const SENTENCE_VIEW = 520;

function useKeywordBar() {
  const [bar, setBar] = useState(getKeywordBar);
  useEffect(() => subscribeKeywordBar(setBar), []);
  return bar;
}

function useDialogCovered() {
  const [covered, setCovered] = useState(() => (
    typeof document !== 'undefined' && coveringDialogOpen()
  ));
  useEffect(() => {
    const sync = () => setCovered(coveringDialogOpen());
    sync();
    // 왜: 일반 팝업은 표시창을 가린다. 장바구니·신청내역(아이콘만)은 빼고, 속성이 바뀌거나 2겹이 뜨면 다시 판단한다
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['role', 'data-voice-allowed', 'data-keyword-icon'],
    });
    return () => observer.disconnect();
  }, []);
  return covered;
}

function useSideMenuOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => on(SIDE_MENU, (event) => {
    setOpen(Boolean(event.detail?.open));
  }), []);
  return open;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ));
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return reduced;
}

function usePageHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => {
    const sync = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);
  return hidden;
}

function useKioskScreen() {
  const [screen, setScreen] = useState(getScreenFromUrl);
  useEffect(() => {
    const sync = () => {
      const next = getScreenFromUrl();
      setScreen(next);
      // 왜: 개인 정보 화면으로 넘어올 때 펼쳐져 있으면 바로 접는다
      if (KEYWORD_LOCKED_SCREENS.includes(next)) collapse();
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  return screen;
}

function sentenceNodes(bar) {
  if (bar.phase === 'confirm' || bar.phase === 'sent') {
    const text = bar.turn?.text || '';
    return splitByKeywords(text, bar.turn?.keywords).map((part, index) => (
      part.isKeyword
        ? (
          <span className="kw-word" data-kw-index={part.index} key={`${part.index}-${index}`}>
            {part.text}
          </span>
        )
        : <span key={`t-${index}`}>{part.text}</span>
    ));
  }
  return PHRASE[bar.phase] || PHRASE.empty;
}

/**
 * 문장 줄을 오른쪽에서 들여온 뒤 같은 속도로 반복한다.
 * 매 프레임의 translateX 를 칩 계산에 넘긴다.
 */
function SentenceTrack({ flowKey, active, reduced, children, onFrame }) {
  const chunkRef = useRef(null);
  const trackRef = useRef(null);
  const frameRef = useRef(onFrame);
  const widthRef = useRef(0);
  const spansRef = useRef([]);
  const [looping, setLooping] = useState(false);
  frameRef.current = onFrame;

  useLayoutEffect(() => {
    const chunk = chunkRef.current;
    const width = chunk?.offsetWidth || 0;
    widthRef.current = width;
    const spans = [];
    chunk?.querySelectorAll('[data-kw-index]').forEach((node) => {
      spans.push({
        index: Number(node.getAttribute('data-kw-index')),
        right: node.offsetLeft + node.offsetWidth,
      });
    });
    spansRef.current = spans;
    if (trackRef.current) {
      // 왜: 움직임을 줄인 설정이면 문장을 왼쪽 정렬로 둔다
      trackRef.current.style.transform = reduced || !active
        ? 'translateX(0px)'
        : `translateX(${SENTENCE_VIEW}px)`;
    }
    setLooping(Boolean(active && !reduced && width > 0));
  }, [flowKey, active, reduced]);

  useEffect(() => {
    if (!looping) {
      if (active && reduced) {
        frameRef.current({ trackX: 0, firstPassDone: true, spans: spansRef.current });
      }
      return undefined;
    }
    const width = widthRef.current;
    let raf = 0;
    const start = performance.now();
    const pxPerMs = SENTENCE_FLOW_PX_PER_SEC / 1000;
    const loopDistance = width + FLOW_GAP_PX;
    const tick = (now) => {
      const traveled = (now - start) * pxPerMs;
      let trackX = SENTENCE_VIEW;
      let firstPassDone = false;
      if (traveled < SENTENCE_VIEW) {
        trackX = SENTENCE_VIEW - traveled;
      } else {
        const after = traveled - SENTENCE_VIEW;
        trackX = -(after % loopDistance);
        // 왜: 문장 한 묶음이 창 왼쪽 밖으로 다 나가면 첫 흐름이 끝난 것이다
        firstPassDone = after >= width;
      }
      if (trackRef.current) {
        trackRef.current.style.transform = `translateX(${trackX}px)`;
      }
      frameRef.current({ trackX, firstPassDone, spans: spansRef.current });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [looping, flowKey, active, reduced]);

  return (
    <div className="kw-track" ref={trackRef}>
      <span className="kw-chunk" ref={chunkRef}>{children}</span>
      {looping ? <span className="kw-gap" style={{ width: FLOW_GAP_PX }} /> : null}
      {looping ? <span className="kw-chunk" aria-hidden="true">{children}</span> : null}
    </div>
  );
}

export default function AiKeywordBar() {
  const bar = useKeywordBar();
  const dialogCovered = useDialogCovered();
  const menuOpen = useSideMenuOpen();
  const reduced = useReducedMotion();
  const pageHidden = usePageHidden();
  const screen = useKioskScreen();
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);
  const [revealedCount, setRevealedCount] = useState(0);
  const [chipLayout, setChipLayout] = useState({ shift: 0, overflow: false, flags: [] });
  const revealedRef = useRef(0);
  const rowRef = useRef(null);
  const locked = KEYWORD_LOCKED_SCREENS.includes(screen);
  // 왜: D-06은 펼치되 원문 문장은 보이지 않게 칩만 그린다(11/03)
  const chipsOnly = KEYWORD_CHIPS_ONLY_SCREENS.includes(screen);

  useEffect(() => {
    if (bar.open) {
      setShown(true);
      setClosing(false);
      return undefined;
    }
    if (!shown) return undefined;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setShown(false);
      setClosing(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [bar.open, shown]);

  const chips = bar.turn?.keywords || [];
  const heard = bar.phase === 'confirm' || bar.phase === 'sent';
  // 왜: 낮은 신뢰도 확인은 칩 없이 「제가 이렇게 들었어요」만 보여 준다(28번 2)
  const low = bar.turn?.lowConfidence === true && bar.phase === 'confirm';
  const retrying = bar.retry === true;
  const flowKey = `${bar.phase}:${bar.turn?.text || ''}:${chips.map((item) => chipLabel(item)).join('|')}:${low}:${retrying}`;
  const showYes = bar.phase === 'confirm' && bar.pending;
  const sentenceActive = bar.open && !pageHidden;
  const covered = dialogCovered || menuOpen;

  useLayoutEffect(() => {
    if (!sentenceActive) return;
    // 왜: 문장·단계가 바뀌거나 다시 펼치면 칩을 처음부터 숨긴다
    // 왜: 문장 칸을 비우면 흐름이 없어 칩이 영영 안 나온다
    const target = (reduced || chipsOnly) && heard ? chips.length : 0;
    if (revealedRef.current !== target) {
      revealedRef.current = target;
      setRevealedCount(target);
    }
  }, [sentenceActive, reduced, chipsOnly, heard, chips.length, flowKey]);

  const onFrame = ({ trackX, firstPassDone, spans }) => {
    const total = heard ? chips.length : 0;
    // 왜: 반복할 때마다 칩이 사라졌다 나타나면 어르신이 혼란스럽다. 한 번 다 들은 뒤에는 결과를 그대로 보여 준다
    // 왜: 문장 칸을 비우면 흐름이 없어 칩이 영영 안 나온다
    const next = reduced || chipsOnly || firstPassDone
      ? total
      : revealedCountAt({
        trackX,
        windowWidth: SENTENCE_VIEW,
        spans,
        total,
      });
    if (next === revealedRef.current) return;
    revealedRef.current = next;
    setRevealedCount(next);
  };

  const visibleChips = heard
    ? chips.flatMap((keyword, index) => {
      const tone = chipState(index, revealedCount);
      if (tone === 'hidden') return [];
      return [{ keyword, index, tone }];
    })
    : [];

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || visibleChips.length === 0) {
      setChipLayout((prev) => (
        prev.shift === 0 && !prev.overflow && prev.flags.length === 0
          ? prev
          : { shift: 0, overflow: false, flags: [] }
      ));
      return;
    }
    const nodes = [...row.querySelectorAll('.kw-chip')];
    const last = nodes[nodes.length - 1];
    const width = last ? last.offsetLeft + last.offsetWidth : 0;
    const overflow = width > CHIP_WINDOW_PX;
    const shift = overflow ? CHIP_WINDOW_PX - width : 0;
    const flags = nodes.map((node) => {
      const left = node.offsetLeft + shift;
      const right = left + node.offsetWidth;
      // 왜: 창 가장자리에 걸려 일부만 보이는 칩만 흐리게 한다
      return (left < -0.5 && right > 0.5) || (right > CHIP_WINDOW_PX + 0.5 && left < CHIP_WINDOW_PX - 0.5);
    });
    const key = `${shift}:${flags.map((flag) => (flag ? '1' : '0')).join('')}`;
    setChipLayout((prev) => (prev.key === key ? prev : { shift, overflow, flags, key }));
  }, [revealedCount, flowKey, heard, visibleChips.length]);

  return (
    <div className={`kw-layer${covered ? ' is-covered' : ''}`} role="region" aria-live="polite" aria-label="말한 내용">
      {shown ? (
        <div className={`kw-panel${closing ? ' is-out' : ''}`}>
          <img className="kw-bubble" src={keywordBubble} alt="" />
          <div className={`kw-chips${chipLayout.overflow && visibleChips.length > 0 ? ' is-overflow' : ''}`}>
            {low ? (
              <p className="kw-heard">{LOW_CONFIDENCE_HEARD_LINE}</p>
            ) : retrying ? (
              <p className="kw-heard kw-retry-title">{LOW_CONFIDENCE_RETRY_TITLE}</p>
            ) : heard && chips.length === 0 ? (
              <p className="kw-heard">이렇게 들었어요</p>
            ) : null}
            {visibleChips.length > 0 && !low ? (
              <div
                className="kw-chip-row"
                ref={rowRef}
                style={{ transform: `translateX(${chipLayout.shift}px)` }}
              >
                {visibleChips.map((item, order) => (
                  <span
                    className={`kw-chip is-${item.tone}${chipLayout.flags[order] ? ' is-edge' : ''}`}
                    style={chipLayout.flags[order] ? { opacity: CHIP_EDGE_OPACITY } : undefined}
                    key={`${item.keyword.word}-${item.index}`}
                  >
                    {chipLabel(item.keyword)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {showYes ? (
            <button type="button" className="kw-yes" data-voice-control onClick={() => confirmYes()}>
              맞아요
            </button>
          ) : null}
          {low ? (
            // 왜: 낮은 신뢰도 확인은 접어서 숨기지 않는다(28번 2). 자리·크기는 [접기] 그대로
            <button type="button" className="kw-fold kw-retry" data-voice-control onClick={() => retryLowConfidence()}>
              다시 말하기
            </button>
          ) : (
            <button type="button" className="kw-fold" data-voice-control onClick={() => collapse()}>
              접기
            </button>
          )}
          {retrying && bar.phase === 'listening' ? (
            <span className={`kw-wave${reduced ? ' is-still' : ''}`} aria-hidden="true">
              <i /><i /><i /><i /><i />
            </span>
          ) : null}
          {/* 왜: 칩만 보이는 화면은 원문 대신 「이렇게 들었어요」만 두고, 키워드가 없으면 칩 칸과 같은 말을 두 번 쓰지 않는다 */}
          <div className={`kw-sentence${chipsOnly && heard ? ' is-static' : ''}`}>
            {chipsOnly && heard
              ? <p className="kw-sentence-static">{chips.length > 0 ? '이렇게 들었어요' : ''}</p>
              : (
                <SentenceTrack flowKey={flowKey} active={sentenceActive} reduced={reduced} onFrame={onFrame}>
                  {sentenceNodes(bar)}
                </SentenceTrack>
              )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="kw-fab"
          data-voice-control
          aria-label={bar.pending ? '확인할 말 보기' : '직전에 한 말 보기'}
          aria-disabled={locked || undefined}
          onClick={() => {
            // 왜: 잠긴 화면은 동그라미만 보이고 펼치지 않는다
            if (!locked) expand();
          }}
        >
          <img src={textIcon} alt="" />
          {bar.pending ? <span className="kw-dot" /> : null}
        </button>
      )}
    </div>
  );
}
