"""1년 지난 로그성 데이터를 지운다 (개인정보 보관기간 정책, 팀 결정 261020).

대상: audit_log(행동 기록) · identity_attempt(본인확인 시도 기록) ·
stt_transcript(음성 인식 결과) · notice_event(공지 재생·읽기 기록)
위 네 테이블은 전부 "그 순간 일어난 일"만 담는 순수 로그라, 쌓이기만 하고 지워지는
장치가 없었다. 회원 본체(member)·신청 내역(품앗이·장터 등)은 대상이 아니다 — 그건
탈퇴(app/api/auth.py withdraw_member)로 별도 처리한다.

실행: docker compose exec -T api python -m scripts.purge_old_logs
      docker compose exec -T api python -m scripts.purge_old_logs --days 180  (기간 바꿔서)
      docker compose exec -T api python -m scripts.purge_old_logs --dry-run   (지우지 않고 개수만 확인)
"""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select

from app.core.db import SessionLocal
from app.models.mvp import AuditLog, IdentityAttempt, NoticeEvent, SttTranscript

RETENTION_DAYS = 365  # 팀 결정 261020 — 명세서의 member_feedback retention_until(처리 완료 +1년)과 같은 기준

TARGETS = [
    (AuditLog, AuditLog.occurred_at, "audit_log"),
    (IdentityAttempt, IdentityAttempt.attempted_at, "identity_attempt"),
    (SttTranscript, SttTranscript.created_at, "stt_transcript"),
    (NoticeEvent, NoticeEvent.created_at, "notice_event"),
]


async def main(days: int, dry_run: bool) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    async with SessionLocal() as db:
        for model, ts_col, label in TARGETS:
            count = (await db.execute(
                select(func.count()).select_from(model).where(ts_col < cutoff))).scalar_one()
            if dry_run:
                print(f"[dry-run] {label}: {count}건이 {cutoff.date()} 이전 (지우지 않음)")
                continue
            if count:
                await db.execute(delete(model).where(ts_col < cutoff))
            print(f"{label}: {count}건 삭제 ({cutoff.date()} 이전)")
        if not dry_run:
            await db.commit()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=RETENTION_DAYS, help="보관 일수 (기본 365일)")
    parser.add_argument("--dry-run", action="store_true", help="지우지 않고 대상 개수만 출력")
    args = parser.parse_args()
    asyncio.run(main(args.days, args.dry_run))
