import { useEffect, useState } from 'react';
import LoginIcon from './icons/LoginIcon';
import { sideMenuItems } from '../kiosk/menu/sideMenu';

// 메뉴(≡). 캡처의 왼쪽 아래 버튼.
function IconMenu() {
  return (
    <svg className="side-menu-open-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M8 14h32M8 24h32M8 34h32" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

// 집. 도크 home.svg 와 같은 윤곽. 색은 글자색을 따른다.
function IconHome() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 127 127" aria-hidden="true">
      <path d="M15 63L63 18l48 45" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 51v58h66V51" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M53 109V79h20v30" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 뒤로. 도크 back.svg 와 같은 꺾인 화살표.
function IconBack() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 104 104" aria-hidden="true">
      <path d="M40 24L18 44l22 20" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 44h46c13 0 24 11 24 24s-11 24-24 24H42" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 문자. 도크 text.svg 와 같은 말풍선.
function IconText() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 104 104" aria-hidden="true">
      <path d="M79 13H25C17 13 10 19 10 27v31c0 8 7 15 15 15h54c8 0 15-7 15-15V27c0-8-7-14-15-14Z" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M29 73L21 96l27-23" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="33" cy="43" r="4" fill="currentColor" />
      <circle cx="52" cy="43" r="4" fill="currentColor" />
      <circle cx="71" cy="43" r="4" fill="currentColor" />
    </svg>
  );
}

// 사람. 내 정보.
function IconInfo() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="16" r="8" fill="none" stroke="currentColor" strokeWidth="3.5" />
      <path d="M10 40c2-8 8-12 14-12s12 4 14 12" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

// 나가기. 도크 logout.svg 와 같은 문.
function IconLogout() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 88 88" aria-hidden="true">
      <path d="M42 14H17v60h25M45 44h31M64 31l13 13-13 13" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 닫기. 왼쪽 화살표.
function IconClose() {
  return (
    <svg className="side-menu-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M30 12L16 24l14 12" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS = {
  home: IconHome,
  back: IconBack,
  text: IconText,
  info: IconInfo,
  logout: IconLogout,
  login: LoginIcon,
  close: IconClose,
};

// 메인 화면의 [메뉴]와 왼쪽 사이드바. 대화창은 하단 바에 그대로 둔다.
export default function SideMenu({
  screen,
  member,
  backEnabled,
  onHome,
  onBack,
  onText,
  onInfo,
  onLogin,
  onLogout,
}) {
  const [open, setOpen] = useState(false);
  const items = sideMenuItems({ member, backEnabled });

  // 화면이 바뀌거나 세션이 끝나 대기 화면으로 가면 닫는다.
  useEffect(() => {
    setOpen(false);
  }, [screen]);

  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, []);

  // 열려 있는 동안만 표시한다. 닫히면 지운다.
  useEffect(() => {
    if (!open) return undefined;
    document.body.setAttribute('data-side-open', '');
    return () => document.body.removeAttribute('data-side-open');
  }, [open]);

  const run = (action) => {
    setOpen(false);
    if (action) action();
  };

  const activate = {
    home: () => run(onHome),
    back: () => run(onBack),
    text: () => run(onText),
    info: () => run(onInfo),
    logout: () => run(onLogout),
    login: () => run(onLogin),
    close: () => run(null),
  };

  return (
    <>
      <button
        type="button"
        className="side-menu-open"
        data-voice-control=""
        aria-label="메뉴 열기"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <IconMenu />
        <span>메뉴</span>
      </button>
      {open ? (
        <button type="button" className="side-menu-scrim" aria-label="메뉴 닫기" onClick={() => setOpen(false)} />
      ) : null}
      <nav className={`side-menu${open ? ' is-open' : ''}`} aria-label="메뉴" aria-hidden={open ? undefined : true}>
        <p className="side-menu-brand">마을이</p>
        <div className="side-menu-block">
          <p className="side-menu-label">메뉴</p>
          <div className="side-menu-list">
            {items.map((item) => {
              const Icon = ICONS[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  className="side-menu-item"
                  disabled={item.disabled || undefined}
                  aria-label={item.label}
                  onClick={activate[item.id]}
                >
                  <span className={`side-menu-icon-wrap${item.id === 'login' ? ' is-login' : ''}`}>
                    <Icon />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </>
  );
}
