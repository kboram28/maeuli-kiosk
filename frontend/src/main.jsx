import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// ─────────────────────────────────────────────────────────────────────────────
// MSW 목 서버는 opt-in: DEV 이고 VITE_USE_MOCK === 'true' 일 때만 켠다.
//  · 목이 켜지기 전에 화면이 먼저 뜨면 첫 요청이 목을 그냥 지나친다 → await로 기다린다.
//  · import.meta.env.DEV 가 false인 build 결과에는 이 코드가 들어가지 않는다.
//  · onUnhandledRequest: 'bypass' — 목에 없는 요청(이미지·폰트 등)은 경고 없이 통과시킨다.
// ─────────────────────────────────────────────────────────────────────────────
async function boot() {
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

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
