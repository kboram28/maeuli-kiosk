import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { feText } from '../api/fallbackText';
import { consumeAfterLogin } from '../guestAccess';
import { clearAiScreenCode, setAiScreenCode } from '../kiosk/ai/screenContext';
import { ACTIVITY, AI_STATUS, FACE_OFFER_ANSWER, VOICE_ARM, emit, on } from '../kiosk/events';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { shouldOfferFace as offerFace } from '../kiosk/face/faceOffer';
import { announce } from '../kiosk/speech/announce';
import { stopSpeaking } from '../kiosk/speech/speak';
import { AFTER_LOGIN_KEY, FACE_DECLINED_KEY, FACE_REGISTERED_KEY, GREET_PENDING_KEY, GREETED_G04_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import doneCheck from '../assets/photo/done-check.svg';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';
import usePressFeedback from '../usePressFeedback';

// 제안만 보고 가만히 있으면 등록하지 않는다. 기본값은 등록 안 함.
const OFFER_IDLE_MS = 15000;
// 왜(11/17 선 멘트): 인사를 다 읽은 뒤 10초 동안 말·누름이 없으면 홈으로 간다. 예전 5초 자동 이동은 뺀다.
const GREET_IDLE_MS = 10000;
// 왜(11/17 선 멘트): 화면은 voice 폴더를 가져오지 못한다. 마이크 스위치는 voiceConfig 의 VOICE_ON 과 같은 환경 변수다.
const VOICE_ON = import.meta.env.VITE_VOICE_ON !== 'false';
const GUIDE = '말씀하시면 바로 도와드릴게요.\n화면을 눌러도 돼요.';

function shouldOfferFace() {
  return offerFace({
    faceOn: FACE_ON,
    method: window.sessionStorage.getItem(IDENTITY_METHOD_KEY),
    declined: Boolean(window.sessionStorage.getItem(FACE_DECLINED_KEY)),
    faceRegistered: window.sessionStorage.getItem(FACE_REGISTERED_KEY),
  });
}

// 왜(11/17 선 멘트): 값이 있고 홈(A-05)이 아니면, 로그인 전에 들어가려던 화면이 있는 것이다.
function hasDestination() {
  const next = window.sessionStorage.getItem(AFTER_LOGIN_KEY);
  return Boolean(next && next !== 'A-05');
}

// 왜(11/17 선 멘트): 이름이 있으면 G-04, 없으면 G-00. 문구는 fallbackText 만 쓴다.
function greetLines(name) {
  return name ? feText('G-04', { name }) : feText('G-00');
}

function openingStage() {
  const pending = window.sessionStorage.getItem(GREET_PENDING_KEY) === '1';
  // 왜(11/17 선 멘트): 얼굴 단계를 마치고 오면 등록 제안을 건너뛰고 인사만 한다.
  if (pending) return 'greet';
  if (shouldOfferFace()) return 'offer';
  if (hasDestination()) return 'pass';
  return 'greet';
}

export default function IdentityConfirmedScreen({ fontSizeMode, onToggleFontSize }) {
  const [name] = useState(() => window.sessionStorage.getItem(MEMBER_NAME_KEY) || '');
  const [stage, setStage] = useState(openingStage);
  const left = useRef(false);
  // 왜(11/18 목서버 2번): 제안 읽기가 끝난 뒤에 15초를 켠다. 타이머는 다른 effect 에 있다.
  const offerAfterSpeech = useRef(() => {});

  const goNext = (options) => {
    if (left.current) return;
    left.current = true;
    goToScreen(consumeAfterLogin('A-05'), options);
  };

  const afterOffer = () => {
    // 왜(11/17 선 멘트): 가려던 화면이 있으면 인사 없이 그 화면으로, 없으면 선 멘트로 간다.
    if (hasDestination()) goNext();
    else setStage('greet');
  };

  const declineFace = () => {
    window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    afterOffer();
  };

  useEffect(() => {
    // 왜(11/17 선 멘트): 들어오자마자 지우면 개발 모드가 한 번 더 그릴 때 표시가 없어 제안으로 돌아간다.
    // 그리기가 잠깐 지난 뒤에 지운다. 가짜로 빠졌다 다시 붙는 경우는 타이머가 취소된다.
    const id = window.setTimeout(() => {
      window.sessionStorage.removeItem(GREET_PENDING_KEY);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (stage !== 'pass') return;
    // 왜(11/18 목서버 1번): 가려던 화면으로 바로 가도 그 화면에서 말로 쓸 수 있게 듣기 고리를 켠다.
    emit(VOICE_ARM);
    // 왜(11/17 선 멘트): 들어가려던 화면이 있으면 이 화면을 그리지 않고 바로 그 화면으로 바꾼다.
    goNext({ replace: true });
    // 들어올 때 한 번.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  useEffect(() => {
    if (stage !== 'offer') {
      // 왜(11/17 A-04F): 제안을 벗어나면 AI 에는 다시 A-04 를 보낸다.
      clearAiScreenCode('A-04');
      return undefined;
    }
    setAiScreenCode('A-04', 'A-04F');
    return () => clearAiScreenCode('A-04');
  }, [stage]);

  useEffect(() => {
    if (stage !== 'offer') return undefined;
    let timer = null;
    let listening = false;
    const clearTimer = () => {
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
    const arm = () => {
      clearTimer();
      timer = window.setTimeout(declineFace, OFFER_IDLE_MS);
    };
    if (!VOICE_ON) {
      // 왜(11/17 A-04F): 마이크가 꺼져 있으면 듣기가 없으니, 제안이 뜬 순간부터 15초를 센다.
      arm();
    }
    // 왜(11/18 목서버 2번): 읽기가 끝나면 듣기가 안 켜져도 15초를 센다. listen 이 오면 이 arm 이 처음부터 다시 센다.
    offerAfterSpeech.current = () => {
      if (VOICE_ON) arm();
    };
    const offStatus = on(AI_STATUS, (event) => {
      const id = event.detail?.id;
      if (id === 'listen') {
        // 왜(11/17 A-04F): 듣는 중이 될 때마다 15초를 처음부터 센다. 읽는 중·답 기다림에는 세지 않는다.
        listening = true;
        arm();
        return;
      }
      if (id === 'speak' || id === 'process') {
        listening = false;
        clearTimer();
      }
    });
    // 왜(11/17 A-04F): 말소리가 시작되면 15초를 멈춘다. 다시 듣기 시작하면 처음부터 센다.
    const offActivity = on(ACTIVITY, () => clearTimer());
    // 왜(11/17 A-04F): 빈 곳을 눌러도 쓰는 중이다. 버튼 이동은 버튼이 하고, 여기서는 초만 멈춘다.
    const onPointer = () => clearTimer();
    window.addEventListener('pointerdown', onPointer);
    const offAnswer = on(FACE_OFFER_ANSWER, (event) => {
      const answer = event.detail?.answer;
      if (answer === 'no') {
        clearTimer();
        declineFace();
        return;
      }
      // 왜(11/17 A-04F): 알아듣지 못하면 옮기지 않고, 듣는 중이면 15초를 처음부터 다시 센다.
      if (answer === 'unclear' && (listening || !VOICE_ON)) arm();
    });
    return () => {
      offerAfterSpeech.current = () => {};
      clearTimer();
      offStatus();
      offActivity();
      offAnswer();
      window.removeEventListener('pointerdown', onPointer);
    };
    // 제안이 있는 동안만 15초를 센다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  useEffect(() => {
    if (stage !== 'offer') return undefined;
    const hello = name ? `${name}님, 반가워요.` : '반가워요.';
    let myToken = null;
    // 왜(11/18 목서버 1번): 읽기보다 먼저 듣기 고리를 켠다. listenAfter 가 와도 고리가 꺼져 있으면 무시된다.
    emit(VOICE_ARM);
    // 왜(11/17 선 멘트): 제안 네 줄을 다 읽으면 듣기를 켠다. 화면 글은 이미 있어서 자막은 다시 안 쌓는다.
    let spoken = Promise.resolve(false);
    try {
      spoken = announce([
        '본인확인이 끝났어요',
        hello,
        '다음부터 얼굴로 확인할까요?',
        '카메라만 보면 바로 확인할 수 있어요.',
      ], {
        caption: false,
        listenAfter: true,
        onToken: (token) => { myToken = token; },
      });
    } catch {
      spoken = Promise.reject();
    }
    if (VOICE_ON) {
      // 왜(11/18 목서버 2번): 읽기가 끊기거나 실패해도 제안 15초를 센다. 듣기가 안 켜지면 영영 안 넘어가던 경우다.
      const settle = () => offerAfterSpeech.current();
      Promise.resolve(spoken).then(settle, settle);
    }
    return () => {
      if (myToken != null) stopSpeaking(myToken);
    };
  }, [stage, name]);

  useEffect(() => {
    if (stage !== 'greet') return undefined;
    // 왜(11/17 선 멘트): 홈(A-05)이 같은 인사를 다시 읽지 않게, 읽기 시작 전에 표시한다.
    window.sessionStorage.setItem('kiosk-said-g00', '1');
    window.sessionStorage.setItem('kiosk-said-g05', '1');
    // 왜(11/18 목서버 4번): 선 멘트를 들었는지는 비회원 인사(g00)와 따로 남긴다.
    window.sessionStorage.setItem(GREETED_G04_KEY, '1');
    let alive = true;
    let timer = null;
    const clearTimer = () => {
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
    const arm = () => {
      if (!alive || left.current) return;
      clearTimer();
      timer = window.setTimeout(() => goNext(), GREET_IDLE_MS);
    };
    // 왜(11/18): 일상 대화는 화면을 안 옮기니, 다시 듣기가 켜질 때마다 10초를 다시 센다.
    const offStatus = on(AI_STATUS, (event) => {
      const id = event.detail?.id;
      if (id === 'listen') {
        arm();
        return;
      }
      if (id === 'speak' || id === 'process') clearTimer();
    });
    // 왜(11/18): 말소리·누름은 초만 멈춘다. 다시 듣기 시작하면 처음부터 센다.
    const offActivity = on(ACTIVITY, () => clearTimer());
    const onPointer = () => clearTimer();
    window.addEventListener('pointerdown', onPointer);
    const { screen, speech } = greetLines(name);
    let myToken = null;
    // 왜(11/18 목서버 1번): 읽기보다 먼저 듣기 고리를 켠다. 얼굴·번호 로그인은 고리를 안 켠 채 이 화면에 온다.
    emit(VOICE_ARM);
    // 왜(11/17 선 멘트): G-04(이름 없으면 G-00)를 한 번 읽고, 다 읽은 뒤에 듣기를 켠다.
    const armAfterSpeech = () => {
      // 왜(11/18): 인사 소리가 실패하면 듣기도 안 켜질 수 있어, A-04 에 영영 머물지 않게 한다.
      if (alive) arm();
    };
    let spoken = Promise.resolve(false);
    try {
      spoken = announce(screen, {
        speech,
        caption: false,
        listenAfter: true,
        onToken: (token) => { myToken = token; },
      });
    } catch {
      spoken = Promise.reject();
    }
    if (!VOICE_ON) {
      // 왜(11/17 선 멘트): 마이크가 꺼져 있으면 읽는 끝을 기다리지 않고 화면이 뜬 때부터 10초를 센다.
      arm();
    } else {
      Promise.resolve(spoken).then(armAfterSpeech, armAfterSpeech);
    }
    return () => {
      alive = false;
      clearTimer();
      offStatus();
      offActivity();
      window.removeEventListener('pointerdown', onPointer);
      if (myToken != null) stopSpeaking(myToken);
    };
    // 인사 단계에 들어올 때 한 번.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, name]);

  if (stage === 'pass') return null;

  const hello = name ? `${name}님, 반가워요.` : '반가워요.';
  const greeted = greetLines(name);

  return (
    <PhotoShell
      scene="intro"
      screen="A-04"
      title={stage === 'offer' ? '본인확인이 끝났어요' : undefined}
      guide={stage === 'offer' ? hello : undefined}
      blurBehind
      brandBlur
      hideWelcome={stage !== 'offer'}
      hideNote
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {stage === 'offer' ? (
        <section className="photo-offer-card" data-geometry-lock aria-label="얼굴 등록 제안">
          <div className="photo-offer-copy">
            <svg className="photo-offer-check" viewBox="0 0 176 176" aria-hidden="true">
              <circle cx="88" cy="88" r="76" fill="none" stroke="#1B3529" strokeWidth="8" />
              <path d="M52 92l24 24 48-54" fill="none" stroke="#1B3529" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <AccessibleText className="photo-offer-title">{'다음부터 얼굴로\n확인할까요?'}</AccessibleText>
            <AccessibleText className="photo-offer-guide">{'카메라만 보면\n바로 확인할 수 있어요.'}</AccessibleText>
          </div>
          <div className="photo-offer-actions">
            <HelpPress className="photo-teal" label="얼굴 등록하기" onActivate={() => goToScreen('A-07')} />
            <HelpPress className="photo-teal" label="다음에 할게요" onActivate={declineFace} />
          </div>
        </section>
      ) : (
        <section className="photo-done-card" data-geometry-lock aria-label="본인 확인 완료">
          <img src={doneCheck} alt="" width="160" height="160" />
          <p className="photo-done-title">{greeted.screen.join('\n')}</p>
          <p className="photo-done-guide">{GUIDE}</p>
          <GoNow onActivate={goNext} />
        </section>
      )}
    </PhotoShell>
  );
}

function GoNow({ onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-teal${pressed ? ' is-pressed' : ''}`} {...handlers}>
      메뉴 보기
    </button>
  );
}
