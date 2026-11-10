#!/bin/sh
# 2년 지난 공지·복지 혜택을 지우지 않고 ARCHIVED 상태로 분리한다(팀 결정 261110).
# 매달 지운다(purge_old_logs.sh와 같은 날, 다른 시각 — 겹치지 않게).
#
# 서버에 설치 (호스트 crontab, 매달 1일 새벽 6시):
#   0 6 1 * * /절대경로/M-AI/scripts/archive_old_content.sh >> /var/log/archive_content.log 2>&1
set -e

cd "$(dirname "$0")/.."

docker compose exec -T api python -m scripts.archive_old_content

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] 공지·복지 보관 상태 정리 완료"
