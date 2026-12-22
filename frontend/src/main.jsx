import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/hi-melody/400.css';
import { getSessionToken, getKioskKey, hasKioskKey } from './api/client';
import App from './App';
import { initLogging, reactRootErrorOptions } from './logging';   // [로그] 11/06
import { getScreenFromUrl } from './screenFlow';
import { clearMemberMark } from './guestAccess';
import { installLongPressRelease } from './longPressRelease';
import './styles.css';

// 「마을이」 머리글 손글씨. 꾸러미 안의 woff2 라 키오스크가 바깥망 없이도 보인다. 792:1935

// 이 탭에 세션 토큰이 없을 때만 회원 이름을 지운다. 새로고침으로 토큰이 남아 있으면 유지한다.
if (!getSessionToken()) clearMemberMark();

// ─────────────────────────────────────────────────────────────────────────────
// MSW 목 서버는 opt-in: DEV 이고 VITE_USE_MOCK === 'true' 일 때만 켠다.
//  · 목이 켜지기 전에 화면이 먼저 뜨면 첫 요청이 목을 그냥 지나친다 → await로 기다린다.
//  · import.meta.env.DEV 가 false인 build 결과에는 이 코드가 들어가지 않는다.
//  · onUnhandledRequest: 'bypass' — 목에 없는 요청(이미지·폰트 등)은 경고 없이 통과시킨다.
// ─────────────────────────────────────────────────────────────────────────────
async function boot() {
  // [로그] 어느 앱인지 먼저 정하고 로그를 켠다. MSW보다 먼저 켜도 된다 —
  //  로그는 5초마다 모아서 보내므로 첫 전송 때는 MSW가 이미 켜져 있다.
  const p = window.location.pathname;
  const app = (p === '/admin' || p.startsWith('/admin/')) ? 'admin'
    : p === '/operator' ? 'operator' : 'kiosk';
  // [로그] 11/21 관리자도 화면 이동을 남긴다 — 주소 → Figma 화면 ID(adminScreenFromUrl)
  //  관리자 navigate() 는 popstate 대신 'admin-route' 를 쏘므로 그 이벤트도 듣는다.
  //  adminScreenCode 는 작은 파일(주소 표)이라 키오스크 첫 화면 무게에 거의 영향 없다. 관리자 화면 본체는 여전히 나중에 불러온다.
  const adminScreen = app === 'admin' ? (await import('./admin/adminScreenCode.js')).adminScreenFromUrl : undefined;
  initLogging({
    app,
    getScreen: app === 'kiosk' ? getScreenFromUrl : adminScreen,  // operator 는 화면 이동 기록 없음
    screenEvents: app === 'admin' ? ['admin-route'] : [],
    headers: () => ({ 'X-Kiosk-Key': getKioskKey() }),         // 세션 토큰은 붙이지 않는다
  });

  // 가짜 서버(MSW)를 켜는 조건 (opt-in)
  //  · 개발 모드(npm run dev)이고
  //  · VITE_USE_MOCK === 'true' 일 때만 켠다
  //  → 설정이 없으면 목이 꺼진다 (실서버에 붙었다고 생각했는데 목이 대답하는 사고 방지)
  //  → 터널/백엔드가 꺼졌을 때만 .env.docker 에서 VITE_USE_MOCK=true 로 켠다
  const useMock = import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === 'true';

  if (useMock) {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledRequest: 'bypass' });
    console.info('[MSW] 가짜 서버 사용 중');
  }

  // 관리자 화면(/admin, /admin/...) — 키오스크와 따로 연다. 10/27
  //  · 키오스크 App 을 띄우지 않으므로 주민 세션·카메라·소리가 켜지지 않는다.
  //  · 관리자 코드는 이 주소로 들어올 때만 내려받는다(키오스크 첫 화면이 무거워지지 않음).
  //  · 실서버 Caddy 는 모르는 주소를 index.html 로 돌려주므로(try_files) 이 분기까지 온다.
  const path = window.location.pathname;
  if (path === '/admin' || path.startsWith('/admin/')) {
    const { default: AdminApp } = await import('./admin/AdminApp.jsx');
    createRoot(document.getElementById('root'), reactRootErrorOptions()).render(
      <StrictMode>
        <AdminApp />
      </StrictMode>,
    );
    return;
  }

  const demoOn = import.meta.env.VITE_DEMO === 'true';
  // 조종 창은 시연 모드에서만 연다. 끄면 이 분기는 빌드에서 빠진다.
  if (demoOn && window.location.pathname === '/operator') {
    const { default: OperatorPage } = await import('./operator/OperatorPage.jsx');
    createRoot(document.getElementById('root'), reactRootErrorOptions()).render(
      <StrictMode>
        <OperatorPage />
      </StrictMode>,
    );
    return;
  }

  // [백엔드 추가] 261222 — 보안 점검 3: 단말 키가 빌드에 없다. 저장된 키가 없거나(처음 설치) 주소에 ?setup 이
  //  있으면 설치 화면을 띄운다. 키오스크 App 은 띄우지 않으므로 세션·카메라·소리가 켜지지 않는다.
  if (!hasKioskKey() || new URLSearchParams(window.location.search).has('setup')) {
    const { default: KioskSetupScreen } = await import('./kiosk/setup/KioskSetupScreen.jsx');
    createRoot(document.getElementById('root'), reactRootErrorOptions()).render(
      <StrictMode>
        <KioskSetupScreen />
      </StrictMode>,
    );
    return;
  }

  // 왜(11/25): 터치 모니터는 꾹 누르면 click 을 안 보내거나 끌기로 취소를 보낸다.
  // 키오스크 화면만 길게 눌렀다 떼도 짧게 누른 것과 같게 처리한다. 관리자·조종 창은 마우스라 켜지 않는다.
  installLongPressRelease();

  const DemoBridge = demoOn
    ? (await import('./demo/DemoBridge.jsx')).default
    : null;

  createRoot(document.getElementById('root'), reactRootErrorOptions()).render(
    <StrictMode>
      <App DemoBridge={DemoBridge} />
    </StrictMode>,
  );
}

boot();
