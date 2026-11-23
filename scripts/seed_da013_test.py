"""DA013 격리 시험환경 — 데이터 담당자가 준 "DA013_test_materials_20261026.json"의
fixtures를 현재 API/DB 스키마에 매핑해서 넣는다 (팀 결정 261027: 운영과 분리된
docker-compose.test.yml 환경에만 쓴다. production_import_ready=false인 합성 자료다).

실행 (반드시 db-test를 보는 컨테이너 안에서):
  docker compose -f docker-compose.test.yml exec api-test python -m scripts.seed_da013_test
  docker compose -f docker-compose.test.yml exec api-test python -m scripts.seed_da013_test --case S11
  docker compose -f docker-compose.test.yml exec api-test python -m scripts.seed_da013_test --case S13 --case S14

# [백엔드 추가] 261104 — T009~T011(정상 주문/수량 0·1·2/cart_id 재제출)·T013(관리자 처리,
# DN-007과 분리)은 같은 적재 함수를 쓴다 (--case T009 하나만 줘도 전부 들어감).

기본 호출(옵션 없음)은 JSON의 공통 fixtures만 넣는다 — S01·S04·S06·S07·S08·S09·S10·S12는
이 상태 그대로 바로 시험할 수 있다. S11·S13·S14·S15는 서로 다른(상충하는) 추가 상태가
필요해서 --case로 따로 켠다 (예: S11은 A가 h1에 이미 지원한 상태가 필요한데, 이건
S09·S10이 기대하는 "A가 h1에 아직 지원 안 함"과 반대라 기본값에 같이 넣지 않는다).

여러 번 실행해도 같은 결과(해당 범위의 기존 행을 지우고 다시 넣음).
얼굴(S02·S03·S05)은 데이터만으로 되지 않는다 — 실제 사람이 동의하고 카메라로 등록해야
한다(JSON 자체에도 "실제 참여 팀원·동의·얼굴 등록 미확보"로 적혀 있음). 이 스크립트는
얼굴 관련 행을 만들지 않는다.
"""
import argparse
import asyncio
import uuid
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import delete, select

from app.core.crypto import encrypt_text
from app.core.db import SessionLocal
from app.core.security import hash_device_key, hash_secret
from app.models.mvp import (
    AccountVillage, AdminAccount, AuditLog, Consent, DeviceMemberLock, HelpApplication,
    HelpRequest, IdentityAttempt, InfoChangeRequest, KioskDevice, KioskSession,
    MarketCart, MarketCartItem, MarketProduct, MarketRequest, MarketRequestItem,
    MarketVisit, Member, MemberCategoryValue, MemberFeedback, Notice, NoticeEvent,
    NoticeQna, NoticeTargetVillage, NoticeVersion, SttTranscript, Village, WelfareInterest,
)

KST = timezone(timedelta(hours=9))
NS = uuid.UUID("c0a1a000-0000-4000-8000-000000da0013")  # DA013 전용 네임스페이스(고정) — 재실행해도 같은 UUID


def uid(logical_id: str) -> uuid.UUID:
    """JSON의 g4_xxx 문자열 id를 고정된 UUID로 바꾼다(재실행해도 항상 같은 값)."""
    return uuid.uuid5(NS, logical_id)


VILLAGE_ID = uid("g4_village")
DEVICE_ID = uid("g4_device")
KIOSK_KEY = "da013-test-kiosk-key"  # 이 시험환경 전용 X-Kiosk-Key (운영 dev-kiosk-key와 다름)
MART_ID = "MART-001"  # [백엔드 수정] 261123 — mart/mart1234(명세서 기본 계정)와 마트 신분을 합쳤다(이전: "g4_mart").
# mart는 테이블이 따로 없고 market_product·market_visit의 문자열 mart_id로만 쓰인다

# 로그인용 시험 전화번호 — JSON에는 phone:null뿐이다(원안이 생년월일 로그인 기준으로 쓰였음).
# [중요] 261022 팀 결정으로 로그인이 생년월일 대신 전화번호+PIN이 됐다. JSON의 utterances_text
# (예: S01 "생년월일·PIN 확인", S04 "1952-02-14 / 4826 입력")는 그 변경 전 기준으로 쓰여 있어서
# 실제로는 "전화번호 / PIN"으로 받아야 한다 — 데이터 담당자에게 알려야 할 부분(할 일로 남김).
TEST_PHONES = {"g4_a": "01090010001", "g4_b": "01090010002", "g4_requester": "01090010003"}

ADMIN_LOGIN = {
    "g4_head": ("da013_villagehead", "Da013Test!1", "VILLAGE_HEAD"),
    "g4_mart_admin": ("da013_martstaff", "Da013Test!2", "MART_STAFF"),
    "g4_localgov": ("da013_localgov", "Da013Test!3", "LOCAL_GOV"),
}


async def reset_base(s):
    """fixtures(공통 부분)를 지우고 다시 넣는다. g4_* 로 시작하는 이 시험 전용 행만 건드린다."""
    # 자식 → 부모 순서로 지운다 (FK)
    # [백엔드 추가] 261029 — member·kiosk_device·kiosk_session·admin_account·notice를 참조하는
    # 기록들. 시험 중 로그인·열람 등으로 생긴 행이 있으면 그걸 지우기 전엔 부모를 못 지워서
    # FK 에러가 났다(처음엔 kiosk_session만 빠뜨렸다가, 고치고 나니 identity_attempt가 또 걸림 —
    # 이번엔 member.member_id·admin_account.account_id·kiosk_session.session_id를 참조하는
    # 모든 테이블을 한 번에 정리한다).
    # [백엔드 추가] 261104 — 실제 API 호출(BE-064 연결실행 등)로 g4_a·g4_b·g4_requester가 아닌
    # member가 이 마을에 더 생길 수 있다(예: 박순자 임시 시험 계정). 고정 로직 id 3개만 보면
    # 그 orphan member 때문에 village 삭제가 막히므로, village_id 전체로 넓혀서 찾는다.
    member_ids = select(Member.member_id).where(Member.village_id == VILLAGE_ID)
    admin_ids = [uid(lid) for lid in ADMIN_LOGIN]
    notice_ids = [uid("g4_n1"), uid("g4_n2"), uid("g4_n3")]
    # [백엔드 추가] 261104 — 실제 API 호출(BE-064 연결실행 등)로 이 마을에 DEVICE_ID와 다른
    # kiosk_device가 더 생길 수 있다(REVOKED 상태로 남아도 FK는 그대로 걸림). DEVICE_ID 하나만
    # 보면 그 잔여 device 때문에 village 삭제가 막히므로, village_id 전체로 넓혀서 찾는다.
    device_ids = select(KioskDevice.device_id).where(KioskDevice.village_id == VILLAGE_ID)
    session_ids = select(KioskSession.session_id).where(KioskSession.device_id.in_(device_ids))

    await s.execute(delete(IdentityAttempt).where(
        IdentityAttempt.device_id.in_(device_ids)
        | IdentityAttempt.member_id.in_(member_ids)
        | IdentityAttempt.session_id.in_(session_ids)))
    await s.execute(delete(DeviceMemberLock).where(
        DeviceMemberLock.device_id.in_(device_ids) | DeviceMemberLock.member_id.in_(member_ids)))
    await s.execute(delete(InfoChangeRequest).where(
        InfoChangeRequest.member_id.in_(member_ids)
        | InfoChangeRequest.proxy_account_id.in_(admin_ids)
        | InfoChangeRequest.processed_by_account_id.in_(admin_ids)))
    await s.execute(delete(MemberFeedback).where(
        MemberFeedback.member_id.in_(member_ids)
        | MemberFeedback.processed_by_account_id.in_(admin_ids)))
    await s.execute(delete(Consent).where(Consent.member_id.in_(member_ids)))
    await s.execute(delete(WelfareInterest).where(WelfareInterest.member_id.in_(member_ids)))
    await s.execute(delete(MemberCategoryValue).where(MemberCategoryValue.member_id.in_(member_ids)))
    await s.execute(delete(SttTranscript).where(SttTranscript.session_id.in_(session_ids)))
    await s.execute(delete(NoticeQna).where(NoticeQna.notice_id.in_(notice_ids)))
    await s.execute(delete(NoticeEvent).where(
        NoticeEvent.notice_id.in_(notice_ids) | NoticeEvent.session_id.in_(session_ids)))
    await s.execute(delete(AuditLog).where(
        AuditLog.session_id.in_(session_ids)
        | AuditLog.member_id.in_(member_ids)
        | AuditLog.account_id.in_(admin_ids)))
    await s.execute(delete(KioskSession).where(KioskSession.device_id.in_(device_ids)))

    await s.execute(delete(MarketRequestItem).where(MarketRequestItem.request_id.like("g4_%")))
    await s.execute(delete(MarketRequest).where(MarketRequest.request_id.like("g4_%")))
    await s.execute(delete(MarketCartItem).where(MarketCartItem.cart_id.like("g4_%")))
    await s.execute(delete(MarketCart).where(MarketCart.cart_id.like("g4_%")))
    await s.execute(delete(HelpApplication).where(HelpApplication.help_request_id.like("g4_%")))
    await s.execute(delete(HelpRequest).where(HelpRequest.help_request_id.like("g4_%")))
    await s.execute(delete(MarketVisit).where(MarketVisit.visit_id.like("g4_%")))
    await s.execute(delete(MarketProduct).where(MarketProduct.product_id.like("g4_%")))
    # [백엔드 수정] 261111 — Front 지적(공지 목록이 텅 빔): 전에는 village_id로만 걸러서
    # 이 마을에 연결된 "모든" 공지(실제 영암군 공지 181건 포함)의 연결까지 같이 지웠다.
    # DA013 자기 공지(notice_ids) 3건만 지우도록 좁힌다.
    await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id.in_(notice_ids)))
    await s.execute(delete(NoticeVersion).where(
        NoticeVersion.notice_id.in_([uid("g4_n1"), uid("g4_n2"), uid("g4_n3")])))
    await s.execute(delete(Notice).where(
        Notice.notice_id.in_([uid("g4_n1"), uid("g4_n2"), uid("g4_n3")])))
    await s.execute(delete(AccountVillage).where(AccountVillage.village_id == VILLAGE_ID))
    await s.execute(delete(AdminAccount).where(AdminAccount.login_id.like("da013_%")))
    await s.execute(delete(Member).where(Member.village_id == VILLAGE_ID))
    await s.execute(delete(KioskDevice).where(KioskDevice.village_id == VILLAGE_ID))
    # [백엔드 수정] 261111 — village 자체는 더 이상 지우지 않는다(바로 아래 참고).
    await s.commit()


async def load_base(s):
    # 마을
    # [백엔드 수정] 261111 — village를 지우고 다시 만들면 NoticeTargetVillage의 FK 때문에
    # 이 마을에 연결된 다른 공지(영암군 실공지 181건 등)의 연결까지 지워야만 했다.
    # 있으면 그대로 두고(이름 등 내용은 고정값이라 매번 같음), 없을 때만 새로 만든다.
    if (await s.execute(select(Village).where(Village.village_id == VILLAGE_ID))).scalar_one_or_none() is None:
        s.add(Village(village_id=VILLAGE_ID, village_name="[가상] 누리마을",
                      sigungu_code="99999", eupmyeon_code="99999", is_virtual=True))
    await s.flush()  # Member·AdminAccount·KioskDevice가 FK로 가리키기 전에 먼저 반영
    s.add(KioskDevice(device_id=DEVICE_ID, village_id=VILLAGE_ID,
                      device_key_hash=hash_device_key(KIOSK_KEY), device_status="ACTIVE"))

    # 주민 3명(g4_a, g4_b, g4_requester) — role_label: resident
    residents = [
        ("g4_a", "[가상] 주민가", date(1952, 2, 14), "4826"),
        ("g4_b", "[가상] 주민나", date(1957, 6, 20), "5937"),
        ("g4_requester", "[가상] 모집자", date(1961, 4, 12), "6048"),
    ]
    for logical_id, name, birth, pin in residents:
        s.add(Member(member_id=uid(logical_id), village_id=VILLAGE_ID, name=encrypt_text(name),
                     birth_date=birth, registration_status="REGISTERED",
                     pin_hash=hash_secret(pin), phone=encrypt_text(TEST_PHONES[logical_id])))

    # 관리자 3명 — 이장/마트담당/지자체담당
    for logical_id, (login_id, password, role) in ADMIN_LOGIN.items():
        account_id = uid(logical_id)
        s.add(AdminAccount(account_id=account_id, login_id=login_id,
                           password_hash=hash_secret(password), role=role,
                           region_code="99999" if role == "LOCAL_GOV" else None,
                           display_name={"g4_head": "[가상] 이장", "g4_mart_admin": "[가상] 마트담당",
                                        "g4_localgov": "[가상] 지자체담당"}[logical_id],
                           mart_id=MART_ID if role == "MART_STAFF" else None))
        await s.flush()  # AccountVillage가 FK로 가리키기 전에 먼저 반영
        if role in ("VILLAGE_HEAD", "MART_STAFF"):
            s.add(AccountVillage(account_id=account_id, village_id=VILLAGE_ID))
            await s.flush()

    # 공지 3건
    notices = [
        ("g4_n1", "[합성시험] 건강체조 교실", "2026-10-29", "누리마을회관", "2026-10-28",
         "편한 옷과 물", "건강체조 교실은 10월 29일 오전 10시부터 11시까지 [가상] 누리마을회관에서 "
         "열립니다. 편한 옷과 물을 준비하세요. 참가비는 무료이며 신청은 10월 28일 오후 6시까지 "
         "마을회관 시험 접수대에서 받습니다."),
        ("g4_n2", "[합성시험] 안전교육", "2026-10-30", "누리배움터", "2026-10-29",
         "안경이 필요한 분은 안경", "안전교육은 10월 30일 오후 2시부터 3시까지 [가상] 누리배움터에서 "
         "열립니다. 참가비는 무료이며 안경이 필요한 분은 안경을 가져오세요. 신청은 10월 29일 "
         "오후 6시까지 시험 접수대에서 받습니다."),
        ("g4_n3", "[합성시험] 마을 걷기", "2026-10-31", "누리쉼터", "2026-10-30",
         "운동화와 물", "마을 걷기는 10월 31일 오전 9시부터 10시까지 진행합니다. [가상] 누리쉼터에서 "
         "모이며 운동화와 물을 준비하세요. 참가비는 무료이며 신청은 10월 30일 오후 6시까지 "
         "시험 접수대에서 받습니다."),
    ]
    # [백엔드 수정] 261027 — S07은 "공개 공지 3건 목록, n1이 첫 번째"를 기대한다. 목록은
    # publish_start가 최신인 순으로 보여주므로(app/api/notice.py _village_notices) 세 공지를
    # 같은 시각으로 넣으면 n1이 첫 번째라는 보장이 없다. n1을 가장 최근으로, n3을 가장 먼저
    # 게시된 것으로 1분씩 벌려서 순서를 확정한다.
    base_published = datetime(2026, 10, 25, 9, 0, tzinfo=KST)
    for i, (logical_id, title, event_date, place, deadline, prep, body) in enumerate(notices):
        published = base_published + timedelta(minutes=len(notices) - 1 - i)
        notice_id = uid(logical_id)
        s.add(Notice(notice_id=notice_id, provider_org="[가상] 누리마을(시험)",
                     status="PUBLISHED", source_type="LOCAL_GOV"))
        await s.flush()  # NoticeVersion·NoticeTargetVillage가 FK로 가리키기 전에 먼저 반영
        s.add(NoticeVersion(notice_version_id=uuid.uuid4(), notice_id=notice_id, version_no=1,
                            category_code="NOTICE", title=title, original_text=body,
                            publish_start=published, as_of=published, event_date=event_date,
                            event_place=place, application_deadline=deadline, preparation=prep,
                            cost="무료"))
        s.add(NoticeTargetVillage(notice_id=notice_id, village_id=VILLAGE_ID))
        await s.flush()

    # 품앗이 모집 4건 — [백엔드 수정] 261112 Front 재요청(v4 🟡9): 시작·끝 시간(h1·h2는 넣고, h3는
    # 옛 글처럼 비워 둠) + 자정 넘기는 밤 일 예시 1건(h4, 양계장 23:00~04:00 → EVENING)
    requests = [
        ("g4_h1", "회관 텃밭 정리", "2026-10-29", "MORNING", "오전", "08:00", "11:00",
         "회관 텃밭", "2026-10-28", 3, 0, "RECRUITING", "모집중"),
        ("g4_h2", "창고 정돈", "2026-10-30", "AFTERNOON", "오후", "13:00", "16:00",
         "공동창고", "2026-10-29", 1, 1, "FULL", "정원완료"),
        ("g4_h3", "쉼터 청소", "2026-10-31", "MORNING", "오전", None, None,
         "누리쉼터", "2026-10-30", 2, 0, "CANCELLED", "취소됨"),
        ("g4_h4", "양계장 야간 관리", "2026-11-01", "EVENING", "저녁", "23:00", "04:00",
         "양계장", "2026-10-31", 1, 0, "RECRUITING", "모집중"),
    ]
    for (hid, task, work_date, slot_code, slot_label, start_s, end_s,
         place, deadline, cap, applied, status, label) in requests:
        s.add(HelpRequest(
            help_request_id=hid, request_version=1, work_date=date.fromisoformat(work_date),
            time_slot_code=slot_code, time_slot_label=slot_label,
            start_time=time.fromisoformat(start_s) if start_s else None,
            end_time=time.fromisoformat(end_s) if end_s else None,
            place=place,
            task=f"[합성시험] {task}", task_type="ETC", headcount=cap, applied_count=applied,
            request_status_code=status, request_status_label=label,
            apply_deadline_at=datetime.fromisoformat(deadline).replace(hour=18, tzinfo=KST),
            requester_member_id=str(uid("g4_requester")), village_id=str(VILLAGE_ID)))
    await s.flush()  # HelpApplication이 FK로 가리키기 전에 먼저 반영

    # 공통 시드 지원: B가 h2(정원완료)에 지원된 상태
    s.add(HelpApplication(application_id="g4_app_b", help_request_id="g4_h2",
                          applicant_member_id=str(uid("g4_b")), applied_request_version=1,
                          application_status="CONFIRMED",  # 외부 노출명 APPLIED
                          applied_at=datetime(2026, 10, 26, 9, 0, tzinfo=KST),
                          updated_at=datetime(2026, 10, 26, 9, 0, tzinfo=KST)))

    # 장터 상품 5종 — 가격은 운영·시연 목데이터(scripts/seed_market.py)의 같은 품목과 맞춤
    # [백엔드 수정] 261111 — Front 요청: 품목·가격 기준이 환경마다 다르면 혼란스러우니 통일
    # [AI 수정] 261113 규격 칸을 운영 데이터(MOCK_MARKET_PRODUCT_LIST.json)와 같은 뜻으로 나눈다.
    #   spec_capacity = 용량(1L·300g), spec_package = 수량 단위(팩·판), spec_count = 포장 안 개수(30구·1개)
    #   전엔 spec_package 에 "1000mL 1팩" 전체가 들어가 AI 가 단위로 붙여 「우유 61000mL 1팩」으로 읽었다
    products = [
        # (상품 ID, 이름, 용량, 수량 단위, 포장 안 개수, 가격)
        ("g4_p016", "두루마리 휴지", None, "묶음", "30롤", 20000),
        ("g4_p001", "계란", None, "판", "15구", 8500),  # [백엔드 수정] 261123 운영·시연 데이터(15구)와 맞춤 — AI 보고(10구/15구 소리·화면 불일치)
        ("g4_p002", "두부", "300g", "모", "1개", 2000),
        ("g4_p003", "우유", "1L", "팩", "1개", 3000),
        ("g4_p004", "신라면", None, "봉", "1개", 4500),
    ]
    for pid, name, capacity, unit, count, price in products:
        s.add(MarketProduct(product_id=pid, mart_id=MART_ID, product_name=name,
                            spec_capacity=capacity, spec_package=unit, spec_count=count,
                            price_hint=price, is_active=True, is_virtual=True))

    # 방문 일정 2건 — 열린 회차(11/2)·마감된 회차(10/29, S14·S15용)
    s.add(MarketVisit(visit_id="g4_visit_open", mart_id=MART_ID, mart_name="[가상] 누리마트",
                      village_id=str(VILLAGE_ID), visit_date=date(2026, 11, 2),
                      order_deadline_at=datetime(2026, 10, 30, 18, 0, tzinfo=KST),
                      visit_status="OPEN", created_at=datetime.now(timezone.utc)))
    s.add(MarketVisit(visit_id="g4_visit_reply", mart_id=MART_ID, mart_name="[가상] 누리마트",
                      village_id=str(VILLAGE_ID), visit_date=date(2026, 10, 29),
                      order_deadline_at=datetime(2026, 10, 26, 18, 0, tzinfo=KST),
                      visit_status="CLOSED", created_at=datetime.now(timezone.utc)))

    await s.commit()


async def load_case_s11(s):
    """S11: A가 h1에 이미 지원한 상태(권한 없는 관리자의 상태 변경 시도 시험용)."""
    await s.execute(delete(HelpApplication).where(HelpApplication.application_id == "g4_app_a"))
    s.add(HelpApplication(application_id="g4_app_a", help_request_id="g4_h1",
                          applicant_member_id=str(uid("g4_a")), applied_request_version=1,
                          application_status="CONFIRMED",
                          applied_at=datetime(2026, 10, 26, 10, 0, tzinfo=KST),
                          updated_at=datetime(2026, 10, 26, 10, 0, tzinfo=KST)))
    await s.execute(
        HelpRequest.__table__.update().where(HelpRequest.help_request_id == "g4_h1")
        .values(applied_count=1))
    await s.commit()
    print("S11 추가: g4_app_a(A -> h1, CONFIRMED/APPLIED), h1 applied_count=1")


async def load_case_s13(s):
    """S13: A의 열린 회차 장바구니에 휴지 3묶음(제출 전)."""
    await s.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == "g4_cart"))
    await s.execute(delete(MarketCart).where(MarketCart.cart_id == "g4_cart"))
    now = datetime.now(timezone.utc)
    s.add(MarketCart(cart_id="g4_cart", member_id=str(uid("g4_a")), visit_id="g4_visit_open",
                     expires_at=datetime(2026, 10, 30, 18, 0, tzinfo=KST),
                     created_at=now, updated_at=now))
    await s.flush()  # MarketCartItem이 FK로 가리키기 전에 먼저 반영
    s.add(MarketCartItem(cart_item_id="g4_cart_item_1", cart_id="g4_cart", product_id="g4_p016",
                         quantity=3, unit_note="묶음", added_at=now))
    await s.commit()
    print("S13 추가: g4_cart(A, 열린 회차, 휴지 3묶음, 미제출)")


async def load_case_s14_s15(s):
    """S14·S15: 마감된 회차에 이미 접수(SENT)된 A의 주문 1건."""
    await s.execute(delete(MarketRequestItem).where(MarketRequestItem.request_id == "g4_order_a"))
    await s.execute(delete(MarketRequest).where(MarketRequest.request_id == "g4_order_a"))
    await s.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == "g4_cart_sent"))
    await s.execute(delete(MarketCart).where(MarketCart.cart_id == "g4_cart_sent"))
    now = datetime.now(timezone.utc)
    s.add(MarketCart(cart_id="g4_cart_sent", member_id=str(uid("g4_a")), visit_id="g4_visit_reply",
                     expires_at=datetime(2026, 10, 26, 18, 0, tzinfo=KST),
                     submitted_request_id="g4_order_a", created_at=now, updated_at=now))
    await s.flush()  # MarketRequest.cart_id가 가리키는 행이 먼저 있어야 함
    s.add(MarketRequest(request_id="g4_order_a", member_id=str(uid("g4_a")),
                        visit_id="g4_visit_reply", cart_id="g4_cart_sent",
                        request_status="SUBMITTED",
                        submitted_at=datetime(2026, 10, 26, 18, 0, tzinfo=KST)))
    await s.flush()  # MarketRequestItem이 FK로 가리키기 전에 먼저 반영
    # [백엔드 수정] 261111 — 정상 주문처럼 주문 시점 단가(unit_price_hint)를 남긴다(T009~013과 동일 이유).
    s.add(MarketRequestItem(request_item_id="g4_order_item_a", request_id="g4_order_a",
                            product_id="g4_p016", product_name="두루마리 휴지", quantity=3,
                            unit_note="묶음", unit_price_hint=20000, item_status="SENT", item_version=1))
    await s.commit()
    print("S14/S15 추가: g4_order_a(A, 마감 회차, 휴지 3묶음, SENT)")


# [백엔드 추가] 261104 — Data 요청(BE-T-009~011, BE-T-013): 실제 시험 시점 기준 마감이
# 안 지난 OPEN 방문 + 상품 가격 + 처리할 시험 주문 품목(기존 DN-007 READY 품목과는 분리).
async def load_case_be_t009_013(s):
    """BE-T-009~011: 마감 2026-11-11 18:00인 OPEN 방문 + 우유(g4_p003) 가격 확인.
    BE-T-013: da013_martstaff(MART_STAFF, mart_id=MART-001)가 처리할 SENT 상태 시험 주문 1건.
    g4_a·g4_b(기존 합성 주민)로 정상 주문·수량 0·1·2·같은 cart_id 재제출을 바로 시험할 수 있다."""
    await s.execute(delete(MarketRequestItem).where(MarketRequestItem.request_id == "g4_order_t013"))
    await s.execute(delete(MarketRequest).where(MarketRequest.request_id == "g4_order_t013"))
    await s.execute(delete(MarketCartItem).where(MarketCartItem.cart_id == "g4_cart_t013"))
    await s.execute(delete(MarketCart).where(MarketCart.cart_id == "g4_cart_t013"))
    await s.execute(delete(MarketVisit).where(MarketVisit.visit_id == "g4_visit_1111"))

    s.add(MarketVisit(visit_id="g4_visit_1111", mart_id=MART_ID, mart_name="[가상] 누리마트",
                      village_id=str(VILLAGE_ID), visit_date=date(2026, 11, 11),
                      order_deadline_at=datetime(2026, 11, 11, 18, 0, tzinfo=KST),
                      visit_status="OPEN", created_at=datetime.now(timezone.utc)))
    await s.flush()

    now = datetime.now(timezone.utc)
    s.add(MarketCart(cart_id="g4_cart_t013", member_id=str(uid("g4_b")), visit_id="g4_visit_1111",
                     expires_at=datetime(2026, 11, 11, 18, 0, tzinfo=KST),
                     submitted_request_id="g4_order_t013", created_at=now, updated_at=now))
    await s.flush()  # MarketRequest.cart_id가 가리키는 행이 먼저 있어야 함
    s.add(MarketRequest(request_id="g4_order_t013", member_id=str(uid("g4_b")),
                        visit_id="g4_visit_1111", cart_id="g4_cart_t013",
                        request_status="SUBMITTED", submitted_at=now))
    await s.flush()  # MarketRequestItem이 FK로 가리키기 전에 먼저 반영
    # [백엔드 수정] 261111 — 시드로 직접 넣는 주문도 정상 주문(app/api/market_request.py:265)처럼
    # 주문 시점 단가를 unit_price_hint에 그대로 남긴다. 이걸 빠뜨리면 상품 목록 가격(price_hint)과
    # 신청내역 가격(unit_price_hint)이 어긋나 보이는 문제가 재발한다(FE-F51에서 실제로 발생).
    s.add(MarketRequestItem(request_item_id="g4_order_item_t013", request_id="g4_order_t013",
                            product_id="g4_p003", product_name="우유", quantity=2,
                            unit_note="팩", unit_price_hint=3000, item_status="SENT", item_version=1))
    await s.commit()
    print("T009~013 추가: g4_visit_1111(OPEN, 마감 2026-11-11 18:00), g4_p003(우유) price_hint=3000, "
          "g4_order_t013(주민나, 우유 2팩 @3000, SENT — da013_martstaff로 처리 시험, DN-007과 분리)")


CASE_LOADERS = {"S11": load_case_s11, "S13": load_case_s13, "S14": load_case_s14_s15,
                "S15": load_case_s14_s15, "T009": load_case_be_t009_013,
                "T010": load_case_be_t009_013, "T011": load_case_be_t009_013,
                "T013": load_case_be_t009_013}


async def main(cases: list[str]) -> None:
    async with SessionLocal() as s:
        await reset_base(s)
        await load_base(s)
        print(f"기본 fixtures 적재 완료 (마을 1 · 단말 1 · 주민 3 · 관리자 3 · 공지 3 · 품앗이 4 · "
              f"상품 5 · 방문 2 · 공통 지원 1건)")
        print(f"  X-Kiosk-Key: {KIOSK_KEY}")
        print(f"  주민 로그인: 전화번호/PIN — 주민가 {TEST_PHONES['g4_a']}/4826, "
              f"주민나 {TEST_PHONES['g4_b']}/5937, 모집자 {TEST_PHONES['g4_requester']}/6048")
        for logical_id, (login_id, password, role) in ADMIN_LOGIN.items():
            print(f"  관리자 로그인({role}): {login_id} / {password}")

        done: set = set()
        for c in cases:
            loader = CASE_LOADERS.get(c)
            if loader is None:
                print(f"  (알 수 없는 --case {c}, 건너뜀 — 쓸 수 있는 값: {sorted(CASE_LOADERS)})")
                continue
            if loader in done:
                continue
            await loader(s)
            done.add(loader)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", action="append", default=[],
                        help="S11 | S13 | S14 | S15 | T009 | T010 | T011 | T013 (여러 번 줄 수 있음)")
    args = parser.parse_args()
    asyncio.run(main(args.case))
