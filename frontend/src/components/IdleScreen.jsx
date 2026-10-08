import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import helpIcon from '../assets/idle-help.png';
import { ApiError, getSessionToken } from '../api/client';
import { getIdlePanel, startSession } from '../api/kiosk';
import { setIdentityEntry } from '../guestAccess';
import { AFTER_LOGIN_KEY, SESSION_ID_KEY } from '../kioskSession';
import { useSpokenError } from '../kiosk/speech/announce';
import { unlockAudio } from '../kiosk/speech/speak';
import { formatMarketSummary } from '../marketSummary';
import { goToScreen } from '../screenFlow';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

const SLIDE_MS = 7000;

function weekdayFromIso(isoDate) {
  if (!isoDate) return '';
  const day = new Date(`${isoDate}T00:00:00+09:00`).getDay();
  return ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][day];
}

function toKoreanDate(isoDate) {
  if (!isoDate) return '';
  const [, m, d] = isoDate.split('-');
  return `${Number(m)}월 ${Number(d)}일`;
}

function dateWithWeekday(isoDate) {
  const date = toKoreanDate(isoDate);
  const weekday = weekdayFromIso(isoDate);
  return [date, weekday].filter(Boolean).join(' ');
}

function IconNotice() {
  return (
    <svg className="idle-hero-icon" viewBox="0 0 220 180" aria-hidden="true">
      <rect x="46" y="38" width="112" height="118" rx="10" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M46 70h112" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M78 24v28M126 24v28" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <circle cx="78" cy="98" r="6" fill="currentColor" />
      <circle cx="110" cy="98" r="6" fill="currentColor" />
      <circle cx="142" cy="98" r="6" fill="currentColor" />
      <circle cx="78" cy="126" r="6" fill="currentColor" />
      <circle cx="110" cy="126" r="6" fill="currentColor" />
      <path d="M148 108c18-6 34 8 34 24 0 22-34 38-34 38s-34-16-34-38c0-16 16-30 34-24Z" fill="#fff" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  );
}

/* 대기 품앗이. 갈퀴를 든 사람이 앞, 두 사람은 뒤에 있다. */
function IconHelp() {
  return <img className="idle-hero-icon idle-hero-icon--help" src={helpIcon} alt="" />;
}

/* 피그마 대기 셋째 장. 손잡이·바구니·바퀴만 있는 카트. */
function IconMarket() {
  return (
    <svg className="idle-hero-icon" viewBox="0 0 200 150" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M36 38h22l16 72h70" />
        <path d="M66 56h96l-12 48H78L66 56Z" />
        <circle cx="92" cy="124" r="11" />
        <circle cx="142" cy="124" r="11" />
      </g>
    </svg>
  );
}

function buildSlides(panel) {
  if (!panel) return [];

  // ★ 명세 SES-06 필드만 읽는다 (2026-09-21 백엔드 확인).
  //   village_name · today{date,weekday_label} · notice{notice_id,version_no,category,title,publish_start}
  //   · next_visit{visit_date,days_left,order_deadline_at} · help_open_count · greeting_sentences
  //   행사 장소·전체 품앗이 수·마트 이름·신청 건수는 SES-06에 없다 — 보여주려면 백엔드에 필드 추가를 요청할 것.
  const notice = panel.notice;                       // 없으면 null
  const noticeTitle = notice?.title || '새 소식이 없어요';
  const noticeLines = notice
    ? [notice.category?.label, `${dateWithWeekday(notice.publish_start?.slice(0, 10))} 게시`]
    : [];

  const helpOpen = panel.help_open_count ?? 0;

  // 홈 공동구매 칸과 같은 문구. 방문일이 없으면 줄을 만들지 않는다.
  const marketLines = formatMarketSummary(panel.next_visit);

  return [
    {
      id: 'notice',
      icon: <IconNotice />,
      title: noticeTitle,
      lines: noticeLines.filter(Boolean),
      chip: '화면을 누르면 공지로 이동',
      screen: 'C-01',
    },
    {
      id: 'help',
      icon: <IconHelp />,
      title: '오늘 품앗이 현황',
      lines: [`모집 중 ${helpOpen}건`, '오전과 오후 일정을 확인해보세요'],
      chip: '화면을 누르면 품앗이로 이동',
      screen: 'E-01',
    },
    {
      id: 'market',
      icon: <IconMarket />,
      title: '공동구매',
      // 방문일이 없으면(빈 값) 날짜 줄 대신 안내 문장을 보여 준다 — Figma S-03e와 같은 문구
      lines: marketLines.length > 0
        ? marketLines
        : ['다음 방문은 정해지면 알려 드려요', '주문 마감도 그때 함께 안내해요'],
      chip: '화면을 누르면 공동구매로 이동',
      screen: 'D-01',
    },
  ];
}

function IdleCarousel({ panel, failed }) {
  const slides = buildSlides(panel);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (slides.length < 2) return undefined;
    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [slides.length, index]);

  if (!panel) {
    return (
      <section className="idle-stage" data-geometry-lock aria-label="대기 화면">
        <div className="idle-hero">
          {failed ? null : <AccessibleText className="idle-loading">잠시만요…</AccessibleText>}
        </div>
      </section>
    );
  }

  const slide = slides[index] ?? slides[0];

  return (
    <section className="idle-stage" data-geometry-lock aria-label="대기 화면">
      <div
        className={`idle-hero${slide.id === 'notice' ? ' idle-hero--notice' : ' idle-hero--status'}`}
        role="button"
        tabIndex={0}
        onClick={() => goToScreen(slide.screen)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            goToScreen(slide.screen);
          }
        }}
      >
        {slide.icon}
        <AccessibleText className="idle-hero-title">{slide.title}</AccessibleText>
        {slide.lines.map((line) => (
          <AccessibleText key={line} className="idle-hero-line">{line}</AccessibleText>
        ))}
        {slide.chip ? (
          <p className="idle-chip">
            <AccessibleText as="span">{slide.chip}</AccessibleText>
          </p>
        ) : null}
      </div>
      <div className="idle-dots" role="tablist" aria-label="대기 안내">
        {slides.map((item, slideIndex) => (
          <button
            key={item.id}
            type="button"
            className={`idle-dot${slideIndex === index ? ' is-active' : ''}`}
            aria-label={`${slideIndex + 1}번째 안내`}
            aria-current={slideIndex === index ? 'true' : undefined}
            onClick={() => setIndex(slideIndex)}
          />
        ))}
      </div>
    </section>
  );
}

export default function IdleScreen({ fontSizeMode, onToggleFontSize }) {
  const [panel, setPanel] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loginError, setLoginError] = useState('');
  // 대기 화면 안내(G-01)는 읽지 않는다. 로그인 실패 문장만 읽는다.
  useSpokenError(loginError);
  // 연타해도 세션 시작은 한 번만. busy 상태보다 먼저 잠근다.
  const loginLock = useRef(false);
  const hasSession = Boolean(getSessionToken());

  const handleLogin = async (event) => {
    event?.stopPropagation();
    if (loginLock.current) return;
    loginLock.current = true;
    setLoginError('');
    try {
      unlockAudio();
      const res = await startSession();
      if (!res?.session_id) throw new Error('세션이 없어요');
      window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
      // 성공하면 회원 홈, 취소하면 비회원 홈. 둘 다 A-05 이고 이름 유무로 갈린다.
      setIdentityEntry('login');
      window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
      goToScreen('A-02');
    } catch (err) {
      const sentence = err instanceof ApiError ? err.sentences?.[0] : '';
      setLoginError(sentence || '지금 들어갈 수 없어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      loginLock.current = false;
    }
  };

  useEffect(() => {
    let alive = true;
    let timer;

    const load = async () => {
      try {
        const data = await getIdlePanel();
        if (!alive) return;
        setPanel(data);
        setFailed(false);
        timer = setTimeout(load, (data.refresh_after_sec ?? 60) * 1000);
      } catch {
        if (!alive) return;
        setFailed(true);
        timer = setTimeout(load, 60000);
      }
    };

    load();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions
          authAction={hasSession ? 'logout' : 'login'}
          onLogin={handleLogin}
          onExit={() => goToScreen('F-03')}
        />
      </header>
      {loginError ? <AccessibleText className="notice-empty">{loginError}</AccessibleText> : null}

      <IdleCarousel panel={panel} failed={failed} />

      <KioskBar screen="A-01" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
