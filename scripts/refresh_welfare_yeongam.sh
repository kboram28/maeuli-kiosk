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
#
# [백엔드 수정] 261203 — PM 확인(최종 발표 자료 요청, BE-061 조사 중 발견): 11/10~12 사이 운영 api가
# mai-hotfix 프로젝트(/root/mai-prod-hotfix)로 옮겨가면서 `docker compose exec api`가 가리키던 컨테이너가
# 없어졌다(docker compose -f /root/mai/docker-compose.yml 기준 api 서비스는 더 이상 떠 있지 않음). 그래서
# 이 예약이 조용히 실패하다가 11/10 오후 crontab 정리 때 같이 빠진 것으로 보인다. 실제 운영 api 컨테이너
# 이름(mai-api-1)을 직접 지정해 고친다 — docker exec 는 compose 프로젝트와 무관하게 컨테이너 이름만 보므로
# api가 나중에 다시 옮겨가면 이 이름도 같이 맞춰야 한다.
set -e

API_CONTAINER=mai-api-1

docker exec "$API_CONTAINER" python scripts/collect_yeongam_benefits.py --source both
docker exec "$API_CONTAINER" python scripts/structure_welfare_eligibility.py
docker exec "$API_CONTAINER" python -m scripts.import_welfare_yeongam

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] 영암군 복지 혜택 갱신 완료"
