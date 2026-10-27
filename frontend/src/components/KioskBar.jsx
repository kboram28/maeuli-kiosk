import { useEffect, useState } from 'react';
// 자막 구독은 키오스크 AI 에 있다. 하단 바가 시연 폴더를 가져오지 않는다.
import { subscribeCaptions } from '../kiosk/ai/captions';
import AccessibleText from '../AccessibleText';
import backIcon from '../assets/dock/back.svg';
import homeIcon from '../assets/dock/home.svg';
import textIcon from '../assets/dock/text.svg';
import { cancelIdentity, isMember, openIdentityHere } from '../guestAccess';
import { hasUnsavedWork, rememberLeaveFrom } from '../draftGuard';
import { consumeMyInfoBack, myInfoHasInner } from '../kiosk/face/myInfoNav';
import { usesSideMenu } from '../kiosk/menu/sideMenu';
import { clearSignupDraft } from '../kiosk/signup/signupDraft';
import { ensureSession } from '../ensureSession';
import { kioskBackTarget } from '../kioskBack';
import { consumeMarketCatalogBack } from '../kiosk/market/marketPickBack';
import { canGoBack, getScreenFromUrl, goBack, goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import SideMenu from './SideMenu';

const DEFAULT_LINES = [{ role: 'ai', text: '화면의 버튼을 눌러 주세요.' }];

/**
 * 하단 바. 뒤로가기 · 홈으로 · 문자로 표시.
 * SIDE_MENU_SCREENS 화면은 [메뉴]·[뒤로]+사이드바. 10/16부터 전 화면.
 * 글씨 크게는 하단 버튼이 아니라 대화창 안에만 둔다.
 */
export default function KioskBar({ screen, fontSizeMode, onToggleFontSize, lines, onLogin }) {
  const [open, setOpen] = useState(false);
  const [spoken, setSpoken] = useState([]);
  const [infoInner, setInfoInner] = useState(() => myInfoHasInner());

  useEffect(() => subscribeCaptions(setSpoken), []);
  useEffect(() => {
    const sync = () => setInfoInner(myInfoHasInner());
    window.addEventListener('kiosk-myinfo-nav', sync);
    return () => window.removeEventListener('kiosk-myinfo-nav', sync);
  }, []);

  // 시연 대화가 있으면 그 문장을 문자로 표시에 보여 준다.
  const chat = (spoken.length ? spoken : (lines && lines.length ? lines : DEFAULT_LINES)).filter((line) => line?.text);
  const current = screen || getScreenFromUrl();
  // 본인 확인 키패드의 뒤로는 세션을 끝내지 않고, 들어온 곳의 비회원 화면으로 간다.
  // 얼굴 로그인 뒤로도 비밀번호 화면과 같이, 들어온 곳의 비회원 화면으로 간다.
  const leaveIdentity = current === 'A-02' || current === 'A-03' || current === 'A-06';
  // 내 정보의 신청 내역·얼굴 관리는 앞 화면이 없어도 [뒤로]로 고르는 화면으로 돌아간다.
  // 대분류가 있는 화면은 방문 기록이 없어도 [뒤로]가 있다.
  const backEnabled = leaveIdentity || Boolean(kioskBackTarget(current)) || canGoBack() || (current === 'A-09' && infoInner);

  const goCategoryBack = () => {
    const target = kioskBackTarget(current);
    if (target) {
      goToScreen(target);
      return;
    }
    goBack();
  };

  const openSignup = async () => {
    // 이전 가입 입력을 비운 뒤 세션을 만들고 이름 화면으로 간다. 세션이 없으면 가입 API가 거절한다.
    clearSignupDraft();
    try {
      await ensureSession();
    } catch {
      // 화면의 ensureSession 이 다시 시도한다.
    }
    goToScreen('A-11');
  };

  const goHome = () => {
    if (hasUnsavedWork(current)) {
      rememberLeaveFrom(current);
      goToScreen('F-02');
      return;
    }
    goToScreen('A-05');
  };

  return (
    <>
      {open ? (
        <div className="ai-chat" role="presentation">
          <button type="button" className="ai-chat-scrim" aria-label="대화창 닫기" onClick={() => setOpen(false)} />
          <div className="ai-chat-sheet" data-geometry-lock role="dialog" aria-modal="true" aria-label="AI 대화 내용">
            <div className="caption-handle" aria-hidden="true" />
            <div className="caption-head">
              <AccessibleText className="caption-title">AI 대화 내용</AccessibleText>
              <HelpPress className="caption-close" label="닫기" onActivate={() => setOpen(false)} />
            </div>
            <div className="caption-log">
              {chat.map((line, index) => (
                <AccessibleText
                  key={`${line.role}-${index}`}
                  className={`caption-bubble caption-bubble--${line.role === 'user' ? 'user' : 'ai'}`}
                >
                  {line.text}
                </AccessibleText>
              ))}
            </div>
            <AccessibleText className="caption-hint">위로 밀어 이전 대화를 볼 수 있습니다</AccessibleText>
            <HelpPress
              className={`notice-ghost caption-font${fontSizeMode === 'large' ? ' is-selected' : ''}`}
              label={fontSizeMode === 'large' ? '글씨 보통' : '글씨 크게'}
              onActivate={onToggleFontSize}
            />
          </div>
        </div>
      ) : null}

      {usesSideMenu(current) ? (
        <SideMenu
          screen={current}
          member={isMember()}
          backEnabled={backEnabled}
          onHome={goHome}
          onBack={leaveIdentity ? cancelIdentity : () => {
            if (current === 'A-09' && consumeMyInfoBack()) return;
            // 상품 고르기면 분류로만 돌아간다. 분류 고르기면 아래가 공동구매 첫 화면으로 보낸다.
            if (consumeMarketCatalogBack()) return;
            goCategoryBack();
          }}
          onText={() => setOpen(true)}
          onInfo={() => goToScreen('A-09')}
          onLogin={onLogin || (() => openIdentityHere())}
          onLogout={() => goToScreen('F-03')}
          onSignup={openSignup}
        />
      ) : (
      <>
      {/* 10/16 — 모든 화면이 [메뉴]로 바뀌어 지금은 안 씀. 되돌릴 때 SIDE_MENU_SCREENS 에서 빼면 됨 */}
      <footer className="kiosk-ai-bar">
        <button
          type="button"
          className="kiosk-dock-btn"
          aria-label="뒤로가기"
          disabled={!backEnabled || undefined}
          onClick={leaveIdentity ? cancelIdentity : () => {
            if (current === 'A-09' && consumeMyInfoBack()) return;
            if (consumeMarketCatalogBack()) return;
            goCategoryBack();
          }}
        >
          <img src={backIcon} alt="" width="104" height="104" />
          <span>뒤로가기</span>
        </button>
        <button type="button" className="kiosk-dock-btn kiosk-dock-btn--home" aria-label="홈으로" onClick={goHome}>
          <img src={homeIcon} alt="" width="126.88" height="126.88" />
          <span>홈으로</span>
        </button>
        <button
          type="button"
          className={`kiosk-dock-btn${open ? ' is-selected' : ''}`}
          aria-label="문자로 표시"
          aria-pressed={open}
          onClick={() => setOpen((currentOpen) => !currentOpen)}
        >
          <img src={textIcon} alt="" width="104.4" height="104.4" />
          <span>문자로 표시</span>
        </button>
      </footer>
      </>
      )}
    </>
  );
}
