import { useEffect, useRef, useState } from 'react';
import { getSessionToken, setSessionToken } from '../api/client';
import { startSession } from '../api/kiosk';
import { useSpokenError } from '../kiosk/speech/announce';
import { toApiBirthDate } from '../kiosk/device/birthDate';
import {
  consumeIdentityScreenError,
  setBirthDigits,
} from '../kiosk/identityDraft';
// 취소는 하단 [뒤로]가 한다. KioskBar 가 cancelIdentity 로 들어온 곳의 비회원 화면으로 보낸다.
import { SESSION_ID_KEY } from '../kioskSession';
import { IdentityErrorLine, IdentityPad, IdentitySteps } from './IdentityCard';
import PhotoShell from './PhotoShell';

// A-02 · RUN010 생년월일 (본인 확인 1/2)

function slotText(value, size) {
  const chars = String(value || '').split('');
  return Array.from({ length: size }, (_, index) => chars[index] || '—').join(' ');
}

// 없는 날짜면 월·일 칸만 빨갛게. 19520230 은 일.
function badDateParts(digits) {
  if (digits.length < 8) return {};
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  const bad = {};
  if (month < 1 || month > 12) bad.month = true;
  else {
    const date = new Date(year, month - 1, day);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) bad.day = true;
  }
  return bad;
}

export default function BirthDateScreen({ fontSizeMode, onToggleFontSize }) {
  const [digits, setDigits] = useState('');
  // VALIDATION_FAILED 등으로 이 단계로 돌아올 때 서버 user_sentences 표시
  const [error, setError] = useState('');
  const goingRef = useRef(false);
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
      .catch(() => {
        // 세션이 없으면 비밀번호 단계에서 날짜 화면으로 되돌아간다. 여기서 이유를 보여 준다.
        if (alive) setError('서버에 연결되지 않아 다음으로 넘어가지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      });
    return () => { alive = false; };
  }, []);

  const append = (value) => {
    setDigits((current) => {
      if (current.length >= 8) return current;
      const next = `${current}${value}`;
      setError(next.length === 8 && !toApiBirthDate(next).ok ? '없는 날짜예요. 다시 눌러주세요.' : '');
      return next;
    });
  };

  const backspace = () => {
    setError('');
    setDigits((current) => current.slice(0, -1));
  };

  const goNext = async () => {
    // API 호출 전 프론트 검증 — 잠금 횟수에 영향 주지 않음
    const parsed = toApiBirthDate(digits);
    if (!parsed.ok || goingRef.current) return;
    goingRef.current = true;
    // 세션이 없으면 비밀번호 화면이 날짜를 지우고 여기로 돌려보낸다. 넘어가기 전에 한 번 더 연다.
    let sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (!sessionId) {
      try {
        const res = await startSession();
        sessionId = res?.session_id || '';
      } catch {
        sessionId = '';
      }
    }
    goingRef.current = false;
    if (!sessionId) {
      setError('서버에 연결되지 않아 다음으로 넘어가지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      return;
    }
    // 개인정보이므로 sessionStorage 금지 → 메모리에만 보관
    setBirthDigits(digits);
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-02', label: '다음' },
    }));
  };

  const ready = toApiBirthDate(digits).ok;
  const bad = error ? badDateParts(digits) : {};
  const year = digits.slice(0, 4);
  const month = digits.slice(4, 6);
  const day = digits.slice(6, 8);

  return (
    <PhotoShell
      scene="intro"
      screen="A-02"
      blurBehind
      brandBlur
      hideNote
      title="생년월일을 알려주세요"
      guide="태어난 날짜 8자리를 눌러주세요."
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <section className="photo-id-card" data-geometry-lock aria-label="생년월일 입력">
        <IdentitySteps step={1} />
        <div className="photo-fields">
          <div className="photo-field is-year">
            <small>연도</small>
            <strong>{slotText(year, 4)}</strong>
          </div>
          <div className={`photo-field is-month${bad.month ? ' is-error' : ''}`}>
            <small>월</small>
            <strong>{slotText(month, 2)}</strong>
          </div>
          <div className={`photo-field is-day${bad.day ? ' is-error' : ''}`}>
            <small>일</small>
            <strong>{slotText(day, 2)}</strong>
          </div>
        </div>
        <IdentityErrorLine>{error}</IdentityErrorLine>
        <IdentityPad
          nextLabel="다음"
          nextDisabled={!ready}
          onDigit={append}
          onClear={backspace}
          onNext={goNext}
        />
      </section>
    </PhotoShell>
  );
}
