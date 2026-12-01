#!/bin/sh
# [백엔드 추가] 261201 — AI 담당 요청: DA-013 시험 마을 전용 프론트 빌드(8005).
# build_frontend_test.sh(8002, VITE_KIOSK_KEY=dev-kiosk-key)와 같은 패턴이되, 단말 키만
# DA-013 전용 값(da013-test-kiosk-key)으로 고정한다. 8002를 공유로 쓰는 다른 검수 작업에
# 영향을 주지 않기 위해 별도 포트(8005)·별도 정적 파일 경로(frontend-da013/dist)로 분리한다.
# VITE_KIOSK_KEY는 빌드 시점에 고정되는 값이라(런타임 변경 불가) 포트를 분리할 수밖에 없다.
#
#   ./scripts/build_frontend_da013.sh
#   docker compose -f docker-compose.test.yml --env-file .env.test up -d --force-recreate caddy-da013
set -e
cd "$(dirname "$0")/.."

rsync -a --delete --exclude node_modules --exclude dist frontend/ frontend-da013/

APP_VERSION="$(git rev-parse --short HEAD)"

MSYS_NO_PATHCONV=1 docker run --rm \
  -e TZ=Asia/Seoul \
  -v "$(pwd)/frontend-da013:/app" \
  -w /app \
  -e VITE_API_BASE= \
  -e VITE_KIOSK_KEY=da013-test-kiosk-key \
  -e APP_VERSION="$APP_VERSION" \
  -e BACKEND_URL=http://localhost:8001 \
  -e VITE_FACE_ON=true \
  node:22-slim \
  sh -c "npm ci && npm run build"

echo "빌드 완료: frontend-da013/dist (app_version=$APP_VERSION, kiosk_key=da013-test-kiosk-key)"
