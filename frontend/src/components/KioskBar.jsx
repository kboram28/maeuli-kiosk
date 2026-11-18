import { useEffect, useRef, useState } from 'react';
// 자막 구독은 키오스크 AI 에 있다. 하단 바가 시연 폴더를 가져오지 않는다.
import { subscribeCaptions } from '../kiosk/ai/captions';
import AccessibleText from '../AccessibleText';
import backIcon from '../assets/dock/back.svg';
import homeIcon from '../assets/dock/home.svg';
import textIcon from '../assets/dock/text.svg';
import { cancelIdentity, isMember, openIdentityHere } from '../guestAccess';
import { backLeavesHelpDraft, leaveOrAsk, rememberLeaveFrom } from '../draftGuard';
import { consumeMyInfoBack, MY_INFO_PANEL_KEY, myInfoHasInner } from '../kiosk/face/myInfoNav';
import { usesSideMenu } from '../kiosk/menu/sideMenu';
import { clearSignupDraft } from '../kiosk/signup/signupDraft';
import { ensureSession } from '../ensureSession';
import { isBackOff, kioskBackTarget } from '../kioskBack';
import { consumeMarketCatalogBack } from '../kiosk/market/marketPickBack';
import { consumeMineBack } from '../kiosk/help/mineBack';
import { setVoiceNavHandler } from '../kiosk/menu/voiceNav'; // 말로 「뒤로 가」「처음으로」 → 버튼과 같은 함수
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
  // 왜(11/18 FE-F27 캡처 17·18): 홈은 더 나갈 곳이 없다. 지나온 기록으로 켜지면 홈↔분류 첫 화면을 끝없이 오간다.
  const backEnabled = !isBackOff(current) && (leaveIdentity || Boolean(kioskBackTarget(current)) || canGoBack() || (current === 'A-09' && infoInner));

  const goCategoryBack = () => {
    // 왜(11/18 FE-F27 캡처 17·18): 버튼이 꺼져도 말·AI 가 같은 함수로 들어올 수 있어, 홈이면 기록을 따라가지 않는다.
    if (isBackOff(current)) return;
    const target = kioskBackTarget(current);
    if (target) {
      // 품앗이 모집을 쓰다가 [뒤로]로 품앗이 첫 화면에 나가면 「계속 작성·나가기」부터 묻는다. ISSUE-018 (11/09)
      if (backLeavesHelpDraft(current, target)) {
        rememberLeaveFrom(current, target);
        goToScreen('F-02');
        return;
      }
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

  // [처음으로 가기]: 쓰던 내용이 있으면 F-02부터, [나가기]를 고르면 A-05
  const goHome = () => goToScreen(leaveOrAsk(current, 'A-05'));

  // 메뉴 [내 정보]: [처음으로 가기]와 같게 묻는다. [나가기]를 고르면 임시 입력을 지우고 A-09
  // 왜(FE-F12 · UX-T-003 11/10): 품앗이 모집을 쓰다가 [내 정보]를 누르면 묻지 않고 바로 내 정보로 갔다
  const goInfo = () => {
    window.sessionStorage.removeItem(MY_INFO_PANEL_KEY); // 왜(11/16): 말로 연 뒤 본인 확인 취소·F-02 [계속 작성]으로 남은 칸 값이 메뉴 [내 정보]를 엉뚱한 칸으로 열었다
    goToScreen(leaveOrAsk(current, 'A-09'));
  };

  // [뒤로] 버튼이 하는 일. 말로 「뒤로 가」도 이 함수를 그대로 쓴다(voiceNav).
  const runBack = () => {
    if (leaveIdentity) { // 본인 확인 화면이면 들어온 곳의 비회원 화면으로
      cancelIdentity();
      return;
    }
    if (current === 'A-09' && consumeMyInfoBack()) return; // 내 정보 안쪽 패널이면 한 칸만
    if (consumeMineBack()) return; // 내 품앗이 결과 알리기 화면이면 목록으로만 (11/13)
    // 상품 고르기면 분류로만 돌아간다. 분류 고르기면 아래가 공동구매 첫 화면으로 보낸다.
    if (consumeMarketCatalogBack()) return;
    goCategoryBack();
  };

  // 말 이동 함수는 화면이 바뀔 때마다 새 값(current·backEnabled)을 봐야 해서 ref 에 최신 함수를 넣어 둔다.
  const voiceNavRef = useRef(null);
  voiceNavRef.current = (kind) => {
    if (kind === 'home') {
      goHome(); // 쓰던 내용이 있으면 버튼처럼 「나갈까요?」(F-02)부터 묻는다
      return true;
    }
    if (!backEnabled) return false; // [뒤로]가 꺼진 화면이면 AI 에 넘겨 안내하게 한다
    runBack();
    return true;
  };
  // 한 번만 등록하고, 실제 동작은 ref 의 최신 함수가 한다. 하단 바가 사라지면 등록을 지운다.
  useEffect(() => setVoiceNavHandler((kind) => voiceNavRef.current?.(kind)), []);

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
          onBack={runBack} // 버튼·말 모두 같은 함수
          onText={() => setOpen(true)}
          onInfo={goInfo}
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
