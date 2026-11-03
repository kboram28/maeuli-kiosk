"""API-HLP-10 GET /admin/help-requests — help_request_id 단건 조회 필터.
[백엔드 추가] 261103 — Front 요청(FE-F18): 관리자 상세 화면(MA-SC-10)에서 모집 하나만 바로 찾을 때 쓴다.
겹침(conflicts) 계산이 필터링된 목록이 아니라 담당 마을 전체 기준인지도 같이 확인한다
(Front 지적: 1건으로 거르면 겹치는 다른 모집이 후보에서 빠져 겹침이 항상 빈 목록이 되던 버그)."""
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, select

from app.models.mvp import HelpApplication, HelpRequest, HelpRequestEvent, Village
from tests.conftest import PARK, db_run, member_id


def admin_token(client, login_id="head", password="head1234"):
    r = client.post("/admin/auth/sessions", json={"login_id": login_id, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["admin_token"]


def _village_id() -> str:
    async def f(s):
        v = (await s.execute(select(Village).where(Village.is_virtual.is_(True)))).scalars().first()
        return str(v.village_id)
    return db_run(f)


def _make(village_id: str, work_date, applicant_ids: list[str] | None = None) -> str:
    rid = "HR-ADMFILT" + uuid.uuid4().hex[:8]
    now = datetime.now(timezone.utc)

    async def f(s):
        s.add(HelpRequest(
            help_request_id=rid, request_version=1, work_date=work_date,
            time_slot_code="MORNING", time_slot_label="오전", place="테스트 장소", task="테스트 일손",
            task_type="ETC", headcount=5, applied_count=len(applicant_ids or []),
            request_status_code="RECRUITING", request_status_label="모집중",
            apply_deadline_at=now + timedelta(days=1), village_id=village_id, updated_at=now))
        await s.flush()
        for who_id in (applicant_ids or []):
            s.add(HelpApplication(application_id=f"HA-ADMFILT{uuid.uuid4().hex[:8]}", help_request_id=rid,
                                  applicant_member_id=who_id, applied_request_version=1,
                                  application_status="CONFIRMED", applied_at=now, updated_at=now))
        await s.commit()
    db_run(f)
    return rid


def _cleanup(*rids: str):
    async def f(s):
        for rid in rids:
            await s.execute(delete(HelpRequestEvent).where(HelpRequestEvent.help_request_id == rid))
            await s.execute(delete(HelpApplication).where(HelpApplication.help_request_id == rid))
            await s.execute(delete(HelpRequest).where(HelpRequest.help_request_id == rid))
        await s.commit()
    db_run(f)


def test_help_request_id_filter_returns_single_item_in_list_shape(client):
    vid = _village_id()
    rid = _make(vid, date.today() + timedelta(days=3))
    try:
        token = admin_token(client)
        r = client.get("/admin/help-requests", params={"help_request_id": rid},
                       headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["next_cursor"] is None
        assert len(body["items"]) == 1
        item = body["items"][0]
        assert item["help_request_id"] == rid
        # 목록(API-HLP-10) 전용 필드가 그대로 포함되어 있어야 함 (상세 API와 다른 점)
        for key in ("applicants", "conflicts", "requester_display_name", "underfilled", "open_feedback_count"):
            assert key in item
    finally:
        _cleanup(rid)


def test_help_request_id_not_found_returns_empty_list_not_404(client):
    token = admin_token(client)
    r = client.get("/admin/help-requests", params={"help_request_id": "HR-NOPE-" + uuid.uuid4().hex[:8]},
                   headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"items": [], "next_cursor": None}


def test_conflict_detected_even_when_filtered_to_single_id(client):
    """Front 지적 버그 재현: 겹침 계산이 필터링된 rows 안에서만 되면 단건 조회에서 항상 빈 목록이 된다."""
    vid = _village_id()
    pid = member_id(PARK)
    same_day = date.today() + timedelta(days=5)
    rid_a = _make(vid, same_day, applicant_ids=[pid])
    rid_b = _make(vid, same_day, applicant_ids=[pid])   # 같은 사람, 같은 날 겹치는 두 번째 모집
    try:
        token = admin_token(client)

        # 목록(필터 없음)에서 본 겹침 값
        list_body = client.get("/admin/help-requests",
                               headers={"Authorization": f"Bearer {token}"}).json()
        list_item_a = next(i for i in list_body["items"] if i["help_request_id"] == rid_a)
        assert {c["help_request_id"] for c in list_item_a["conflicts"]} == {rid_b}

        # 단건 조회(help_request_id=rid_a)에서도 같은 값이 나와야 한다 (수정 전에는 빈 목록이었음)
        single_body = client.get("/admin/help-requests", params={"help_request_id": rid_a},
                                 headers={"Authorization": f"Bearer {token}"}).json()
        assert len(single_body["items"]) == 1
        single_item_a = single_body["items"][0]
        assert {c["help_request_id"] for c in single_item_a["conflicts"]} == {rid_b}
    finally:
        _cleanup(rid_a, rid_b)
