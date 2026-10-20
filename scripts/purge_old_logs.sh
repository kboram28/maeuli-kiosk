#!/bin/sh
# 1년 지난 로그성 데이터(audit_log·identity_attempt·stt_transcript·notice_event)를
# 매달 지운다 (개인정보 보관기간 정책, 팀 결정 261020). 회원 본체·신청 내역은 손대지 않는다.
#
# 서버에 설치 (호스트 crontab, 매달 1일 새벽 5시 — 다른 갱신 스케줄과 안 겹치게):
#   0 5 1 * * /절대경로/M-AI/scripts/purge_old_logs.sh >> /var/log/purge_logs.log 2>&1
set -e

cd "$(dirname "$0")/.."

docker compose exec -T api python -m scripts.purge_old_logs

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] 로그성 데이터 보관기간 정리 완료"
