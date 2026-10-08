import { useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError, clearSessionToken } from '../api/client';
import { resolveIdentityStep } from '../api/fieldErrorMap';
import { feText } from '../api/fallbackText';
import { verifyIdentity } from '../api/kiosk';
import { announce, useSpokenError } from '../kiosk/speech/announce';
import { isValidPin, toApiBirthDate } from '../kiosk/device/birthDate';
import {
  clearBirthDigits,
  clearIdentityDraft,
  getBirthDigits,
  setIdentityScreenError,
} from '../kiosk/identityDraft';
import { cancelIdentity } from '../guestAccess';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { MEMBER_NAME_KEY, SESSION_ID_KEY } from '../kioskSession';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-03 · SC-01-B 비밀번호 입력 (본인 확인 2/2) · API-ACC-03
// ACC-03 는 [확인] 핸들러에서만 부른다. useEffect 에 두지 않는다.
// 요청 중 재진입은 isSubmittingRef(동기)로 막는다 — busy state 만으로는 연타·이중 호출을 못 막음.

function DigitButton({ className = '', label, onPress, disabled = false }) {
  return (
    <button
      type="button"
      className={`id-key${className ? ` ${className}` : ''}`}
      disabled={disabled}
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

export default function PinScreen({ fontSizeMode, onToggleFontSize }) {
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lock, setLock] = useState('');
  const [lockNote, setLockNote] = useState('');
  // setState 는 비동기라 같은 틱에 submit 이 두 번 들어오면 busy 검사만으로는 부족하다
  const isSubmittingRef = useRef(false);
  // 화면에 뜬 오류·잠금 안내만 읽는다. 키패드 숫자는 읽지 않는다.
  useSpokenError(error);
  useSpokenError(lockNote);

  const append = (value) => {
    if (isSubmittingRef.current || busy) return;
    setError('');
    setDigits((current) => (current.length >= 4 ? current : `${current}${value}`));
  };

  const backspace = () => {
    if (isSubmittingRef.current || busy) return;
    setError('');
    setDigits((current) => current.slice(0, -1));
  };

  const submit = async () => {
    // PIN 은 문자열 그대로 — Number 변환 금지(앞자리 0 유지)
    // 동기 가드를 먼저 — StrictMode·연타·키+포인터 중복에도 ACC-03 는 1회만
    if (!isValidPin(digits) || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');

    const birthRaw = getBirthDigits();
    const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
    const parsed = toApiBirthDate(birthRaw);

    // 생년월일이 없거나 형식이 깨졌으면 API 를 부르지 않고 생년월일 단계로
    if (!parsed.ok || !sessionId) {
      isSubmittingRef.current = false;
      setBusy(false);
      clearBirthDigits();
      goToScreen('A-02');
      return;
    }

    try {
      // API-ACC-03 — [확인]에서만 호출
      const res = await verifyIdentity(sessionId, {
        birthDate: parsed.birth_date,
        pin: digits,
      });
      if (res?.member?.display_name) {
        window.sessionStorage.setItem(MEMBER_NAME_KEY, res.member.display_name);
      }
      clearBirthDigits(); // 본인 확인 끝나면 생년월일 초안 비움
      window.dispatchEvent(new CustomEvent('kiosk-action', {
        detail: { screen: 'A-03', label: '확인' },
      }));
    } catch (err) {
      // ★ SESSION_INVALID는 user_sentences가 없고 next_action이 none — 비밀번호 탓이 아니다.
      //   세션을 정리하고 대기 화면으로 보낸다. (2026-09-21 백엔드 확인 · 명세 2.4 표)
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') {
        // 대기 화면으로 가기 직전. 서버는 이 오류 문장을 주지 않아 G-08 을 쓴다.
        const { screen, speech } = feText('G-08');
        await announce(screen, { speech, listenAfter: false });
        clearSessionToken();
        clearIdentityDraft();
        window.sessionStorage.clear();
        goToScreen('A-01');
        return;
      }

      if (err instanceof ApiError && err.code === 'IDENTITY_LOCKED') {
        const level = String(err.details?.lock_level || '');
        const nextLock = /account/i.test(level) ? 'account' : /30/.test(level) ? '30min' : '1min';
        const sentences = err.sentences || [];
        setLock(nextLock);
        if (nextLock === '1min') {
          setLockNote('1분 뒤에 열려요. (이 단말에서만 잠깁니다)');
        } else if (nextLock === '30min') {
          setLockNote(sentences[0] || '30분 뒤에 열려요. (이 단말에서만 잠깁니다)');
        } else {
          setLockNote(sentences.slice(1).join(' ') || '면사무소에서 연락드릴 거예요.');
        }
        setDigits('');
        setError('');
        return;
      }

      const sentences = err instanceof ApiError ? err.sentences : null;
      const message = sentences?.length
        ? sentences.join(' ')
        : '비밀번호를 다시 눌러 주세요.'; // fallbackText 에 맞는 G-ID 없음 → 기존 문구 유지

      // 400 VALIDATION_FAILED — field_errors 로 단계 결정 후 그 화면에서 문구 표시
      // TODO(popupQueue): 나중에 팝업 큐로 바꾸고, 확인 뒤에 단계 이동하도록 옮긴다.
      if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
        if (import.meta.env.DEV) {
          console.info('[ACC-03] field_errors', err.fieldErrors);
        }
        const step = resolveIdentityStep(err.fieldErrors);
        if (step === 'BIRTH_DATE') {
          clearBirthDigits();
          setDigits('');
          setIdentityScreenError(sentences);
          goToScreen('A-02');
          return;
        }
        // PIN 단계이거나 매핑 없음 → 이 화면에 문구, PIN 만 비움 (생년월일 유지)
        setError(message);
        setDigits('');
        return;
      }

      // 401 IDENTITY_FAILED — 비밀번호 단계에서 다시 (생년월일 유지)
      setError(message);
      setDigits('');
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  const locked = lock !== '';
  const inputLocked = busy || locked;
  const ready = isValidPin(digits) && !inputLocked;
  // 잠금 안내 뒤에도 세션은 남기고, 들어온 곳의 비회원 화면으로 간다.
  const seePublic = () => {
    cancelIdentity();
  };

  return (
    <div className="id-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>

      <section className="id-stage" data-geometry-lock aria-label="비밀번호 입력">
        <div className="id-card">
          <div className="id-card-head">
            <AccessibleText className="id-title">이용 전 본인 확인</AccessibleText>
            <span className="id-step">2 / 2</span>
          </div>
          <AccessibleText className={`id-guide${locked ? ' is-warn' : ''}`}>
            {lock === 'account'
              ? '담당자에게 접수했어요'
              : locked
                ? '잠시 뒤에 다시 해 주세요'
                : '비밀번호 4자리를 눌러주세요'}
          </AccessibleText>

          <button
            type="button"
            className={`id-display pin-display${error ? ' is-error' : ''}${locked ? ' is-locked' : ''}`}
            aria-label="입력한 비밀번호, 누르면 한 자리 지워집니다"
            disabled={inputLocked}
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
          {locked ? null : (
            <AccessibleText className="id-example">숫자 4자리 · 다른 사람에게 보이지 않게 가려집니다</AccessibleText>
          )}
          {locked && lockNote ? <AccessibleText className="id-error">{lockNote}</AccessibleText> : null}
          {error ? <AccessibleText className="id-error">{error}</AccessibleText> : null}

          <div className={`id-pad${locked ? ' is-locked' : ''}`}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
              <DigitButton
                key={key}
                label={key}
                disabled={inputLocked}
                onPress={() => append(key)}
              />
            ))}
            <DigitButton
              className="id-key--clear"
              label="지우기"
              disabled={inputLocked}
              onPress={backspace}
            />
            <DigitButton
              className="id-key--zero"
              label="0"
              disabled={inputLocked}
              onPress={() => append('0')}
            />
            <ConfirmButton disabled={!ready} busy={busy} onActivate={submit} />
          </div>

          <button
            type="button"
            className="id-cancel"
            onClick={locked ? seePublic : error ? () => goToScreen('A-02') : () => cancelIdentity()}
            disabled={busy}
          >
            <AccessibleText as="span">
              {locked ? '공개 정보 보기' : error ? '이전으로' : '취소하고 돌아가기'}
            </AccessibleText>
          </button>
          <AccessibleText className="id-footnote">
            처음 온 사람만 생년월일과 비밀번호를 한 번 확인합니다
          </AccessibleText>
        </div>
      </section>
      <KioskBar screen="A-03" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
