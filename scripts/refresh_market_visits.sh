#!/bin/sh
# 이동장터 방문 일정을 "오늘 기준 다가오는 일정"으로 자동 갱신한다.
# 이동장터가 2주에 한 번 마을에 온다고 가정하고, 그 주기에 맞춰 돌리면 된다
# (scripts/seed_market.py 자체는 매번 가장 이른 방문을 "내일"로 옮기는 방식이라
# 더 자주 돌려도 안전하지만, 실제 방문 주기에 맞춰 2주마다로 둔다).
#
# 서버에 설치 (호스트 crontab, 매달 1일·15일 새벽 4시 — 2주 간격과 비슷하게):
#   0 4 1,15 * * /절대경로/M-AI/scripts/refresh_market_visits.sh >> /var/log/market_refresh.log 2>&1
#
# 상품·방문 일정 테이블을 지우고 다시 넣는 방식이라, 그 사이 들어온 실제 주문(장바구니·확정 주문)
# 자체는 영향받지 않는다 — product_id·visit_id가 그대로 유지되기 때문.
set -e

cd "$(dirname "$0")/.."

docker compose exec -T api python -m scripts.seed_market

echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] 이동장터 방문 일정 갱신 완료"
