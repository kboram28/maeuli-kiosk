// 말한 문장과 키워드를 보여 주고, 맞아요를 눌러야 AI 가 실행된다.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import keywordBubble from '../assets/photo/keyword-bubble.svg';
import textIcon from '../assets/photo/text.svg';
import {
  CHIP_FLOW_PX_PER_SEC,
  FLOW_GAP_PX,
  SENTENCE_FLOW_PX_PER_SEC,
} from '../kiosk/ai/keywordConfig';
import { chipLabel, chipTone, splitByKeywords } from '../kiosk/ai/keywordParts';
import {
  collapse,
  confirmYes,
  expand,
  getKeywordBar,
  subscribeKeywordBar,
} from '../kiosk/ai/keywordStore';
import '../styles/keywordBar.css';

const PHRASE = {
  listening: '듣고 있어요',
  recognizing: '알아듣는 중이에요',
  empty: '말씀하시면 여기에 보여요',
};

const SENTENCE_VIEW = 520;
const CHIP_VIEW = 461;

function useKeywordBar() {
  const [bar, setBar] = useState(getKeywordBar);
  useEffect(() => subscribeKeywordBar(setBar), []);
  return bar;
}

function useDialogCovered() {
  const [covered, setCovered] = useState(() => (
    typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'))
  ));
  useEffect(() => {
    const sync = () => setCovered(Boolean(document.querySelector('[role="dialog"]')));
    sync();
    // 왜: z-index 8 이라 P-01·F-02·공동구매 취소 팝업 가림판 위에 떠 버린다. 팝업 중에는 어차피 마이크도 안 듣는다
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['role'],
    });
    return () => observer.disconnect();
  }, []);
  return covered;
}

/**
 * 한 줄 글자를 오른쪽에서 들여온 뒤 왼쪽으로 반복한다.
 * 칩은 칸보다 넓을 때만 흐른다.
 */
function FlowLine({ flowKey, speed, viewport, onlyWhenOverflow, children }) {
  const chunkRef = useRef(null);
  const trackRef = useRef(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    // 왜: 한 묶음 폭을 재야 반복 거리와 시간을 정할 수 있다
    setWidth(chunkRef.current?.offsetWidth || 0);
  }, [flowKey]);

  // 왜: 문장은 항상 흐르고, 칩은 칸을 넘칠 때만 흐른다
  const moving = width > 0 && (!onlyWhenOverflow || width > viewport);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !moving) return undefined;
    const enterMs = (viewport / speed) * 1000;
    const loopMs = ((width + FLOW_GAP_PX) / speed) * 1000;
    const enter = track.animate(
      [{ transform: `translateX(${viewport}px)` }, { transform: 'translateX(0px)' }],
      { duration: enterMs, easing: 'linear', fill: 'forwards' },
    );
    let loop = null;
    const startLoop = () => {
      // 왜: 들어온 뒤부터는 한 묶음과 간격만큼만 밀어 끊김 없이 반복한다
      loop = track.animate(
        [{ transform: 'translateX(0px)' }, { transform: `translateX(-${width + FLOW_GAP_PX}px)` }],
        { duration: loopMs, easing: 'linear', iterations: Infinity },
      );
    };
    enter.onfinish = startLoop;
    return () => {
      enter.cancel();
      loop?.cancel();
    };
  }, [moving, speed, viewport, width, flowKey]);

  return (
    <div className="kw-track" ref={trackRef}>
      <span className="kw-chunk" ref={chunkRef}>{children}</span>
      {moving ? <span className="kw-gap" style={{ width: FLOW_GAP_PX }} /> : null}
      {moving ? <span className="kw-chunk" aria-hidden="true">{children}</span> : null}
    </div>
  );
}

function sentenceNodes(bar) {
  if (bar.phase === 'confirm' || bar.phase === 'sent') {
    const text = bar.turn?.text || '';
    return splitByKeywords(text, bar.turn?.keywords).map((part, index) => (
      part.isKeyword
        ? <span className="kw-word" key={`${part.index}-${index}`}>{part.text}</span>
        : <span key={`t-${index}`}>{part.text}</span>
    ));
  }
  return PHRASE[bar.phase] || PHRASE.empty;
}

export default function AiKeywordBar() {
  const bar = useKeywordBar();
  const dialogCovered = useDialogCovered();
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);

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
  const flowKey = `${bar.phase}:${bar.turn?.text || ''}:${chips.map((item) => chipLabel(item)).join('|')}`;
  const showYes = bar.phase === 'confirm' && bar.pending;

  return (
    <div className={`kw-layer${dialogCovered ? ' is-covered' : ''}`} role="region" aria-live="polite" aria-label="말한 내용">
      {shown ? (
        <div className={`kw-panel${closing ? ' is-out' : ''}`}>
          <img className="kw-bubble" src={keywordBubble} alt="" />
          <div className="kw-chips">
            {heard && chips.length === 0 ? (
              <p className="kw-heard">이렇게 들었어요</p>
            ) : (
              <FlowLine flowKey={`chips:${flowKey}`} speed={CHIP_FLOW_PX_PER_SEC} viewport={CHIP_VIEW} onlyWhenOverflow>
                <span className="kw-chip-row">
                  {chips.map((keyword, index) => (
                    <span className={`kw-chip is-${chipTone(index)}`} key={`${keyword.word}-${index}`}>
                      {chipLabel(keyword)}
                    </span>
                  ))}
                </span>
              </FlowLine>
            )}
          </div>
          {showYes ? (
            <button type="button" className="kw-yes" data-voice-control onClick={() => confirmYes()}>
              맞아요
            </button>
          ) : null}
          <button type="button" className="kw-fold" data-voice-control onClick={() => collapse()}>
            접기
          </button>
          <div className="kw-sentence">
            <FlowLine flowKey={`line:${flowKey}`} speed={SENTENCE_FLOW_PX_PER_SEC} viewport={SENTENCE_VIEW}>
              {sentenceNodes(bar)}
            </FlowLine>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="kw-fab"
          data-voice-control
          aria-label={bar.pending ? '확인할 말 보기' : '직전에 한 말 보기'}
          onClick={() => expand()}
        >
          <img src={textIcon} alt="" />
          {bar.pending ? <span className="kw-dot" /> : null}
        </button>
      )}
    </div>
  );
}
