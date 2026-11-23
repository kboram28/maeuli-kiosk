#!/bin/sh
# 프론트를 빌드해서 frontend/dist 를 만든다 (Caddy가 이 폴더를 정적으로 서빙한다).
# 프론트 코드가 바뀔 때마다 다시 실행하고, caddy 컨테이너를 재시작해야 반영된다.
#
#   ./scripts/build_frontend.sh
#   docker compose up -d --force-recreate caddy
#
# 로컬에 node 가 없어도 되게 node 컨테이너로 빌드한다.
set -e
cd "$(dirname "$0")/.."

# [백엔드 추가] 261123 — vite.config.js readAppVersion()이 git 커밋 해시를 자동으로 넣는데,
# frontend/ 만 컨테이너에 마운트해서(.git 없음) 안에서 git이 안 먹혀 'dev'로 빠진다.
# 밖(여기)에서 구한 커밋 해시를 APP_VERSION으로 넘겨서 그 값을 쓰게 한다(readAppVersion 우선순위 1번).
APP_VERSION="$(git rev-parse --short HEAD)"

MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd)/frontend:/app" \
  -w /app \
  -e VITE_API_BASE= \
  -e VITE_KIOSK_KEY=dev-kiosk-key \
  -e APP_VERSION="$APP_VERSION" \
  -e BACKEND_URL=http://localhost:8000 \
  -e VITE_FACE_ON=true \
  node:22-slim \
  sh -c "npm ci && npm run build"

echo "빌드 완료: frontend/dist (app_version=$APP_VERSION)"
