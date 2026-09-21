import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// ─────────────────────────────────────────────────────────────────────────────
// 개발 모드에서만 MSW 목 서버를 켠다.
//  · 목이 켜지기 전에 화면이 먼저 뜨면 첫 요청이 목을 그냥 지나친다 → await로 기다린다.
//  · import.meta.env.DEV 가 false인 build 결과에는 이 코드가 들어가지 않는다.
//  · onUnhandledRequest: 'bypass' — 목에 없는 요청(이미지·폰트 등)은 경고 없이 통과시킨다.
// ─────────────────────────────────────────────────────────────────────────────
async function boot() {
  if (import.meta.env.DEV) {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledRequest: 'bypass' });
  }

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
