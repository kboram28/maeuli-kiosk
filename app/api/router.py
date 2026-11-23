from fastapi import APIRouter

from app.api import account_admin, dev_ai_turns, dev_mic_test, dev_perf, device_admin, pumasi_manage, drafts, welfare, admin, ai, auth, equipment, idle, keyword_terms, logs, market, market_admin, market_request, member_admin, member_registration, member_requests, my_page, notice, pumasi, pumasi_apply, stt, tts

# [백엔드 연동 추가]
# 품앗이 API 라우터 등록
api_router = APIRouter(prefix="/api")

api_router.include_router(auth.router)
api_router.include_router(idle.router)
api_router.include_router(notice.router)
api_router.include_router(ai.router)
api_router.include_router(pumasi.router)
api_router.include_router(pumasi_apply.router)
api_router.include_router(market.router)
api_router.include_router(market_admin.router)
api_router.include_router(market_request.router)
api_router.include_router(tts.router)
api_router.include_router(stt.router)  # [백엔드 추가]
api_router.include_router(dev_mic_test.router)  # [백엔드 추가] 개발용 마이크 테스트 페이지
api_router.include_router(dev_ai_turns.router)  # [AI 추가] 261021 개발용 대화 기록 보기
api_router.include_router(dev_perf.router)  # [AI 추가] 261027 AI-029 CPU/GPU 처리시간 계측 (실험 후 제거)
api_router.include_router(admin.router)
api_router.include_router(welfare.router)
api_router.include_router(drafts.router)
api_router.include_router(pumasi_manage.router)
api_router.include_router(equipment.router)  # [백엔드 추가] 261012 — 농기계(PRD MA-FR-208)
api_router.include_router(my_page.router)  # [백엔드 추가] 261013 — 내 신청 현황 한눈에 보기
api_router.include_router(member_admin.router)  # [백엔드 추가] 261013 — 회원 등록·관리(API-MBR-01·02·03·05)
api_router.include_router(device_admin.router)  # [백엔드 추가] 261030 — 단말 얼굴 잠금 조회·수동 해제
api_router.include_router(member_registration.router)  # [백엔드 추가] 261020 — 키오스크 셀프 회원 등록
api_router.include_router(member_requests.router)  # [백엔드 추가] 261014 — 정보 수정 요청·이용 후기·건의(API-MBR-07, API-HLP-09)
api_router.include_router(account_admin.router)  # [백엔드 추가] 261102 — 계정·권한 관리(제작자 전용)
api_router.include_router(logs.router)  # [백엔드 추가] 261106 — 프론트 로그 수집(POST /api/logs)
api_router.include_router(keyword_terms.router)  # [백엔드 추가] 261123 — AI 키워드 사전 조회(GET /api/keyword-terms)
