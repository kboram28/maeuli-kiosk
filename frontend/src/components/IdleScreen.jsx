import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import helpIcon from '../assets/idle-help.png';
import { ApiError, getSessionToken } from '../api/client';
import { getIdlePanel, startSession } from '../api/kiosk';
import { goToIdentityStart, setIdentityEntry } from '../guestAccess';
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
  return <img className="idle-hero-icon idle-hero-icon--help" src={helpIcon} alt="" draggable={false} />;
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

// ── 밀어서 넘기기(스와이프) 기준값 ──
// 숫자는 키오스크 화면(1080×1920) 기준 CSS px. 화면 배율(scale)이 달라도 같은 거리로 느껴지게 환산해서 쓴다.
const DRAG_START_PX = 10;    // 이만큼 움직여야 "끌기"로 본다 (그보다 적으면 그냥 누르기 → 기존처럼 화면 이동)
const SWIPE_MIN_PX = 80;     // 손을 뗄 때 이만큼 끌었으면 다음/이전 장으로 넘긴다
const SLIDE_ANIM_MS = 300;   // 새 장이 옆에서 들어오는 시간

function IdleCarousel({ panel, failed }) {
  const slides = buildSlides(panel);
  const [index, setIndex] = useState(0);

  // 카드가 옆으로 밀려 있는 거리(px). 0이면 제자리
  const [offset, setOffset] = useState(0);
  // true면 offset 변화를 부드럽게(transition) 보여 준다. 손가락을 따라올 때는 false
  const [animate, setAnimate] = useState(false);
  // 끄는 중이면 자동 넘김을 멈춘다
  const [dragging, setDragging] = useState(false);

  // 끌기 상태는 화면을 다시 그릴 필요가 없어서 ref에 둔다
  const dragRef = useRef(null);          // { pointerId, startX, startY, scale, width, moved, dx }
  const suppressClickRef = useRef(false); // 끌기 직후 따라오는 click을 한 번 무시하기 위한 표시

  // 자동 넘김. index가 바뀌면(손으로 넘겨도) 7초를 처음부터 다시 센다. 끄는 중에는 멈춤.
  useEffect(() => {
    if (slides.length < 2 || dragging) return undefined;
    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [slides.length, index, dragging]);

  // step = +1(다음 장) / -1(이전 장). 새 장을 반대편 바깥에 놓았다가 가운데로 미끄러져 들어오게 한다.
  const slideTo = (step, width) => {
    setAnimate(false);
    setIndex((current) => (current + step + slides.length) % slides.length);
    setOffset(step > 0 ? width : -width); // 다음 장은 오른쪽에서, 이전 장은 왼쪽에서 들어온다
    // 브라우저가 "바깥 위치"를 한 번 그린 뒤에 transition을 켜야 움직임이 보인다 → 두 프레임 기다림
    requestAnimationFrame(() => requestAnimationFrame(() => {
      setAnimate(true);
      setOffset(0);
    }));
  };

  const handlePointerDown = (event) => {
    // 마우스는 왼쪽 버튼만. 장이 하나뿐이면 넘길 게 없다
    if (slides.length < 2) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false; // 새로 누를 때마다 초기화 (이전 끌기에서 click이 안 왔어도 남지 않게)

    const el = event.currentTarget;
    const width = el.offsetWidth;                                   // 축소 전 CSS 폭
    const scale = width ? el.getBoundingClientRect().width / width : 1; // 화면 배율 (App의 transform: scale)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scale: scale || 1,
      width,
      moved: false,
      dx: 0,
    };
    // 마우스가 카드 밖으로 나가도 계속 이 카드가 움직임을 받게 붙잡는다
    el.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // 화면 px → 키오스크 CSS px 로 환산
    const dx = (event.clientX - drag.startX) / drag.scale;
    const dy = (event.clientY - drag.startY) / drag.scale;

    // 아직 끌기 전: 가로로 10px 넘게, 세로보다 많이 움직였을 때만 끌기 시작
    if (!drag.moved) {
      if (Math.abs(dx) < DRAG_START_PX || Math.abs(dx) < Math.abs(dy)) return;
      drag.moved = true;
      setAnimate(false);
      setDragging(true);
    }
    drag.dx = dx;
    setOffset(dx); // 카드가 손/마우스를 그대로 따라온다
  };

  // 손을 떼거나(up) 끌기가 끊겼을 때(cancel) 공통 마무리
  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) return; // 끌지 않고 누르기만 했으면 아무것도 안 함 → onClick이 화면 이동 처리

    suppressClickRef.current = true; // 끌기였으니 뒤따르는 click으로 화면이 이동하지 않게
    setDragging(false);

    if (!cancelled && drag.dx <= -SWIPE_MIN_PX) {
      slideTo(+1, drag.width);       // 오른쪽 → 왼쪽으로 밀었다: 다음 장
    } else if (!cancelled && drag.dx >= SWIPE_MIN_PX) {
      slideTo(-1, drag.width);       // 왼쪽 → 오른쪽으로 밀었다: 이전 장
    } else {
      setAnimate(true);              // 조금만 끌었으면 제자리로 돌아온다
      setOffset(0);
    }
  };

  const handleClick = () => {
    // 방금 끌기를 했으면 이번 click은 무시 (넘기려다 다른 화면으로 가는 사고 방지)
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    goToScreen(slide.screen);
  };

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
        className={`idle-hero idle-hero--swipe${slide.id === 'notice' ? ' idle-hero--notice' : ' idle-hero--status'}${dragging ? ' is-dragging' : ''}`}
        role="button"
        tabIndex={0}
        style={{
          transform: offset ? `translateX(${offset}px)` : undefined,
          transition: animate ? `transform ${SLIDE_ANIM_MS}ms ease-out` : 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onTransitionEnd={() => setAnimate(false)}
        onClick={handleClick}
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
      goToIdentityStart();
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
