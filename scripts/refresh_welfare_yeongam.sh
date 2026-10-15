#!/bin/sh
# 영암군 복지 혜택을 매일 다시 받아 DB에 반영한다 (수집 → 지원조건 구조화 → DB 들여오기).
# 수집이 실패하면(인증 오류·건수 불일치 등) 기존 수집 파일을 그대로 두고 종료 코드 2를 돌려주므로,
# 이 스크립트도 그 자리에서 멈추고 DB는 손대지 않는다 — 오래된 자료가 남는 게 빈 자료보다 낫다.
# 구조화 단계는 원문이 바뀐 레코드·새 레코드를 review_required=true 로 표시만 하고 멈추지
# 않는다(데이터 담당 규칙 파일 기준) — 무인 실행이라도 안전하다.
#
# 서버에 설치 (호스트 crontab, 매일 새벽 4시):
#   0 4 * * * /절대경로/M-AI/scripts/refresh_welfare_yeongam.sh >> /var/log/welfare_refresh.log 2>&1
#
# api 컨테이너 환경(.env)에 DATA_GO_KR_SERVICE_KEY가 설정돼 있어야 한다.
set -e

cd "$(dirname "$0")/.."

docker compose exec -T api python scripts/collect_yeongam_benefits.py --source both
docker compose exec -T api python scripts/structure_welfare_eligibility.py
docker compose exec -T api python -m scripts.import_welfare_yeongam

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] 영암군 복지 혜택 갱신 완료"
