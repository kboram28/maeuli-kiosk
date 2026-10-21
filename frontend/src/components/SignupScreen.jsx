import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import PhotoShell from './PhotoShell';
import { IdentityErrorLine, IdentityPad } from './IdentityCard';
import lockIcon from '../assets/photo/lock.svg';
import { ApiError } from '../api/client';
import { applyVerified } from '../kiosk/identitySuccess';
import stepArrow from '../assets/photo/step-arrow.svg';
import stepCheck from '../assets/photo/step-check.svg';
import { ensureSession } from '../ensureSession';
import { newRequestKey, registerMember, verifyIdentity } from '../api/kiosk';
import { SESSION_ID_KEY } from '../kioskSession';
import { getScreenFromUrl, goToScreen } from '../screenFlow';
import {
  GENDER_VALUE,
  applyRegistered,
  checkBirthDate,
  confirmedKey,
  extractName,
  formatPhone,
  isAllowedPin,
  normalizePhone,
  parseGender,
  signupErrorScreen,
} from '../kiosk/signup/signupRules';
import { clearSignupDraft, patchSignupDraft, readSignupDraft } from '../kiosk/signup/signupDraft';
import { SIGNUP_TEST_NAME, isSignupTestName } from '../kiosk/signup/signupTestAccount';

// 회원가입 S-36 · S-37 · S-38. 가운데 칸만 단계마다 바꾸고, 바깥 틀은 본인 확인과 같은 PhotoShell.
// 같은 이름·생년월일(P-19)은 마지막 단계 위의 창이다. 별도 주소로 나누지 않는다.

const STEP_LABELS = ['이름·생년월일', '성별·연락처', '비밀번호'];

function StepMark({ n, label, state }) {
  return (
    <div className={`photo-step is-${state}`}>
      <span className="photo-step-ball">{n}</span>
      {state === 'done' ? <img className="photo-step-check" src={stepCheck} alt="" /> : null}
      <b>{label}</b>
    </div>
  );
}

function SignupSteps({ step }) {
  return (
    <div className="photo-steps signup-steps" aria-label={`회원가입 ${step}단계`}>
      {STEP_LABELS.map((label, index) => {
        const n = index + 1;
        const state = step > n ? 'done' : step === n ? 'now' : 'next';
        return (
          <span className="signup-step" key={label}>
            {index > 0 ? <img className="photo-step-arrow" src={stepArrow} alt="" width="80" height="160" /> : null}
            <StepMark n={String(n)} label={label} state={state} />
          </span>
        );
      })}
    </div>
  );
}

function koreanBirth(digits) {
  if (digits.length < 8) return '';
  return `${digits.slice(0, 4)}년 ${Number(digits.slice(4, 6))}월 ${Number(digits.slice(6, 8))}일`;
}

function genderLabel(value) {
  if (value === GENDER_VALUE.FEMALE) return '여성';
  if (value === GENDER_VALUE.MALE) return '남성';
  return '';
}

function Dashes({ count }) {
  return '— '.repeat(count).trim();
}

export default function SignupScreen({ step, fontSizeMode, onToggleFontSize }) {
  const [phase, setPhase] = useState(() => {
    if (step === 3) return 'enter';
    if (step === 1) {
      // 시연 계정 전용 — 음성 시험 뒤 지움. 이름이 비어 있으면 김영수를 넣고 듣기 단계를 건너뛴다.
      if (SIGNUP_TEST_NAME && !readSignupDraft().name) {
        patchSignupDraft({ name: SIGNUP_TEST_NAME });
      }
      if (readSignupDraft().name) return 'form';
    }
    return 'listen';
  });
  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [lock, setLock] = useState('');
  const [lockNote, setLockNote] = useState('');
  const [draft, setDraft] = useState(() => readSignupDraft());

  const remember = (partial) => {
    patchSignupDraft(partial);
    setDraft(readSignupDraft());
  };

  useEffect(() => {
    ensureSession().catch(() => {});
    return () => {
      const next = getScreenFromUrl();
      if (next !== 'A-11' && next !== 'A-12' && next !== 'A-13') clearSignupDraft();
    };
  }, []);

  // 이름·성별은 말로 받는다. 음성 루프가 이 화면에서만 kiosk-signup-heard 를 보낸다.
  useEffect(() => {
    if (phase !== 'listen') return undefined;
    const onHeard = (event) => {
      const text = event.detail?.text || '';
      if (step === 1) {
        const name = extractName(text);
        if (!name) {
          setHint('한 번 더 말씀해 주세요.');
          return;
        }
        remember({ name });
        setHint('');
        setPhase('form');
        return;
      }
      const gender = parseGender(text);
      if (!gender) {
        setHint('‘여자’ 또는 ‘남자’라고 말씀해 주세요.');
        return;
      }
      remember({ gender });
      setHint('');
      setPhase('form');
    };
    window.addEventListener('kiosk-signup-heard', onHeard);
    const timer = window.setTimeout(() => {
      setHint(step === 1
        ? '말씀이 없으면 한 번 더 여쭤봐요.'
        : '성별·연락처는 안 적어도 가입돼요.');
    }, 5000);
    return () => {
      window.removeEventListener('kiosk-signup-heard', onHeard);
      window.clearTimeout(timer);
    };
  }, [phase, step]);

  const openPad = (nextDigits) => {
    setDigits(nextDigits);
    setError('');
    setPhase('pad');
  };

  const submitBirth = () => {
    const checked = checkBirthDate(digits);
    if (!checked.ok) {
      setError('없는 날짜예요. 다시 눌러주세요.');
      return;
    }
    remember({ birthDigits: digits, birthDate: checked.value });
    setPhase('form');
  };

  const submitPhone = () => {
    const phone = normalizePhone(digits);
    if (!phone) return;
    remember({ phoneDigits: digits, phone });
    setPhase('form');
  };

  const submitPin = () => {
    if (phase === 'enter') {
      if (!isAllowedPin(digits)) {
        setDigits('');
        setError('쉬운 번호는 쓸 수 없어요. 다른 번호를 눌러 주세요.');
        return;
      }
      remember({ pin: digits });
      setDigits('');
      setError('');
      setPhase('confirm');
      return;
    }
    if (digits !== draft.pin) {
      setError('처음 누른 번호와 달라요. 다시 눌러주세요.');
      return;
    }
    setError('');
    setPhase('review');
  };

  const showLock = (err) => {
    const level = String(err.details?.lock_level || '');
    const nextLock = /account/i.test(level) ? 'account' : /30/.test(level) ? '30min' : '1min';
    const sentences = err.sentences || [];
    setLock(nextLock);
    if (nextLock === '1min') setLockNote('1분 뒤에 다시 눌러주세요.');
    else if (nextLock === '30min') setLockNote('비밀번호가 여러 번 맞지 않았어요.\n30분 뒤에 다시 해주세요.');
    else setLockNote(sentences.filter(Boolean).join('\n') || '담당자에게 접수했어요.\n면사무소에서 연락드릴 거예요.');
    setDigits('');
    setError('');
    setPhase('enter');
    setBusy(false);
  };

  const failTo = (where) => {
    remember({ key: newRequestKey(), pin: '' });
    setDialog(false);
    setBusy(false);
    if (where === 'S-36') {
      goToScreen('A-11');
      return;
    }
    setDigits('');
    setError(where === 'S-38p'
      ? '쓸 수 없는 번호예요. 다른 번호를 눌러 주세요.'
      : '번호를 다시 눌러 주세요.');
    setPhase('enter');
  };

  const finish = async (confirmed) => {
    if (busy) return;
    const current = readSignupDraft();
    if (!current.name || !current.birthDate || !isAllowedPin(current.pin)) {
      failTo(!current.name || !current.birthDate ? 'S-36' : 'S-38');
      return;
    }
    setBusy(true);
    let sessionId = '';
    try {
      await ensureSession();
      sessionId = window.sessionStorage.getItem(SESSION_ID_KEY) || '';
      if (!sessionId) throw new Error('NO_SESSION');
      const key = current.key || newRequestKey();
      if (!current.key) remember({ key });
      const res = await registerMember(sessionId, {
        name: current.name,
        birthDate: current.birthDate,
        pin: current.pin,
        gender: current.gender,
        phone: current.phone,
        confirmed,
        idempotencyKey: confirmed ? confirmedKey(key) : key,
      });
      const home = applyRegistered(res, current.name);
      clearSignupDraft();
      goToScreen(home ? 'A-05' : 'A-02');
    } catch (err) {
      const where = signupErrorScreen(err);
      // 시연 계정 전용 — 음성 시험 뒤 지움. 같은 이름·생년월일은 가입 대신 로그인한다.
      if (where === 'P-19' && isSignupTestName(current.name)) {
        try {
          const res = await verifyIdentity(sessionId, {
            birthDate: current.birthDate,
            pin: current.pin,
          });
          applyVerified(res, 'PIN');
          clearSignupDraft();
          goToScreen('A-05');
        } catch (loginErr) {
          if (loginErr instanceof ApiError && loginErr.code === 'IDENTITY_LOCKED') {
            showLock(loginErr);
            return;
          }
          if (loginErr instanceof ApiError && loginErr.code === 'IDENTITY_FAILED') {
            const left = loginErr.details?.remaining_attempts;
            const remain = left == null || left === '' ? '' : ` (${left}번 남음)`;
            setDigits('');
            setError(`시연 계정의 생년월일·번호와 달라요.${remain}`);
            setPhase('enter');
            setBusy(false);
            return;
          }
          setBusy(false);
          setError('저장하지 못했어요. 다시 눌러 주세요.');
        }
        return;
      }
      if (where === 'P-19') {
        setDialog(true);
        setBusy(false);
        return;
      }
      if (where) {
        failTo(where);
        return;
      }
      setBusy(false);
      setError('저장하지 못했어요. 다시 눌러 주세요.');
    }
  };

  const shell = (title, guide, body) => (
    <PhotoShell
      scene="intro"
      screen={step === 1 ? 'A-11' : step === 2 ? 'A-12' : 'A-13'}
      blurBehind
      brandBlur
      hideNote
      title={title}
      guide={guide}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {body}
      {dialog ? (
        <div className="signup-dim" role="dialog" aria-label="같은 이름과 생년월일 확인">
          <div className="signup-dialog">
            <AccessibleText as="p" className="signup-dialog-title">같은 이름과 생년월일로 가입한 분이 있어요</AccessibleText>
            <AccessibleText as="p" className="signup-dialog-who">{draft.name} · {koreanBirth(draft.birthDigits)}</AccessibleText>
            <AccessibleText as="p" className="signup-hint">다른 분이 맞으면 [네, 가입할게요]를 눌러 주세요.</AccessibleText>
            <div className="signup-dialog-actions">
              <button type="button" className="signup-side" onClick={() => setDialog(false)}>
                <AccessibleText as="span">아니요</AccessibleText>
              </button>
              <button type="button" className="signup-next" disabled={busy} onClick={() => finish(true)}>
                <AccessibleText as="span">{busy ? '가입 중' : '네, 가입할게요'}</AccessibleText>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PhotoShell>
  );

  if (lock) {
    return shell(
      lock === '1min' ? '잠시 뒤에 다시 해주세요' : '비밀번호를 눌러주세요',
      lock === '1min' ? '이 기기에서는 1분 동안 입력할 수 없어요.' : lockNote,
      (
        <section className="photo-lock-card" data-geometry-lock aria-label="본인 확인 잠금">
          <img src={lockIcon} alt="" width="160" height="160" />
          <p className="photo-lock-title">{lock === '1min' ? '잠시 뒤에 다시 해주세요' : '비밀번호를 눌러주세요'}</p>
          <p className="photo-lock-guide">{lockNote}</p>
        </section>
      ),
    );
  }

  if (phase === 'pad' || step === 3 && phase !== 'review') {
    const birth = step === 1;
    const phone = step === 2;
    const max = birth || phone ? (birth ? 8 : 8) : 4;
    const title = birth
      ? (error ? '생년월일을 알려주세요' : '생년월일을 눌러 주세요')
      : phone
        ? '핸드폰 번호를 눌러 주세요'
        : (error && phase === 'confirm'
          ? '비밀번호가 서로 달라요'
          : phase === 'confirm'
            ? '비밀번호를 재확인해 주세요'
            : '비밀번호를 입력해 주세요');
    const guide = birth
      ? '태어난 날짜 8자리를 눌러주세요.'
      : phone
        ? '010 다음 숫자 8자리를 눌러주세요.'
        : phase === 'enter'
          ? '숫자 4자리를 눌러주세요.'
          : '방금 누른 4자리를 한 번 더 눌러주세요.';
    const ready = digits.length === (birth || phone ? 8 : 4);
    return shell(title, guide, (
      <section className="photo-id-card" data-geometry-lock aria-label={title}>
        <SignupSteps step={step} />
        {birth ? (
          <div className="photo-fields">
            <div className="photo-field is-year"><small>연도</small><strong>{digits.slice(0, 4) || Dashes({ count: 4 })}</strong></div>
            <div className={`photo-field is-month${error ? ' is-error' : ''}`}><small>월</small><strong>{digits.slice(4, 6) || '— —'}</strong></div>
            <div className={`photo-field is-day${error ? ' is-error' : ''}`}><small>일</small><strong>{digits.slice(6, 8) || '— —'}</strong></div>
          </div>
        ) : phone ? (
          <div className="photo-fields signup-phone-fields">
            <div className="photo-field"><small>앞자리</small><strong>010</strong></div>
            <div className="photo-field"><small>가운데</small><strong>{digits.slice(0, 4) || '— — — —'}</strong></div>
            <div className="photo-field"><small>끝자리</small><strong>{digits.slice(4, 8) || '— — — —'}</strong></div>
          </div>
        ) : (
          <div className="photo-pin-row">
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className={`photo-pin${error ? ' is-error' : ''}${digits.length > index ? ' is-filled' : ''}`}>
                {digits.length > index ? '●' : '—'}
              </span>
            ))}
          </div>
        )}
        <IdentityErrorLine>{error}</IdentityErrorLine>
        <IdentityPad
          nextLabel="확인"
          nextDisabled={!ready}
          onDigit={(key) => {
            setError('');
            setDigits((prev) => (prev.length >= max ? prev : `${prev}${key}`));
          }}
          onClear={() => {
            setError('');
            setDigits((prev) => prev.slice(0, -1));
          }}
          onNext={birth ? submitBirth : phone ? submitPhone : submitPin}
        />
      </section>
    ));
  }

  if (step === 3) {
    const whoGender = genderLabel(draft.gender);
    const whoPhone = formatPhone(draft.phone);
    return shell('비밀번호가 맞아요', '아래 [회원가입 완료]를 눌러 주세요.', (
      <section className="photo-signup is-review" data-geometry-lock aria-label="회원가입 완료">
        <SignupSteps step={3} />
        <div className="signup-row">
          <small>비밀번호</small>
          <strong>● ● ● ●</strong>
          <span className="signup-ok">두 번 같아요</span>
        </div>
        <div className="signup-summary">
          <small>가입 정보</small>
          <strong>{draft.name} · {koreanBirth(draft.birthDigits)}</strong>
          <strong>{[whoGender, whoPhone].filter(Boolean).join(' · ') || '성별·연락처는 적지 않았어요'}</strong>
        </div>
        <p className="signup-hint">{error || '가입하면 바로 회원으로 쓸 수 있어요.'}</p>
        <button type="button" className="signup-next" disabled={busy} onClick={() => finish(false)}>
          <AccessibleText as="span">{busy ? '가입 중' : '회원가입 완료'}</AccessibleText>
        </button>
      </section>
    ));
  }

  const named = Boolean(draft.name);
  const born = Boolean(draft.birthDate);
  const title = step === 1
    ? (phase === 'listen' ? '성함을 말씀해 주세요' : born ? '잘 적었어요' : '생년월일을 입력해 주세요')
    : (phase === 'listen' && !draft.gender
      ? '성별을 말씀해 주세요'
      : draft.phone
        ? '잘 적었어요'
        : '핸드폰 번호를 입력해 주세요');
  const guide = step === 1
    ? (phase === 'listen'
      ? '5초 동안 들을게요. 이름 칸에 바로 적어 드려요.'
      : born
        ? '맞으면 아래 [다음]을 눌러 주세요.'
        : '오른쪽 [입력하기]를 눌러 주세요.')
    : (phase === 'listen' && !draft.gender
      ? '‘여자’ 또는 ‘남자’라고 말씀해 주세요.'
      : draft.phone
        ? '맞으면 아래 [다음]을 눌러 주세요.'
        : '오른쪽 [입력하기]를 눌러 주세요.');

  return shell(title, guide, (
    <section className="photo-signup" data-geometry-lock aria-label={step === 1 ? '이름과 생년월일' : '성별과 연락처'}>
      <SignupSteps step={step} />
      {step === 1 ? (
        <>
          <div className="signup-row">
            <small>이름</small>
            <strong className={named ? '' : 'is-placeholder'}>{named ? draft.name : '예: 홍길동'}</strong>
            {phase === 'listen' && !named
              ? <span className="signup-listen">듣는 중 · 5초</span>
              : (
                <button type="button" className="signup-side" onClick={() => { remember({ name: '' }); setPhase('listen'); setHint(''); }}>
                  <AccessibleText as="span">다시 말하기</AccessibleText>
                </button>
              )}
          </div>
          <div className="signup-row">
            <small>생년월일</small>
            <strong className={born ? '' : 'is-placeholder'}>{born ? koreanBirth(draft.birthDigits) : '예: 1948년 3월 12일'}</strong>
            <button type="button" className="signup-side" onClick={() => openPad(draft.birthDigits)}>
              <AccessibleText as="span">{born ? '다시 입력' : '입력하기'}</AccessibleText>
            </button>
          </div>
          <p className="signup-hint">{hint || (born ? '다음은 성별과 연락처예요.' : named ? '이름이 틀리면 [다시 말하기]를 눌러 주세요.' : '')}</p>
        </>
      ) : (
        <>
          <div className="signup-row is-choice">
            <small>성별</small>
            <div className="signup-choices">
              <button
                type="button"
                className={`signup-choice${draft.gender === GENDER_VALUE.FEMALE ? ' is-on' : ''}`}
                onClick={() => { remember({ gender: GENDER_VALUE.FEMALE }); setPhase('form'); }}
              >
                <AccessibleText as="span">여성</AccessibleText>
              </button>
              <button
                type="button"
                className={`signup-choice${draft.gender === GENDER_VALUE.MALE ? ' is-on' : ''}`}
                onClick={() => { remember({ gender: GENDER_VALUE.MALE }); setPhase('form'); }}
              >
                <AccessibleText as="span">남성</AccessibleText>
              </button>
            </div>
          </div>
          <div className="signup-row">
            <small>연락처</small>
            <strong className={draft.phone ? '' : 'is-placeholder'}>{draft.phone ? formatPhone(draft.phone) : '예: 010-1234-5678'}</strong>
            <button type="button" className="signup-side" onClick={() => openPad(draft.phoneDigits)}>
              <AccessibleText as="span">{draft.phone ? '다시 입력' : '입력하기'}</AccessibleText>
            </button>
          </div>
          <p className="signup-hint">{hint || (draft.phone ? '다음은 비밀번호 4자리예요.' : phase === 'listen' && !draft.gender ? '성별·연락처는 안 적어도 가입돼요.' : '번호는 숨겨서 보관해요.')}</p>
        </>
      )}
      <button
        type="button"
        className="signup-next"
        disabled={step === 1 && !(named && born)}
        onClick={() => goToScreen(step === 1 ? 'A-12' : 'A-13')}
      >
        <AccessibleText as="span">다음</AccessibleText>
      </button>
    </section>
  ));
}
