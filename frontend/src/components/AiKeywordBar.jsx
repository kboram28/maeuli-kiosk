// 말한 문장과 키워드를 보여 주고, 맞아요를 눌러야 AI 가 실행된다.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import textIcon from '../assets/photo/text.svg';
import { coveringDialogOpen } from '../kiosk/dialogs';
import { SIDE_MENU, on } from '../kiosk/events';
import {
  FLOW_GAP_PX,
  KEYWORD_CHIPS_ONLY_SCREENS,
  KEYWORD_LOCKED_SCREENS,
  KEYWORD_SENTENCE_WIDTH,
  LOW_CONFIDENCE_HEARD_LINE,
  LOW_CONFIDENCE_RETRY_TITLE,
  SENTENCE_FLOW_PX_PER_SEC,
} from '../kiosk/ai/keywordConfig';
import { chipTone, splitByKeywords, visibleChips } from '../kiosk/ai/keywordParts';
import {
  collapse,
  confirmYes,
  expand,
  retryLowConfidence,
  retryPending,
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

const SENTENCE_VIEW = KEYWORD_SENTENCE_WIDTH;

function useKeywordBar() {
  const [bar, setBar] = useState(getKeywordBar);
  useEffect(() => subscribeKeywordBar(setBar), []);
  return bar;
}

function useDialogCovered() {
  const read = () => ({
    covered: typeof document !== 'undefined' && coveringDialogOpen(),
    // 왜: 얼굴 자동 확인처럼 화면이 잠그면 펼치지 않는다(26번 3)
    attrLock: typeof document !== 'undefined' && Boolean(document.querySelector('[data-keyword-lock]')),
  });
  const [chrome, setChrome] = useState(read);
  useEffect(() => {
    const sync = () => setChrome(read());
    sync();
    // 왜: 일반 팝업은 표시창을 가린다. 장바구니·신청내역(아이콘만)은 빼고, 잠금 속성이 붙으면 다시 판단한다
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['role', 'data-voice-allowed', 'data-keyword-icon', 'data-keyword-lock'],
    });
    return () => observer.disconnect();
  }, []);
  return chrome;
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
          <span className="kw-word" key={`${part.index}-${index}`}>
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
 */
function SentenceTrack({ flowKey, active, reduced, children }) {
  const chunkRef = useRef(null);
  const trackRef = useRef(null);
  const widthRef = useRef(0);
  const [looping, setLooping] = useState(false);

  useLayoutEffect(() => {
    const chunk = chunkRef.current;
    const width = chunk?.offsetWidth || 0;
    widthRef.current = width;
    if (trackRef.current) {
      // 왜: 움직임을 줄인 설정이면 문장을 왼쪽 정렬로 둔다
      trackRef.current.style.transform = reduced || !active
        ? 'translateX(0px)'
        : `translateX(${SENTENCE_VIEW}px)`;
    }
    setLooping(Boolean(active && !reduced && width > 0));
  }, [flowKey, active, reduced]);

  useEffect(() => {
    if (!looping) return undefined;
    const width = widthRef.current;
    let raf = 0;
    const start = performance.now();
    const pxPerMs = SENTENCE_FLOW_PX_PER_SEC / 1000;
    const loopDistance = width + FLOW_GAP_PX;
    const tick = (now) => {
      const traveled = (now - start) * pxPerMs;
      let trackX = SENTENCE_VIEW;
      if (traveled < SENTENCE_VIEW) {
        trackX = SENTENCE_VIEW - traveled;
      } else {
        const after = traveled - SENTENCE_VIEW;
        trackX = -(after % loopDistance);
      }
      if (trackRef.current) {
        trackRef.current.style.transform = `translateX(${trackX}px)`;
      }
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
  const { covered: dialogCovered, attrLock } = useDialogCovered();
  const menuOpen = useSideMenuOpen();
  const reduced = useReducedMotion();
  const pageHidden = usePageHidden();
  const screen = useKioskScreen();
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);
  const locked = KEYWORD_LOCKED_SCREENS.includes(screen) || attrLock;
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

  const chips = bar.turn?.chips || [];
  const heard = bar.phase === 'confirm' || bar.phase === 'sent';
  // 왜: 낮은 신뢰도 확인은 칩 없이 「제가 이렇게 들었어요」만 보여 준다(28번 2)
  const low = bar.turn?.lowConfidence === true && bar.phase === 'confirm';
  const retrying = bar.retry === true;
  const shownChips = heard && !low ? visibleChips(chips) : { list: [], more: false };
  const flowKey = `${bar.phase}:${bar.turn?.text || ''}:${shownChips.list.map((item) => item.text).join('|')}:${shownChips.more}:${low}:${retrying}`;
  const showYes = bar.phase === 'confirm' && bar.pending;
  const sentenceActive = bar.open && !pageHidden;
  const covered = dialogCovered || menuOpen;

  useEffect(() => {
    // 왜: 확인 중에 잠금이 붙으면 펼친 말풍선을 바로 접는다
    if (locked && bar.open) collapse();
  }, [locked, bar.open]);

  return (
    <div className={`kw-layer${covered ? ' is-covered' : ''}`} role="region" aria-live="polite" aria-label="말한 내용">
      {shown ? (
        <>
        <button
          type="button"
          className="kw-close"
          data-voice-control
          aria-label="말한 내용 접기"
          onClick={() => collapse()}
        >
          <img src={textIcon} alt="" />
        </button>
        <div className={`kw-panel${closing ? ' is-out' : ''}`}>
          <div className="kw-chips">
            {low ? (
              <p className="kw-heard">{LOW_CONFIDENCE_HEARD_LINE}</p>
            ) : retrying ? (
              <p className="kw-heard kw-retry-title">{LOW_CONFIDENCE_RETRY_TITLE}</p>
            ) : null}
            {shownChips.list.length > 0 ? (
              <div className="kw-chip-row">
                {shownChips.list.map((chip, index) => (
                  <span className={`kw-chip is-${chipTone(chip)}`} key={`${chip.text}-${index}`}>
                    {chip.text}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {heard && !low && !retrying && chips.length === 0 ? (
            <p className="kw-lead">이렇게 들었어요</p>
          ) : null}
          {showYes ? (
            <button type="button" className="kw-yes" data-voice-control onClick={() => confirmYes()}>
              맞아요
            </button>
          ) : null}
          {showYes ? (
            <button
              type="button"
              className="kw-retry"
              data-voice-control
              onClick={() => {
                // 왜: 28번 [다시 말하기]와 같은 자리·같은 이름으로 합친다(26번 6)
                if (low) retryLowConfidence();
                else retryPending();
              }}
            >
              다시 말할게요
            </button>
          ) : null}
          {retrying && bar.phase === 'listening' ? (
            <span className={`kw-wave${reduced ? ' is-still' : ''}`} aria-hidden="true">
              <i /><i /><i /><i /><i />
            </span>
          ) : null}
          {/* 왜: 칩만 보이는 화면은 원문 대신 「이렇게 들었어요」만 둔다 */}
          <div className={`kw-sentence${chipsOnly && heard ? ' is-static' : ''}`}>
            {chipsOnly && heard
              ? <p className="kw-sentence-static">{chips.length > 0 ? '이렇게 들었어요' : ''}</p>
              : (
                <SentenceTrack flowKey={flowKey} active={sentenceActive} reduced={reduced}>
                  {sentenceNodes(bar)}
                  {shownChips.more ? '…' : ''}
                </SentenceTrack>
              )}
          </div>
        </div>
        </>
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
