import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import { getIdlePanel } from '../api/kiosk';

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

function IconHome() {
  return (
    <svg className="idle-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M12 32.5 36 12l24 20.5V60a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V32.5Z" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M28 64V42h16v22" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
    </svg>
  );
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

function IconHelp() {
  return (
    <svg className="idle-hero-icon" viewBox="0 0 220 180" aria-hidden="true">
      <circle cx="110" cy="48" r="18" fill="none" stroke="currentColor" strokeWidth="6" />
      <circle cx="62" cy="58" r="14" fill="none" stroke="currentColor" strokeWidth="6" />
      <circle cx="158" cy="58" r="14" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M58 128c4-28 22-42 52-42s48 14 52 42" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <path d="M28 132c6-22 18-32 38-34" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <path d="M192 132c-6-22-18-32-38-34" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

function IconMarket() {
  return (
    <svg className="idle-hero-icon" viewBox="0 0 220 180" aria-hidden="true">
      <path d="M48 52h18l18 86h84" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M78 72h96l-10 50H90L78 72Z" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      <circle cx="104" cy="150" r="10" fill="none" stroke="currentColor" strokeWidth="6" />
      <circle cx="154" cy="150" r="10" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M168 52c8 0 14 8 12 16l-8 0" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

function IconAudio() {
  return (
    <svg className="idle-dock-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M22 20c-12 10-12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <circle cx="36" cy="40" r="5" fill="currentColor" />
      <path d="M50 20c12 10 12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function IconCaption() {
  return (
    <svg className="idle-dock-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M16 18h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H34l-12 10v-10H16a8 8 0 0 1-8-8V26a8 8 0 0 1 8-8Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M26 34h6M36 34h14" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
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

  const visit = panel.next_visit;                    // 없으면 null
  // 마감은 order_deadline_at이다 — 방문일(visit_date)과 다르다
  const marketLines = visit
    ? [
        `다음 장날 ${dateWithWeekday(visit.visit_date)}`,
        `${dateWithWeekday(visit.order_deadline_at?.slice(0, 10))} 마감 · ${visit.days_left}일 남았어요`,
      ]
    : ['다음 장날이 아직 안 정해졌어요'];

  return [
    {
      id: 'notice',
      icon: <IconNotice />,
      title: noticeTitle,
      lines: noticeLines.filter(Boolean),
    },
    {
      id: 'help',
      icon: <IconHelp />,
      title: '오늘 품앗이 현황',
      lines: [`모집 중 ${helpOpen}건`, '오전과 오후 일정을 확인해보세요'],
      chip: '화면을 누르면 품앗이로 이동',
    },
    {
      id: 'market',
      icon: <IconMarket />,
      title: '공동구매 신청 현황',
      lines: marketLines,
      chip: '화면을 누르면 공동구매로 이동',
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
      <div className="idle-hero">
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

  const handleAudio = () => {
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-01', label: '소리 크게' },
    }));
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <span className="idle-home" aria-hidden="true"><IconHome /></span>
      </header>

      <IdleCarousel panel={panel} failed={failed} />

      <footer className="idle-dock">
        <button
          type="button"
          className="idle-dock-btn"
          aria-label="소리 크게"
          onClick={handleAudio}
        >
          <IconAudio />
          <span className="idle-sr-only">소리 크게</span>
        </button>
        <button
          type="button"
          className={`idle-dock-btn${fontSizeMode === 'large' ? ' is-selected' : ''}`}
          aria-label="글씨 크게"
          aria-pressed={fontSizeMode === 'large'}
          onClick={onToggleFontSize}
        >
          <IconCaption />
          <span className="idle-sr-only">글씨 크게</span>
        </button>
      </footer>
    </div>
  );
}
