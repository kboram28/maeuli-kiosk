import { useEffect, useState } from 'react';
import closeIcon from '../assets/photo/close.svg';
import houseIcon from '../assets/photo/house.svg';
import loginIcon from '../assets/photo/login.svg';
import logoutIcon from '../assets/photo/logout.svg';
import speakerIcon from '../assets/photo/speaker.svg';
import textIcon from '../assets/photo/text.svg';
import userIcon from '../assets/photo/user.svg';
import userPlusIcon from '../assets/photo/userplus.svg';
import uturnIcon from '../assets/photo/uturn.svg';
import { SIDE_MENU, emit } from '../kiosk/events';
import { sideMenuItems } from '../kiosk/menu/sideMenu';
import { announce } from '../kiosk/speech/announce';
import { changeVolume, getVolumeLevel, resumeVolumeContext } from '../kiosk/speech/volume';
import usePressFeedback from '../usePressFeedback';

// 10/15 결정 — [메뉴]·[뒤로]는 흰 입체 버튼(공통/하단조작 v0.3). 10/14 청록 결정을 대체. 1085:4076
function IconMenu() {
  return (
    <svg className="side-menu-open-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M8 14h32M8 24h32M8 34h32" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

const ICONS = {
  home: houseIcon, // 785:1921
  text: textIcon, // 785:1940 · 10/21 메뉴에서 뺌 · 상시 버튼으로 옮길 예정 · 코드 유지
  info: userIcon, // 948:3573
  logout: logoutIcon, // 948:3568
  login: loginIcon, // 785:1944 문+화살표. LoginIcon(괄호)과 모양이 달라 이 파일을 쓴다.
  signup: userPlusIcon, // 785:1930 사람+ 
  close: closeIcon, // 1090:4218 닫기 X. 사이드바만 닫고 화면은 그대로.
};

function VolumeRow() {
  const [level, setLevel] = useState(getVolumeLevel);

  useEffect(() => {
    const sync = (event) => setLevel(event.detail?.level ?? getVolumeLevel());
    window.addEventListener('kiosk-volume', sync);
    return () => window.removeEventListener('kiosk-volume', sync);
  }, []);

  // 줄 전체는 버튼이 아니다. − + 만 누르고, 사이드바는 닫지 않는다. 소리를 들으며 여러 번 맞추려고.
  const nudge = (delta) => {
    resumeVolumeContext();
    const next = changeVolume(delta);
    setLevel(next);
    announce([`소리 ${next}단계예요.`], { priority: 'normal' });
  };

  return (
    <div className="side-menu-volume" aria-label="소리">
      <span className="side-menu-icon-wrap">
        <img className="side-menu-icon" src={speakerIcon} alt="" width="64" height="64" />
      </span>
      <span className="side-menu-text">소리</span>
      <button
        type="button"
        className="side-menu-volume-btn"
        disabled={level <= 1 || undefined}
        aria-label={`소리 줄이기 (지금 ${level}단계)`}
        onClick={() => nudge(-1)}
      >
        −
      </button>
      <button
        type="button"
        className="side-menu-volume-btn"
        disabled={level >= 5 || undefined}
        aria-label={`소리 키우기 (지금 ${level}단계)`}
        onClick={() => nudge(1)}
      >
        +
      </button>
    </div>
  );
}

function DockButton({ className, label, disabled, onActivate, children }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button
      type="button"
      className={`${className}${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || undefined}
      aria-label={label}
      {...handlers}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

// [메뉴] 쓰는 전 화면의 [메뉴]와 왼쪽 사이드바. 대화창은 [문자로 보기]로 연다.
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
  onSignup,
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
    // 왜: 메뉴가 열린 화면에는 키워드 동그라미가 없다(Figma 07 S-00m·S-00n)
    emit(SIDE_MENU, { open });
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
    text: () => run(onText), // 10/21 메뉴에서 뺌 · 상시 버튼으로 옮길 예정 · 코드 유지
    info: () => run(onInfo),
    logout: () => run(onLogout),
    login: () => run(onLogin),
    signup: () => run(onSignup),
    close: () => run(null),
  };

  return (
    <>
      <div className="photo-dock">
        <DockButton className="side-menu-open" label="메뉴" onActivate={() => setOpen(true)}>
          <IconMenu />
        </DockButton>
        <DockButton className="photo-back" label="뒤로" disabled={!backEnabled} onActivate={onBack}>
          {/* 1085:4063 유턴. 갈 곳이 없으면 흐리게. */}
          <img src={uturnIcon} alt="" width="48" height="48" />
        </DockButton>
      </div>
      {open ? (
        <button type="button" className="side-menu-scrim" aria-label="메뉴 닫기" onClick={() => setOpen(false)} />
      ) : null}
      <nav className={`side-menu${open ? ' is-open' : ''}`} aria-label="메뉴" aria-hidden={open ? undefined : true}>
        <p className="side-menu-brand">마을이</p>
        <div className="side-menu-block">
          <p className="side-menu-label">메뉴</p>
          <div className="side-menu-list">
            {items.map((item) => (
              item.id === 'volume' ? <VolumeRow key="volume" /> : (
              <button
                key={item.id}
                type="button"
                className={`side-menu-item${item.id === 'close' ? ' is-close' : ''}`}
                disabled={item.disabled || undefined}
                aria-label={item.label}
                onClick={activate[item.id]}
              >
                <span className="side-menu-icon-wrap">
                  <img className="side-menu-icon" src={ICONS[item.id]} alt="" width="64" height="64" />
                </span>
                <span className="side-menu-text">{item.label}</span>
              </button>
              )
            ))}
          </div>
        </div>
      </nav>
    </>
  );
}
