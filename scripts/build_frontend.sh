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

MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd)/frontend:/app" \
  -w /app \
  -e VITE_API_BASE= \
  -e VITE_KIOSK_KEY=dev-kiosk-key \
  -e BACKEND_URL=http://localhost:8000 \
  -e VITE_FACE_ON=true \
  node:22-slim \
  sh -c "npm ci && npm run build"

echo "빌드 완료: frontend/dist"
