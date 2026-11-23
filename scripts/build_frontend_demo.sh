#!/bin/sh
# [백엔드 추가] 261102 — 발표용(시연) 프론트 빌드. frontend/ 를 그대로 쓰지 않고 frontend-demo/ 에
# 복사해서(운영 build_frontend.sh의 "Production Deploy" 보호를 같이 안전하게 쓰려고) 거기서
# "demo" 모드로 빌드한다 — VITE_DEMO=true가 켜져서 /operator 시연 조종 창이 같이 빌드에 들어간다.
# frontend-demo/는 스냅샷이라 이 스크립트를 다시 돌리기 전까진 안 바뀐다(발표 중간에 안 흔들리게).
#
#   ./scripts/build_frontend_demo.sh
#   docker compose -f docker-compose.demo.yml up -d --force-recreate caddy-demo
set -e
cd "$(dirname "$0")/.."

rsync -a --delete --exclude node_modules --exclude dist frontend/ frontend-demo/

# [백엔드 추가] 261123 — frontend-demo/ 에는 .git이 없어 vite.config.js readAppVersion()의
# git 자동 감지가 안 먹힌다. 밖(여기)에서 구한 커밋 해시를 APP_VERSION으로 넘긴다.
APP_VERSION="$(git rev-parse --short HEAD)"

MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd)/frontend-demo:/app" \
  -w /app \
  -e VITE_API_BASE= \
  -e VITE_KIOSK_KEY=dev-kiosk-key \
  -e APP_VERSION="$APP_VERSION" \
  -e BACKEND_URL=http://localhost:8000 \
  -e VITE_FACE_ON=true \
  node:22-slim \
  sh -c "npm ci && npm run build -- --mode demo"

echo "빌드 완료: frontend-demo/dist (demo 모드 — 시연 조종 창 포함, app_version=$APP_VERSION)"
