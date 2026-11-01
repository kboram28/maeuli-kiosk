# ============================================================
# 단말(키오스크) 관리 — 얼굴 인식 잠금 조회·수동 해제
#   GET    /api/admin/kiosk-devices                담당 마을 단말 목록 + 얼굴 잠금 상태
#   DELETE /api/admin/kiosk-devices/{deviceId}/face-lock  얼굴 잠금 수동 해제
#
# [백엔드 추가] 261030 — FE 요청: 얼굴 실패(10분에 10회)는 계정이 아니라 그 키오스크
# 얼굴 인식만 10분 정지시키는데(app/api/auth.py의 Redis face_fail_lock), 관리자가
# 이 단말 잠금을 조회·해제할 API가 없었다. 비밀번호 15회 계정 잠금(member_admin.py의
# pin-resets)과는 별개다.
# ============================================================
import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import _face_lock_key
from app.core.admin_auth import accessible_villages, require_roles
from app.core.audit import write_audit
from app.core.db import get_session
from app.core.errors import AppError
from app.core.redis_client import redis_client
from app.models.mvp import AdminAccount, KioskDevice

router = APIRouter(prefix="/admin/kiosk-devices", tags=["members"])


class KioskDeviceOut(BaseModel):
    device_id: uuid.UUID
    village_id: uuid.UUID
    village_name: str
    install_location: str | None  # [백엔드 추가] 261102 — FE 요청: 단말 이름·설치 장소 표시용
    device_status: str
    face_locked: bool
    face_locked_seconds_left: int | None


class KioskDevicesOut(BaseModel):
    items: list[KioskDeviceOut]


class FaceUnlockOut(BaseModel):
    device_id: uuid.UUID
    unlocked: bool


async def _check_village_scope(db: AsyncSession, account: AdminAccount, village_id: uuid.UUID) -> None:
    villages = await accessible_villages(db, account)
    if village_id not in {v.village_id for v in villages}:
        raise AppError("SCOPE_DENIED", 403, "담당 지역 밖 마을", "none", ["담당 지역이 아니에요."])


@router.get("", response_model=KioskDevicesOut, summary="담당 마을 단말 목록 + 얼굴 잠금 상태")
async def list_kiosk_devices(village_id: uuid.UUID | None = None,
                             account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                             db: AsyncSession = Depends(get_session)):
    villages = await accessible_villages(db, account)
    village_ids = {v.village_id for v in villages}
    if village_id is not None:
        if village_id not in village_ids:
            raise AppError("SCOPE_DENIED", 403, "담당 지역 밖 마을", "none", ["담당 지역이 아니에요."])
        village_ids = {village_id}
    village_names = {v.village_id: v.village_name for v in villages}

    devices = (await db.execute(
        select(KioskDevice).where(KioskDevice.village_id.in_(village_ids or [uuid.uuid4()])))).scalars().all()

    items = []
    for d in devices:
        ttl = await redis_client.ttl(_face_lock_key(d.device_id))
        items.append(KioskDeviceOut(
            device_id=d.device_id, village_id=d.village_id,
            village_name=village_names.get(d.village_id, ""), install_location=d.install_location,
            device_status=d.device_status,
            face_locked=ttl > 0, face_locked_seconds_left=ttl if ttl > 0 else None))
    return KioskDevicesOut(items=items)


@router.delete("/{device_id}/face-lock", response_model=FaceUnlockOut, summary="단말 얼굴 잠금 수동 해제")
async def unlock_face(device_id: uuid.UUID,
                      account: AdminAccount = Depends(require_roles("LOCAL_GOV")),
                      db: AsyncSession = Depends(get_session)):
    device = await db.get(KioskDevice, device_id)
    if device is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "없는 단말", "retry", ["찾는 단말이 없어요."])
    await _check_village_scope(db, account, device.village_id)

    await redis_client.delete(_face_lock_key(device_id))
    write_audit(db, stage="SAVE", actor_type="ADMIN", result="SUCCESS",
                account_id=account.account_id, target_type="kiosk_device", target_id=str(device_id))
    await db.commit()
    return FaceUnlockOut(device_id=device_id, unlocked=True)
