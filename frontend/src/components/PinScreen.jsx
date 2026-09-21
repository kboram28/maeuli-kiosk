import { useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError, clearSessionToken } from '../api/client';
import { verifyIdentity } from '../api/kiosk';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { BIRTH_KEY, MEMBER_NAME_KEY, SESSION_ID_KEY } from '../kioskSession';

function IconHome() {
  return (
    <svg className="idle-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M12 32.5 36 12l24 20.5V60a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V32.5Z" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M28 64V42h16v22" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
    </svg>
  );
}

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

function ConfirmButton({ disabled, busy, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled && !busy });

  return (
    <button
      type="button"
      className={`id-key id-key--next${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || busy}
      {...handlers}
    >
      <AccessibleText as="span">{busy ? '확인 중' : '확인'}</AccessibleText>
    </button>
  );
}

export default function PinScreen() {
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const append = (value) => {
    setError('');
    setDigits((current) => (current.length >= 4 ? current : `${current}${value}`));
  };

  const backspace = () => {
    setError('');
    setDigits((current) => current.slice(0, -1));
  };

  const goHome = () => goToScreen('A-01');

  const submit = async () => {
    if (digits.length !== 4 || busy) return;
    const birthDate = window.sessionStorage.getItem(BIRTH_KEY);
    const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (!birthDate || !sessionId) {
      goToScreen('A-02');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const res = await verifyIdentity(sessionId, { birthDate, pin: digits });
      if (res?.member?.display_name) {
        window.sessionStorage.setItem(MEMBER_NAME_KEY, res.member.display_name);
      }
      window.dispatchEvent(new CustomEvent('kiosk-action', {
        detail: { screen: 'A-03', label: '확인' },
      }));
    } catch (err) {
      // ★ SESSION_INVALID는 user_sentences가 없고 next_action이 none — 비밀번호 탓이 아니다.
      //   「비밀번호를 다시 눌러 주세요」를 띄우면 어르신이 멀쩡한 번호를 계속 누른다.
      //   세션을 정리하고 대기 화면으로 보낸다. (2026-09-21 백엔드 확인 · 명세 2.4 표)
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') {
        clearSessionToken();
        window.sessionStorage.clear();       // 입력한 생년월일·세션 id까지 지운다
        goToScreen('A-01');                  // A-01 = 대기 화면
        return;
      }
      const sentences = err instanceof ApiError
        ? err.sentences
        : null;
      setError(sentences?.join(' ') || '비밀번호를 다시 눌러 주세요.');
      setDigits('');
    } finally {
      setBusy(false);
    }
  };

  const ready = digits.length === 4 && !busy;

  return (
    <div className="id-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <button type="button" className="idle-home-btn" aria-label="처음으로" onClick={goHome}>
          <IconHome />
        </button>
      </header>

      <section className="id-stage" data-geometry-lock aria-label="비밀번호 입력">
        <div className="id-card">
          <div className="id-card-head">
            <AccessibleText className="id-title">이용 전 본인 확인</AccessibleText>
            <span className="id-step">2 / 2</span>
          </div>
          <AccessibleText className="id-guide">비밀번호 4자리를 눌러주세요</AccessibleText>

          <button
            type="button"
            className="id-display pin-display"
            aria-label="입력한 비밀번호, 누르면 한 자리 지워집니다"
            onClick={backspace}
          >
            <span className="pin-slots">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`pin-slot${digits.length > index ? ' is-filled' : ''}`}
                />
              ))}
            </span>
          </button>
          <AccessibleText className="id-example">숫자 4자리 · 다른 사람에게 보이지 않게 가려집니다</AccessibleText>
          {error ? <AccessibleText className="id-error">{error}</AccessibleText> : null}

          <div className="id-pad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
              <DigitButton key={key} label={key} onPress={() => append(key)} />
            ))}
            <DigitButton className="id-key--zero" label="0" onPress={() => append('0')} />
            <ConfirmButton disabled={!ready} busy={busy} onActivate={submit} />
          </div>

          <button type="button" className="id-cancel" onClick={goHome}>
            <AccessibleText as="span">취소하고 돌아가기</AccessibleText>
          </button>
          <AccessibleText className="id-footnote">
            처음 온 사람만 생년월일과 비밀번호를 한 번 확인합니다
          </AccessibleText>
        </div>
      </section>
    </div>
  );
}
