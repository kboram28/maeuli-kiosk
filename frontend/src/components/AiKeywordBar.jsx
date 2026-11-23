// 말한 문장과 키워드를 보여 주고, 맞아요를 눌러야 AI 가 실행된다.
import { useEffect, useMemo, useState } from 'react';
import textIcon from '../assets/photo/text.svg';
import { coveringDialogOpen } from '../kiosk/dialogs';
import { SIDE_MENU, on } from '../kiosk/events';
import {
  BUTTON_ONLY_HINT,
  BUTTON_ONLY_HINT_MS,
  BUTTON_ONLY_SCREENS,
  VOICE_HINT_EVENT,
  VOICE_HINTS,
  KEYWORD_CHIPS_ONLY_SCREENS,
  KEYWORD_CHUNK_MS,
  KEYWORD_LOCKED_SCREENS,
  KEYWORD_SENTENCE_WIDTH,
  LISTEN_GUIDES,
  LISTEN_GUIDE_DEFAULT,
  LISTEN_STATUS_LINE,
  LOW_CONFIDENCE_HEARD_LINE,
  LOW_CONFIDENCE_RETRY_TITLE,
} from '../kiosk/ai/keywordConfig';
import {
  chipTone,
  chipsForChunk,
  sentenceChunks,
  sentenceWords,
  splitByKeywords,
  visibleChips,
  wordText,
} from '../kiosk/ai/keywordParts';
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

// 왜: 문장 폭을 화면과 같은 글꼴로 재서 조각을 나눈다. 캔버스가 없는 곳(시험)은 글자 수로 어림한다
let measureContext;
function measureText(text, bold) {
  if (measureContext === undefined) {
    try {
      measureContext = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    } catch {
      measureContext = null;
    }
  }
  if (!measureContext) return [...String(text)].length * 36;
  measureContext.font = `${bold ? 700 : 400} 36px "Noto Sans KR", sans-serif`;
  return measureContext.measureText(text).width;
}

/** 조각 하나를 그린다. 앞 조각이 아니면 앞에 「…」, 끝 조각이 아니면 뒤에 「…」 */
function chunkNodes(chunk, index, count) {
  const nodes = [];
  if (index > 0) nodes.push('…');
  chunk.words.forEach((word, at) => {
    if (at > 0) nodes.push(' ');
    word.pieces.forEach((piece, pieceAt) => {
      nodes.push(piece.isKeyword
        ? <span className="kw-word" key={`${at}-${pieceAt}`}>{piece.text}</span>
        : <span key={`${at}-${pieceAt}`}>{piece.text}</span>);
    });
  });
  if (index < count - 1) nodes.push('…');
  return nodes;
}

/**
 * 01 듣기 상태 — Figma 부품 「01 듣기」: 윗줄 안내(38 굵게) · 가운데 줄(34) · 소리 막대 + 「듣는 중」
 * 왜: 무엇을 말하면 되는지 화면마다 알려 준다(11/06 결정)
 */
function ListenGuide({ screen, still }) {
  const [top, middle] = LISTEN_GUIDES[screen] || LISTEN_GUIDE_DEFAULT;
  return (
    <div className="kw-listen">
      <p className="kw-listen-top">{top}</p>
      <p className="kw-listen-middle">{middle}</p>
      <span className={`kw-listen-wave${still ? ' is-still' : ''}`} aria-hidden="true">
        <i /><i /><i /><i /><i />
      </span>
      <p className="kw-listen-status">{LISTEN_STATUS_LINE}</p>
    </div>
  );
}

function sentenceNodes(bar) {
  // 왜(11/19 PM B안): AI 질문에 짧은 대답을 바로 보냈으면 「「응」으로 답했어요」 한 줄만
  if (bar.phase === 'answered') return bar.turn?.answeredLine || '';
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

// 왜: 말풍선 본체(771×273 · 모서리 64)와 꼬리 곡선을 합친 모양. Figma 부품 2880:27079 「말풍선 / 본체·꼬리 통합」을
//     SVG 로 내보낸 값 그대로다. 바탕 #f5fcf5 90% · 안쪽 흰 테두리 2px(90%). 모양을 바꾸려면 Figma 에서 다시 내보낸다
const BUBBLE_PATH = 'M707 0C742.346 0 771 28.6538 771 64V209C771 228.164 762.576 245.359 749.23 257.088C744.767 269.784 736.479 282.866 723.577 295.09C728.515 282.527 730.695 274.684 730.305 268.623C723.083 271.448 715.223 273 707 273H64C28.6538 273 1.36923e-07 244.346 0 209V64C0 28.6538 28.6538 0 64 0H707Z';

function BubbleShape() {
  return (
    <svg className="kw-shape" width="771" height="296" viewBox="0 0 771 296" fill="none" aria-hidden="true">
      <mask id="kw-shape-inside" fill="white">
        <path d={BUBBLE_PATH} />
      </mask>
      <path d={BUBBLE_PATH} fill="#F5FCF5" fillOpacity="0.9" />
      {/* 왜: 테두리를 모양 안쪽으로만 그린다(Figma 안쪽 테두리). 두 배 굵기로 그리고 바깥 절반은 mask 로 지운다 */}
      <path d={BUBBLE_PATH} stroke="white" strokeOpacity="0.9" strokeWidth="4" mask="url(#kw-shape-inside)" />
    </svg>
  );
}

/**
 * 문장 한 줄. 흐르지 않고 멈춰 있고, 칸(687)을 넘치면 끝을 「…」로 자른다.
 * 왜: 어르신이 움직이는 글자를 따라 읽기 어렵다. Figma 부품 「02 짧은 말」·「02 긴 말」 그대로(26번 5 · 11/05 A안)
 * quoted = 들은 문장일 때만 「」로 묶는다. 「듣고 있어요」 같은 안내는 따옴표 없이.
 */
function SentenceLine({ quoted, children }) {
  return (
    <div className="kw-line">
      {quoted ? <span className="kw-q">「</span> : null}
      {/* 왜: 넘치는 글자는 이 칸 안에서만 잘리고, 닫는 」는 잘리지 않고 끝에 남는다 */}
      <span className="kw-text">{children}</span>
      {quoted ? <span className="kw-q">」</span> : null}
    </div>
  );
}

export default function AiKeywordBar() {
  const bar = useKeywordBar();
  const { covered: dialogCovered, attrLock } = useDialogCovered();
  const menuOpen = useSideMenuOpen();
  const reduced = useReducedMotion();
  const screen = useKioskScreen();
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);
  const locked = KEYWORD_LOCKED_SCREENS.includes(screen) || attrLock;
  // 왜: D-06은 펼치되 원문 문장은 보이지 않게 칩만 그린다(11/03)
  const chipsOnly = KEYWORD_CHIPS_ONLY_SCREENS.includes(screen);
  // 왜: 내 정보·내 품앗이는 버튼으로만 쓴다(11/15 PM 확정 C안). 동그라미를 누르면 말풍선 대신 안내 한 줄만 잠깐 보인다
  const buttonOnly = BUTTON_ONLY_SCREENS.includes(screen);
  const [hint, setHint] = useState(false);
  // 왜(11/23 UX-011): 같은 한 줄 자리에 마이크 불가·쉼 안내도 띄운다. 글자만 바뀐다(버튼만 사용 화면은 그대로 BUTTON_ONLY_HINT)
  const [hintText, setHintText] = useState(BUTTON_ONLY_HINT);
  // 왜: 버튼만 쓰는 화면의 동그라미는 눌러서 안내를 보는 버튼이라 꺼진 표시를 하지 않는다. 다른 잠금 화면(회원가입 등)은 그대로
  const fabOff = locked && !buttonOnly;
  useEffect(() => {
    // 왜: 화면을 옮기면 띄워 둔 한 줄 안내를 바로 지운다
    setHint(false);
  }, [screen]);
  useEffect(() => {
    // 왜(11/23 UX-011): 음성이 마이크 불가·쉼이 되면 voiceLoop 가 알린다 → 4초 한 줄(소리 없음)
    const onVoiceHint = (e) => {
      const text = VOICE_HINTS[e.detail?.kind];
      if (!text) return;
      setHintText(text);
      setHint(true);
    };
    window.addEventListener(VOICE_HINT_EVENT, onVoiceHint);
    return () => window.removeEventListener(VOICE_HINT_EVENT, onVoiceHint);
  }, []);
  useEffect(() => {
    if (!hint) return undefined;
    // 왜: 소리 없이 글자만 잠깐 보여 주고 저절로 사라진다(PM 확인 전 기본값: 소리 없음)
    const timer = window.setTimeout(() => setHint(false), BUTTON_ONLY_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint]);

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
  const turnText = bar.turn?.text || '';
  const turnKeywords = bar.turn?.keywords;
  // 왜: 긴 말은 낱말 경계에서 조각으로 나눠 바꿔 보여 준다(26번 5 · 11/06). 칩만 보이는 화면·낮은 신뢰도는 나누지 않는다
  const chunks = useMemo(() => (
    heard && !low && !chipsOnly && turnText
      ? sentenceChunks(sentenceWords(splitByKeywords(turnText, turnKeywords)), measureText, KEYWORD_SENTENCE_WIDTH)
      : []
  ), [heard, low, chipsOnly, turnText, turnKeywords]);
  const paged = chunks.length > 1;
  const [chunkAt, setChunkAt] = useState(0);
  useEffect(() => {
    // 왜: 새 문장이면 앞 조각부터
    setChunkAt(0);
  }, [turnText]);
  useEffect(() => {
    if (!paged || !bar.open) return undefined;
    // 왜: 글자는 움직이지 않고 조각만 통째로 바꾼다. 끝 조각 다음은 다시 앞 조각
    const timer = window.setInterval(() => setChunkAt((at) => (at + 1) % chunks.length), KEYWORD_CHUNK_MS);
    return () => window.clearInterval(timer);
  }, [paged, bar.open, chunks.length]);
  const safeChunk = paged ? Math.min(chunkAt, chunks.length - 1) : 0;
  const joined = paged ? chunks.map((chunk) => chunk.words.map(wordText).join(' ')).join(' ') : '';
  const shownChips = heard && !low
    ? (paged ? { list: chipsForChunk(chips, chunks[safeChunk], joined), more: false } : visibleChips(chips))
    : { list: [], more: false };
  // 왜: 다시 말하기(낮은 신뢰도)가 아닌 보통 듣기만 01 듣기 모양으로 바꾼다
  const listening = bar.phase === 'listening' && !retrying && !low;
  const showYes = bar.phase === 'confirm' && bar.pending;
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
          <BubbleShape />
          {listening ? <ListenGuide screen={screen} still={reduced} /> : null}
          <div className="kw-chips" hidden={listening}>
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
          {/* 왜: 「뭐 살까」처럼 확인 질문(confirm_text)이 오면 「이렇게 들었어요」를 겹쳐 띄우지 않는다. 칩·확인 질문 둘 다 없을 때만 보이고, 못 알아들음 횟수에는 넣지 않는다(AI 11/20 회신) */}
          {heard && !low && !retrying && chips.length === 0 && !bar.turn?.confirmText ? (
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
          <div className={`kw-sentence${chipsOnly && heard ? ' is-static' : ''}`} hidden={listening}>
            {chipsOnly && heard
              ? <p className="kw-sentence-static">{chips.length > 0 ? '이렇게 들었어요' : ''}</p>
              : (
                <SentenceLine quoted={heard}>
                  {paged ? chunkNodes(chunks[safeChunk], safeChunk, chunks.length) : sentenceNodes(bar)}
                  {!paged && shownChips.more ? '…' : ''}
                </SentenceLine>
              )}
          </div>
        </div>
        </>
      ) : (
        <button
          type="button"
          className="kw-fab"
          data-voice-control
          aria-label={buttonOnly ? '이 화면 사용 안내 보기' : (bar.pending ? '확인할 말 보기' : '직전에 한 말 보기')}
          aria-disabled={fabOff || undefined}
          onClick={() => {
            // 왜: 내 정보·내 품앗이는 말풍선을 펼치지 않고 한 줄 안내만 보인다. 다시 누르면 숨긴다
            if (buttonOnly) {
              setHintText(BUTTON_ONLY_HINT);
              setHint((on) => !on);
              return;
            }
            // 왜: 잠긴 화면은 동그라미만 보이고 펼치지 않는다
            if (!locked) expand();
          }}
        >
          <img src={textIcon} alt="" />
          {bar.pending ? <span className="kw-dot" /> : null}
        </button>
      )}
      {/* 왜: 한 줄 안내는 말풍선과 따로 그린다 → 키워드 말풍선은 접힌 상태 그대로(규칙 26번) */}
      {/* 왜(11/23 UX-011): 버튼만 쓰는 화면 + 마이크 불가·쉼 알림이 온 화면. 말풍선이 펼쳐져 있으면 겹치지 않게 안 그린다 */}
      {hint && !shown && (buttonOnly || hintText !== BUTTON_ONLY_HINT) ? (
        // 왜(11/23 UX-011 PM 확정 A안): 마이크 불가·쉼 안내는 두 줄 → 칸을 위로 키워 [뒤로]·동그라미를 안 가린다
        <p className={hintText.includes('\n') ? 'kw-hint kw-hint--two' : 'kw-hint'} role="status">{hintText}</p>
      ) : null}
    </div>
  );
}
