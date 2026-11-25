import { useEffect, useRef, useState } from 'react';
import { getSessionToken, setSessionToken } from '../api/client';
import { startSession } from '../api/kiosk';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { HAND_INPUT_GUIDE } from '../kiosk/handInputGuide'; // 11/25 번호는 손으로 눌러 주세요 (Figma S-06p 시안)
import {
  consumeIdentityScreenError,
  setPhoneDigits,
} from '../kiosk/identityDraft';
// 취소는 하단 [뒤로]가 한다. KioskBar 가 cancelIdentity 로 들어온 곳의 비회원 화면으로 보낸다.
import { SESSION_ID_KEY } from '../kioskSession';
import { IdentityErrorLine, IdentityPad, IdentitySteps } from './IdentityCard';
import PhotoShell from './PhotoShell';

// A-02 · Figma S-06p 전화번호 (본인 확인 1/2) · 10/22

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
        // 세션이 없으면 비밀번호 단계에서 전화번호 화면으로 되돌아간다. 여기서 이유를 보여 준다.
        if (alive) setError('서버에 연결되지 않아 다음으로 넘어가지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      });
    return () => { alive = false; };
  }, []);

  const append = (value) => {
    setDigits((current) => {
      if (current.length >= 8) return current;
      setError('');
      return `${current}${value}`;
    });
  };

  const backspace = () => {
    setError('');
    setDigits((current) => current.slice(0, -1));
  };

  const goNext = async () => {
    // 8자리가 아니면 서버로 보내지 않는다. 잠금 횟수에 영향 주지 않음.
    if (digits.length !== 8 || goingRef.current) return;
    goingRef.current = true;
    // 세션이 없으면 비밀번호 화면이 전화번호를 지우고 여기로 돌려보낸다. 넘어가기 전에 한 번 더 연다.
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
    setPhoneDigits(digits);
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-02', label: '다음' },
    }));
  };

  const ready = digits.length === 8;
  // 11/25: 이 화면은 마이크를 끈다(남이 들으면 안 됨). 들어올 때 까닭을 붙여 한 번 읽어 말로 하지 않게 한다
  //   AI 답을 읽는 중이면 speak 순위(screen < ai)에 따라 이 줄은 건너뛴다
  useSpokenLines(true, [HAND_INPUT_GUIDE.loginPhone.speech]);

  return (
    <PhotoShell
      scene="intro"
      screen="A-02"
      blurBehind
      brandBlur
      hideNote
      title="전화번호를 알려주세요"
      // 11/25: 「010 다음 8자리」 대신 말하지 말고 손으로 누르라는 안내 (010 은 칸에 이미 보임)
      guide={HAND_INPUT_GUIDE.loginPhone.screen}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <section className="photo-id-card" data-geometry-lock aria-label="전화번호 입력">
        <IdentitySteps step={1} />
        <div className="photo-fields is-phone">
          {/* 앞자리 010 은 고정 글자 — 누르지 않는다 */}
          <div className="photo-field is-head"><small>앞자리</small><strong>010</strong></div>
          {/* 가운데 4자리 · 끝자리 4자리 — 비면 대시 */}
          <div className="photo-field is-mid"><small>가운데</small><strong>{digits.slice(0, 4) || '— — — —'}</strong></div>
          <div className="photo-field is-tail"><small>끝자리</small><strong>{digits.slice(4, 8) || '— — — —'}</strong></div>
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
