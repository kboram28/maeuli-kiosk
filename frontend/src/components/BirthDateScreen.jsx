import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getSessionToken, setSessionToken } from '../api/client';
import { startSession } from '../api/kiosk';
import { useSpokenError } from '../kiosk/speech/announce';
import { formatBirthDisplay, toApiBirthDate } from '../kiosk/device/birthDate';
import {
  clearIdentityDraft,
  consumeIdentityScreenError,
  setBirthDigits,
} from '../kiosk/identityDraft';
import { cancelIdentity } from '../guestAccess';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { SESSION_ID_KEY } from '../kioskSession';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-02 · SC-01 생년월일 입력 (본인 확인 1/2)

function DigitButton({ className = '', label, onPress }) {
  return (
    <button
      type="button"
      className={`id-key${className ? ` ${className}` : ''}`}
      onClick={onPress}
    >
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

function NextButton({ disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });

  return (
    <button
      type="button"
      className={`id-key id-key--next${pressed ? ' is-pressed' : ''}`}
      disabled={disabled}
      {...handlers}
    >
      <AccessibleText as="span">다음</AccessibleText>
    </button>
  );
}

export default function BirthDateScreen({ fontSizeMode, onToggleFontSize }) {
  const [digits, setDigits] = useState('');
  // VALIDATION_FAILED 등으로 이 단계로 돌아올 때 서버 user_sentences 표시
  const [error, setError] = useState('');
  // 화면에 뜬 날짜 오류만 읽는다.
  useSpokenError(error);

  useEffect(() => {
    const pending = consumeIdentityScreenError();
    if (pending?.sentences?.length) {
      setError(pending.sentences.join(' '));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    // applyToken:false — StrictMode 가 mount→unmount→mount 할 때
    // 먼저 끝난(죽은) 요청이 최신 session_token 을 덮어쓰지 않게 한다
    // 대기 화면 로그인이 이미 세션을 열었으면 또 시작하지 않는다.
    if (getSessionToken()) return undefined;
    startSession({ applyToken: false })
      .then((res) => {
        if (!alive || !res?.session_id) return;
        setSessionToken(res.session_token);
        window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const append = (value) => {
    setDigits((current) => {
      if (current.length >= 8) return current;
      const next = `${current}${value}`;
      setError(next.length === 8 && !toApiBirthDate(next).ok ? '없는 날짜예요. 다시 눌러 주세요.' : '');
      return next;
    });
  };

  const backspace = () => {
    setError('');
    setDigits((current) => current.slice(0, -1));
  };

  // 취소는 세션을 끝내지 않는다. 들어온 곳의 비회원 화면으로 돌아간다.
  const cancelAndLeave = () => {
    clearIdentityDraft();
    cancelIdentity();
  };

  const goNext = () => {
    // API 호출 전 프론트 검증 — 잠금 횟수에 영향 주지 않음
    const parsed = toApiBirthDate(digits);
    if (!parsed.ok) return;
    // 개인정보이므로 sessionStorage 금지 → 메모리에만 보관
    setBirthDigits(digits);
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-02', label: '다음' },
    }));
  };

  const ready = toApiBirthDate(digits).ok;

  return (
    <div className="id-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>

      <section className="id-stage" data-geometry-lock aria-label="생년월일 입력">
        <div className="id-card">
          <div className="id-card-head">
            <AccessibleText className="id-title">이용 전 본인 확인</AccessibleText>
            <span className="id-step">1 / 2</span>
          </div>
          <AccessibleText className="id-guide">생년월일 8자리를 눌러주세요</AccessibleText>

          <button
            type="button"
            className={`id-display${error ? ' is-error' : ''}`}
            aria-label="입력한 생년월일, 누르면 한 자리 지워집니다"
            onClick={backspace}
          >
            <AccessibleText as="span" className={digits ? 'id-display-value' : 'id-display-placeholder'}>
              {digits ? formatBirthDisplay(digits) : '1952 · 03 · 16'}
            </AccessibleText>
          </button>
          {error ? (
            <AccessibleText className="id-error">{error}</AccessibleText>
          ) : (
            <AccessibleText className="id-example">예: 1952년 3월 16일 → 19520316</AccessibleText>
          )}

          <div className="id-pad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
              <DigitButton key={key} label={key} onPress={() => append(key)} />
            ))}
            <DigitButton className="id-key--clear" label="지우기" onPress={backspace} />
            <DigitButton className="id-key--zero" label="0" onPress={() => append('0')} />
            <NextButton disabled={!ready} onActivate={goNext} />
          </div>

          <button type="button" className="id-cancel" onClick={cancelAndLeave}>
            <AccessibleText as="span">취소하고 돌아가기</AccessibleText>
          </button>
          <AccessibleText className="id-footnote">
            처음 온 사람만 생년월일과 비밀번호를 한 번 확인합니다
          </AccessibleText>
        </div>
      </section>
      <KioskBar screen="A-02" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
