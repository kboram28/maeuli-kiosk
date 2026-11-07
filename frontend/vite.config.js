import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';

// [로그] 앱 버전(커밋 번호)을 빌드할 때 자동으로 넣는다. 11/06
//  · 우선순위: APP_VERSION 환경변수 > git 커밋 번호 > 'dev'
//  · Docker 안에 git이 없으면 compose의 environment에 APP_VERSION 을 넘겨 준다.
function readAppVersion() {
  if (process.env.APP_VERSION) return process.env.APP_VERSION.trim();
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

// compose.dev.yml 의 env_file(.env.docker)로 들어온 값. Vite 클라이언트에 노출하지 않는다.
const backendUrl = (process.env.BACKEND_URL || '').trim();

// 프록시 대상 검사 — 비어 있거나 /api 로 끝나면 시작 전에 바로 알린다
if (!backendUrl) {
  throw new Error(
    '[vite] BACKEND_URL 이 비어 있습니다. '
    + 'frontend/.env.docker 를 만들고 docker compose -f compose.dev.yml up 으로 실행하세요. '
    + '(.env.docker.example 을 복사한 뒤 BACKEND_URL 만 실제 주소로 바꾸면 됩니다)',
  );
}
if (backendUrl.endsWith('/api') || backendUrl.endsWith('/api/')) {
  throw new Error(
    '[vite] BACKEND_URL 끝에 /api 를 붙이지 마세요. '
    + `현재 값: "${backendUrl}" → client.js 가 경로에 /api 를 이미 붙여 /api/api/... 가 됩니다.`,
  );
}

/** /api → BACKEND_URL 프록시 (Cloudflare Tunnel·HTTPS 에서는 changeOrigin 필수) */
const apiProxy = {
  '/api': {
    target: backendUrl,
    changeOrigin: true, // Host 헤더를 터널 호스트로 바꿔야 Cloudflare가 대상을 찾음
    secure: true,
  },
};

export default defineConfig(({ mode }) => {
  // .env.demo 의 VITE_DEMO. 개발 모드에서도 이 스위치만 읽는다.
  const demoEnv = loadEnv('demo', process.cwd(), 'VITE_');
  const modeEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const viteDemo = modeEnv.VITE_DEMO ?? demoEnv.VITE_DEMO ?? '';

  return {
  plugins: [react()],
  define: {
    'import.meta.env.VITE_DEMO': JSON.stringify(viteDemo),
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(readAppVersion()), // [로그] 앱 버전
  },
  server: {
    host: true,       // 0.0.0.0 — Docker 포트 매핑으로 호스트에서 접속
    port: 5173,
    strictPort: true, // 포트 점유 시 다른 포트로 넘기지 않음
    // [백엔드 수정] Vite 6은 알 수 없는 Host 헤더를 기본 차단한다(DNS 리바인딩 방지).
    // 프론트를 Cloudflare Quick Tunnel(매번 임의 서브도메인)로 원격 팀원에게 공유할 때 막혀서 추가함.
    allowedHosts: ['.trycloudflare.com'],
    watch: {
      // Windows(C드라이브) + Docker 볼륨에서 inotify가 안 먹을 때 폴링
      usePolling: process.env.CHOKIDAR_USEPOLLING === 'true',
      interval: 300,
    },
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
  };
});
