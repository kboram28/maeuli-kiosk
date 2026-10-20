from app.models.base import Base

# [백엔드 연동 추가]
# 품앗이 모집 DB 모델 추가
from app.models.mvp import (
    AdminAccount, AppConfig, AuditLog, DeviceMemberLock, IdentityAttempt,
    InfoChangeRequest, KioskDevice, KioskSession, Member, MemberFeedback, Village,
    HelpRequest, SttTranscript,
)

__all__ = [
    "Base", "Village", "KioskDevice", "AdminAccount", "AppConfig", "Member",
    "IdentityAttempt", "DeviceMemberLock", "InfoChangeRequest", "MemberFeedback",
    "KioskSession", "AuditLog",
    "HelpRequest", "SttTranscript",
]