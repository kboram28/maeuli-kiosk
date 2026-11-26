import { useEffect, useState } from 'react';
import { useLeaveWatch } from './kiosk/face/useLeaveWatch';
import { settleUnsavedEnd } from './kiosk/session/endSession';
import { useSpokenLines } from './kiosk/speech/announce';
import { useAiReply } from './kiosk/ai/useAiReply';
import { useVoiceLoop } from './kiosk/voice/useVoiceLoop';
import { AccessibilityContext, useAutoFit } from './AccessibleText';
import { getScreenFromUrl, goToScreen } from './screenFlow';
import { ROUTES } from './flowRoutes';
import useFlowNavigation from './useFlowNavigation';
import IdleScreen from './components/IdleScreen';
import BirthDateScreen from './components/BirthDateScreen';
import PinScreen from './components/PinScreen';
import IdentityConfirmedScreen from './components/IdentityConfirmedScreen';
import FaceLoginScreen from './components/FaceLoginScreen';
import FaceConsentScreen from './components/FaceConsentScreen';
import FaceRegisterScreen from './components/FaceRegisterScreen';
import MyInfoScreen from './components/MyInfoScreen';
import HomeMenuScreen from './components/HomeMenuScreen';
import MyVillageScreen from './components/MyVillageScreen';
import KioskEduMenuScreen from './components/KioskEduMenuScreen'; // K-01 키오스크 교육 (11/25)
import MegaCoffeeKiosk from './components/MegaCoffeeKiosk'; // K-03 메가커피 키오스크 연습 — 11/27 실제 동작 화면으로 교체
import DongmyeongKiosk from './components/DongmyeongKiosk'; // K-02 동명카츠 키오스크 연습 — 11/27 실제 동작 화면으로 교체
import MarketHubScreen from './components/MarketHubScreen'; // D-00 공동구매 첫 화면 (RUN009)
import NoticeListScreen from './components/NoticeListScreen';
import NoticeDetailScreen from './components/NoticeDetailScreen';
import HelpHomeScreen from './components/HelpHomeScreen';
import HelpRecruitScreen from './components/HelpRecruitScreen';
import HelpTogetherScreen from './components/HelpTogetherScreen';
import MarketHomeScreen from './components/MarketHomeScreen';
import CommonUiLayer from './components/CommonUiLayer';
import LeaveDraftScreen from './components/LeaveDraftScreen';
import HelpPress from './components/HelpPress';
import SessionTimeout from './components/SessionTimeout';
import AiKeywordBar from './components/AiKeywordBar';
import AlreadyVerifiedToast from './components/AlreadyVerifiedToast';
import SessionEndedPopup from './components/SessionEndedPopup';
import WelfareScreen from './components/WelfareScreen';
import SignupScreen from './components/SignupScreen';

function A01Screen({ fontSizeMode, onToggleFontSize }) {
  return <IdleScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A02Screen({ fontSizeMode, onToggleFontSize }) {
  return <BirthDateScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A03Screen({ fontSizeMode, onToggleFontSize }) {
  return <PinScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A04Screen({ fontSizeMode, onToggleFontSize }) {
  return <IdentityConfirmedScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A06Screen({ fontSizeMode, onToggleFontSize }) {
  return <FaceLoginScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A07Screen({ fontSizeMode, onToggleFontSize }) {
  return <FaceConsentScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A08Screen({ fontSizeMode, onToggleFontSize }) {
  return <FaceRegisterScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A09Screen({ fontSizeMode, onToggleFontSize }) {
  return <MyInfoScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A05Screen({ fontSizeMode, onToggleFontSize }) {
  return <HomeMenuScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A10Screen({ fontSizeMode, onToggleFontSize }) {
  return <MyVillageScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C01Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeListScreen mode="menu" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C02Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="detail" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C03Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="answer" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C04Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="no_answer" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C05Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="relay" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C06Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeListScreen mode="office" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C07Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeListScreen mode="village" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C08Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeListScreen mode="search" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 왜(11/10): 검색 결과는 지자체·이장 공지와 같은 줄 화면
}

function E01Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpHomeScreen mode="home" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

// 품앗이 모집 6단계 (11/09) — 번호표는 recruitSteps.js
function E02Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={1} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 할 일
}

function E02dScreen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={2} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 날짜
}

function E03Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={3} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 시간
}

function E03pScreen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={4} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 장소
}

function E03aScreen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={5} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 인원
}

function E03eScreen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step={6} fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 준비물
}

function E04Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step="confirm" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E05Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpRecruitScreen step="done" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E06Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpTogetherScreen mode="list" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E07Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpTogetherScreen mode="detail" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E08Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpTogetherScreen mode="confirm" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E09Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpTogetherScreen mode="done" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function E10Screen({ fontSizeMode, onToggleFontSize }) {
  return <HelpHomeScreen mode="mine" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D01Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="catalog" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D02Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="cart" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D03Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="memo" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D04Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="confirm" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D05Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="done" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function D06Screen({ fontSizeMode, onToggleFontSize }) {
  return <MarketHomeScreen mode="history" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function W01Screen({ fontSizeMode, onToggleFontSize }) {
  return <WelfareScreen mode="list" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function W02Screen({ fontSizeMode, onToggleFontSize }) {
  return <WelfareScreen mode="detail" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function W03Screen({ fontSizeMode, onToggleFontSize }) {
  return <WelfareScreen mode="search" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 왜(11/16): 복지 키워드 검색은 W-01 목록이 아니라 검색 결과 화면
}

function F02Screen({ fontSizeMode, onToggleFontSize }) {
  return <LeaveDraftScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function F03Screen({ fontSizeMode, onToggleFontSize }) {
  return <HomeMenuScreen mode="end" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

/* 화면 코드 → 컴포넌트 매핑 (새 화면은 여기에만 추가) */
const SCREENS = {
  'A-01': A01Screen,
  'A-02': A02Screen,
  'A-03': A03Screen,
  'A-04': A04Screen,
  'A-06': A06Screen,
  'A-07': A07Screen,
  'A-08': A08Screen,
  'A-09': A09Screen,
  'A-05': A05Screen,
  'A-10': A10Screen,
  // 11/25 편의기능 > 키오스크 교육. 연습 화면은 원본 Figma 그림 그대로라 글씨 크게를 넘기지 않는다
  'K-01': (props) => <KioskEduMenuScreen {...props} />,
  'K-02': () => <DongmyeongKiosk screen="K-02" />, // 11/27: 메뉴마다 제 상세가 뜨게(예전엔 등심도시락만)
  'K-03': () => <MegaCoffeeKiosk screen="K-03" />, // 11/27: 누른 상품 상세·옵션 값 반영·남은 시간·장바구니 조회
  'A-11': (props) => <SignupScreen {...props} step={1} />,
  'A-12': (props) => <SignupScreen {...props} step={2} />,
  'A-13': (props) => <SignupScreen {...props} step={3} />,
  'C-01': C01Screen,
  'C-02': C02Screen,
  'C-03': C03Screen,
  'C-04': C04Screen,
  'C-05': C05Screen,
  'C-06': C06Screen,
  'C-07': C07Screen,
  'C-08': C08Screen, // 왜(11/10): 공지 검색 결과
  'E-01': E01Screen,
  'E-02': E02Screen,
  'E-02d': E02dScreen,
  'E-03': E03Screen,
  'E-03p': E03pScreen,
  'E-03a': E03aScreen,
  'E-03e': E03eScreen,
  'E-04': E04Screen,
  'E-05': E05Screen,
  'E-06': E06Screen,
  'E-07': E07Screen,
  'E-08': E08Screen,
  'E-09': E09Screen,
  'E-10': E10Screen,
  'D-00': MarketHubScreen,
  'D-01': D01Screen,
  'D-02': D02Screen,
  'D-03': D03Screen, // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 이동은 resolveScreen 이 D-01 로 보냄
  'D-04': D04Screen,
  'D-05': D05Screen,
  'D-06': D06Screen,
  'W-01': W01Screen,
  'W-02': W02Screen,
  'W-03': W03Screen, // 왜(11/16): 복지 검색 결과
  'F-02': F02Screen,
  'F-03': F03Screen,
};

// 토스트는 읽지 않는다(9/18 결정). 글자만 잠깐 보여 준다.
function AudioToast() {
  const [text, setText] = useState('');

  useEffect(() => {
    const onToast = (event) => {
      setText(event.detail?.text || '');
      window.setTimeout(() => setText(''), 4000);
    };
    window.addEventListener('kiosk-toast', onToast);
    return () => window.removeEventListener('kiosk-toast', onToast);
  }, []);

  if (!text) return null;
  return <div className="kiosk-toast" role="status">{text}</div>;
}

function UnsavedEndDialog() {
  const [open, setOpen] = useState(false);
  // 이미 화면에 있는 제목·안내만 읽는다. 버튼 이름은 읽지 않는다.
  useSpokenLines(open, ['아직 저장하지 않은 내용이 있어요', '그만하실까요?']);

  useEffect(() => {
    const openDialog = () => setOpen(true);
    window.addEventListener('kiosk-unsaved-end', openDialog);
    return () => window.removeEventListener('kiosk-unsaved-end', openDialog);
  }, []);

  if (!open) return null;

  const choose = (leave) => {
    setOpen(false);
    settleUnsavedEnd(leave);
  };

  return (
    <CommonUiLayer portal>
      <div className="home-modal common-ui-popup" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="unsaved-end-title">
        <p id="unsaved-end-title" className="home-modal-title">아직 저장하지 않은 내용이 있어요</p>
        <p className="home-modal-guide">그만하실까요?</p>
        <div className="common-modal-actions">
          <HelpPress className="notice-ghost common-outline" label="계속할래요" onActivate={() => choose(false)} />
          <HelpPress className="notice-primary is-stop" label="그만할래요" onActivate={() => choose(true)} />
        </div>
      </div>
    </CommonUiLayer>
  );
}

export default function App({ DemoBridge = null }) {
  useVoiceLoop();
  useAiReply();
  // 왜: 자리 비움 시간을 여기서 재고, 다 되면 로그아웃한다
  useLeaveWatch();
  const FONT_SIZE_STORAGE_KEY = 'kiosk-font-size';
  const [scale, setScale] = useState(1);
  const [screen, setScreen] = useState(getScreenFromUrl());
  const [fontSizeMode, setFontSizeMode] = useState(() => (
    window.localStorage.getItem(FONT_SIZE_STORAGE_KEY) === 'large' ? 'large' : 'normal'
  ));

  const toggleFontSize = () => {
    setFontSizeMode((currentMode) => currentMode === 'large' ? 'normal' : 'large');
  };

  useEffect(() => {
    const handleScreenChange = () => setScreen(getScreenFromUrl());

    const raw = new URLSearchParams(window.location.search).get('screen');
    const urlScreen = getScreenFromUrl();
    // 자식 화면이 마운트되며 주소를 바꾸는 경우(얼굴 세션의 A-08 → A-09)를 되돌리지 않는다.
    // 주소가 이미 다른 화면이면 그 주소를 따른다. 10/14
    if (urlScreen !== screen) setScreen(urlScreen);
    else if (raw !== screen) goToScreen(screen, { replace: true });

    window.addEventListener('popstate', handleScreenChange);
    return () => window.removeEventListener('popstate', handleScreenChange);
  }, [screen]);

  useEffect(() => {
    const updateScale = () => {
      setScale(Math.min(window.innerWidth / 1080, window.innerHeight / 1920));
    };

    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, fontSizeMode);
  }, [fontSizeMode]);

  // 글씨 크게: 박스 크기 고정 + 박스 단위 자동 맞춤 (AccessibleText.jsx)
  useAutoFit(fontSizeMode, screen);

  // 화면 전환 연결: 버튼 kiosk-action 이벤트 + 본문 빈 곳 터치('@tap') 처리
  useFlowNavigation(screen);

  // 화면 코드에 맞는 컴포넌트 (없으면 A-01). 함수 호출 대신 JSX로 렌더링해야 React가 화면을 구분함
  const CurrentScreen = SCREENS[screen] ?? A01Screen;

  // 이 화면에 '@tap' 연결이 있으면 본문에 손가락 커서만 표시 (보이는 디자인은 그대로)
  const hasTapRoute = Boolean(ROUTES[screen]?.['@tap']);

  return (
    <div className="kiosk-stage">
      <div className="kiosk-frame-holder" style={{ width: 1080 * scale, height: 1920 * scale }}>
        <main
          className={`kiosk-frame screen-${screen}${fontSizeMode === 'large' ? ' font-size-large' : ''}${hasTapRoute ? ' has-tap-route' : ''}`}
          data-node-id="4:2"
          style={{ transform: `scale(${scale})` }}
        >
          <AccessibilityContext.Provider value={fontSizeMode}>
            <CurrentScreen fontSizeMode={fontSizeMode} onToggleFontSize={toggleFontSize} />
            <SessionTimeout />
            {/* 왜(11/25): 키오스크 연습(K-02·K-03)은 원본 그림을 가리지 않게 AI 키워드창을 그리지 않는다 */}
            {screen === 'K-02' || screen === 'K-03' ? null : <AiKeywordBar />}
            {/* 서버가 세션을 끝냈을 때 뜨는 P-01 */}
            <SessionEndedPopup />
            {/* 이미 확인된 세션이 도착 화면 위에 잠깐 뜨는 T-01. 1143:4429 */}
            <AlreadyVerifiedToast />
            <UnsavedEndDialog />
            <AudioToast />
            {DemoBridge ? <DemoBridge /> : null}
          </AccessibilityContext.Provider>
        </main>
      </div>
    </div>
  );
}
