#!/bin/sh
# [백엔드 추가] 261123 — 시험(8002) 전용 프론트 빌드. frontend/ 를 frontend-test/ 에 복사해서
# (운영 build_frontend.sh와 분리) 거기서 빌드한다. docker-compose.test.yml의 caddy-test가
# frontend-test/dist 를 그대로 서빙한다.
#
#   ./scripts/build_frontend_test.sh
#   docker compose -f docker-compose.test.yml --env-file .env.test up -d --force-recreate caddy-test
set -e
cd "$(dirname "$0")/.."

rsync -a --delete --exclude node_modules --exclude dist frontend/ frontend-test/

# [백엔드 추가] 261123 — frontend-test/ 에는 .git이 없어 vite.config.js readAppVersion()의
# git 자동 감지가 안 먹히고 'dev'로 빠진다(Front 11/23 지적). 밖(여기)에서 구한 커밋 해시를
# APP_VERSION으로 넘긴다(readAppVersion 우선순위 1번 — VITE_ 접두사 없음에 주의).
APP_VERSION="$(git rev-parse --short HEAD)"

MSYS_NO_PATHCONV=1 docker run --rm \
  -e TZ=Asia/Seoul \
  -v "$(pwd)/frontend-test:/app" \
  -w /app \
  -e VITE_API_BASE= \
  -e VITE_KIOSK_KEY=dev-kiosk-key \
  -e APP_VERSION="$APP_VERSION" \
  -e BACKEND_URL=http://localhost:8001 \
  -e VITE_FACE_ON=true \
  node:22-slim \
  sh -c "npm ci && npm run build"

echo "빌드 완료: frontend-test/dist (app_version=$APP_VERSION)"
