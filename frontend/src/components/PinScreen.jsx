import { useRef, useState } from 'react';
import lockIcon from '../assets/photo/lock.svg';
import { ApiError } from '../api/client';
import { resolveIdentityStep } from '../api/fieldErrorMap';
import { verifyIdentity } from '../api/kiosk';
import { announce, useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { markAlreadyVerifiedToast } from './AlreadyVerifiedToast';
import { isValidPin, toApiBirthDate } from '../kiosk/device/birthDate';
import {
  clearBirthDigits,
  getBirthDigits,
  setIdentityScreenError,
} from '../kiosk/identityDraft';
import { cancelIdentity } from '../guestAccess';
import { goToScreen } from '../screenFlow';
import { applyVerified } from '../kiosk/identitySuccess';
import { SESSION_ID_KEY } from '../kioskSession';
import { IdentityErrorLine, IdentityPad, IdentitySteps } from './IdentityCard';
import PhotoShell from './PhotoShell';
import usePressFeedback from '../usePressFeedback';

// A-03 · RUN011 비밀번호 (본인 확인 2/2) · API-ACC-03
// ACC-03 는 [확인] 핸들러에서만 부른다. useEffect 에 두지 않는다.
// 요청 중 재진입은 isSubmittingRef(동기)로 막는다 — busy state 만으로는 연타·이중 호출을 못 막음.

export default function PinScreen({ fontSizeMode, onToggleFontSize }) {
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lock, setLock] = useState('');
  const [lockNote, setLockNote] = useState('');
  // setState 는 비동기라 같은 틱에 submit 이 두 번 들어오면 busy 검사만으로는 부족하다
  const isSubmittingRef = useRef(false);
  // 화면에 뜬 오류·잠금 안내만 읽는다. 키패드 숫자는 읽지 않는다.
  useSpokenError(lock ? '' : error);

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

    // 생년월일이 없으면 그 단계로 돌려보낸다. 세션이 없으면 날짜를 지우지 않고 이유를 보여 준다.
    // 세션이 없을 때 날짜 화면으로 보내면, 비밀번호를 눌러도 다음 화면으로 안 간 것처럼 보인다.
    if (!parsed.ok) {
      isSubmittingRef.current = false;
      setBusy(false);
      clearBirthDigits();
      setIdentityScreenError(['생년월일을 다시 눌러 주세요.']);
      goToScreen('A-02');
      return;
    }
    if (!sessionId) {
      isSubmittingRef.current = false;
      setBusy(false);
      setError('서버에 연결되지 않아 확인을 마치지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      return;
    }

    try {
      // API-ACC-03 — [확인]에서만 호출
      const res = await verifyIdentity(sessionId, {
        birthDate: parsed.birth_date,
        pin: digits,
      });
      applyVerified(res, 'PIN');
      window.dispatchEvent(new CustomEvent('kiosk-action', {
        detail: { screen: 'A-03', label: '확인' },
      }));
    } catch (err) {
      // ★ SESSION_INVALID는 user_sentences가 없고 next_action이 none — 비밀번호 탓이 아니다.
      //   정리·대기 화면·P-01 은 SessionEndedPopup 이 이미 했다. 여기서는 아무것도 하지 않는다.
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;

      // 409 는 이미 확인된 성공이다. 다음 화면으로 가고 그 위에 토스트를 띄운다.
      if (err instanceof ApiError && err.code === 'ALREADY_VERIFIED') {
        markAlreadyVerifiedToast();
        applyVerified({}, 'PIN');
        window.dispatchEvent(new CustomEvent('kiosk-action', {
          detail: { screen: 'A-03', label: '확인' },
        }));
        return;
      }

      // 얼굴은 얼굴만 쉬고 번호는 그대로 쓸 수 있다. 서버도 얼굴 실패를 PIN 잠금에 넣지 않는다(회원 없이 기록됨)
      if (err instanceof ApiError && err.code === 'IDENTITY_LOCKED') {
        const level = String(err.details?.lock_level || '');
        const nextLock = /account/i.test(level) ? 'account' : /30/.test(level) ? '30min' : '1min';
        const sentences = err.sentences || [];
        setLock(nextLock);
        if (nextLock === '1min') {
          setLockNote('1분 뒤에 다시 눌러주세요.');
        } else if (nextLock === '30min') {
          setLockNote('비밀번호가 여러 번 맞지 않았어요.\n30분 뒤에 다시 해주세요.');
        } else {
          // 서버 문장이 오면 그 문장을 우선한다.
          setLockNote(sentences.filter(Boolean).join('\n') || '담당자에게 접수했어요.\n면사무소에서 연락드릴 거예요.');
        }
        setDigits('');
        setError('');
        return;
      }

      const sentences = err instanceof ApiError ? err.sentences : null;
      const left = err instanceof ApiError ? err.details?.remaining_attempts : null;
      const remain = left == null || left === '' ? '' : ` (${left}번 남음)`;
      const wrongPin = `비밀번호가 맞지 않아요.${remain}`;
      const message = err instanceof ApiError && err.code === 'IDENTITY_FAILED'
        ? wrongPin
        : (sentences?.length ? sentences.join(' ') : '비밀번호를 다시 눌러 주세요.');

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
  const hardLock = lock === '30min' || lock === 'account';
  const inputLocked = busy || locked;
  const ready = isValidPin(digits) && !inputLocked;
  // 잠금 안내 뒤에도 세션은 남기고, 들어온 곳의 비회원 화면으로 간다.
  const seePublic = () => {
    cancelIdentity();
  };
  const lockTitle = lock === 'account' ? '본인확인이\n잠겼어요' : '30분 동안\n본인확인이 잠겼어요';
  const spokenLock = lock === '1min'
    ? ['잠시 뒤에 다시 해주세요', '이 기기에서는 1분 동안 입력할 수 없어요.', lockNote]
    : hardLock
      ? [lockTitle, lockNote]
      : [];
  useSpokenLines(locked, spokenLock);

  return (
    <PhotoShell
      scene="intro"
      screen="A-03"
      blurBehind
      brandBlur
      hideNote
      hideWelcome={hardLock}
      title={lock === '1min' ? '잠시 뒤에 다시 해주세요' : '비밀번호를 눌러주세요'}
      guide={lock === '1min' ? '이 기기에서는 1분 동안 입력할 수 없어요.' : '숫자 4자리를 눌러주세요.'}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {hardLock ? (
        <section className="photo-lock-card" data-geometry-lock aria-label="본인 확인 잠금">
          <img src={lockIcon} alt="" width="160" height="160" />
          <p className="photo-lock-title">{lockTitle}</p>
          <p className="photo-lock-guide">{lockNote}</p>
          <PublicButton onActivate={seePublic} />
          {lock === 'account' ? (
            // 동작 미정. 지금은 잠금 안내만 읽어 준다.
            <StaffButton note={lockNote} />
          ) : null}
        </section>
      ) : (
        <section className="photo-id-card" data-geometry-lock aria-label="비밀번호 입력">
          <IdentitySteps step={2} />
          <div className="photo-pin-row">
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className={`photo-pin${error ? ' is-error' : ''}${digits.length > index ? ' is-filled' : ''}`}>
                {digits.length > index ? '●' : '—'}
              </span>
            ))}
          </div>
          <IdentityErrorLine bold={lock === '1min'}>{lock === '1min' ? lockNote : error}</IdentityErrorLine>
          <IdentityPad
            nextLabel="확인"
            nextDisabled={!ready}
            busy={busy}
            locked={locked}
            onDigit={append}
            onClear={backspace}
            onNext={submit}
          />
        </section>
      )}
      {lock === '1min' ? <PublicButton className="photo-public-float" onActivate={seePublic} /> : null}
    </PhotoShell>
  );
}

function PublicButton({ onActivate, className = '' }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-teal${className ? ` ${className}` : ''}${pressed ? ' is-pressed' : ''}`} {...handlers}>
      공개 정보 보기
    </button>
  );
}

function StaffButton({ note }) {
  const { pressed, handlers } = usePressFeedback(() => {
    if (note) announce(note.split('\n'));
  });
  return (
    <button type="button" className={`photo-white-action${pressed ? ' is-pressed' : ''}`} {...handlers}>
      담당자 안내
    </button>
  );
}
