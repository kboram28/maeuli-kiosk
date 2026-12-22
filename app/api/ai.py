import logging  # [AI 추가] 261006
import re
import time  # [AI 추가] 261006

import requests
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.ai.keywords import extract_keywords  # [AI 추가] 261028 키워드 확인 창
from app.ai.local_trace import LocalTrace  # [AI 추가] 261012
from app.ai.perf_log import log_chat_turn  # [AI 추가] 261027 AI-029 처리시간 계측
from app.ai.runtime import chat_once, reset_flow_after_error  # [AI 수정] 261027
from app.ai.turn_log import write_turn  # [AI 추가] 261021
from app.ai.services.backend_client import (
    BackendUserError,
    current_kiosk_key,
    current_session_token,
)
from app.ai.services.notice_service import NOTICE_DETAIL_SCREENS, WELFARE_DETAIL_SCREENS  # [AI 추가] 261116 상세 화면에서 같은 대상 질문이면 화면 그대로
from app.api.tts import TtsOut, get_speech
from app.core.config import settings  # [AI 추가] 261012
from app.core.errors import AppError, session_invalid
from app.core.kiosk import (
    authorization_scheme,
    get_session_by_token,
    is_member,
    require_valid_session,  # [백엔드 추가] 261028 FE 회신: /keywords도 /stt처럼 세션 확인
    x_kiosk_key_scheme,
)
from app.core.redis_client import redis_client  # [백엔드 추가] 261222 — 보안 점검 C: 단말별 호출 제한

# [백엔드 추가] 261222 — 보안 점검 C: 단말 키가 프론트 번들에 공개돼 있어 누구나 세션을 만들 수 있으므로,
# 단말 하나가 1분에 부를 수 있는 /ai/chat 횟수를 막아 OpenAI 요금이 한없이 나가지 않게 한다.
# 사람이 말로 주고받는 속도(몇 초에 한 번)로는 닿지 않는 값이다.
AI_CHAT_PER_DEVICE_PER_MINUTE = 30


async def _check_chat_rate(device_id: str) -> None:
    key = f"ai_chat_rate:{device_id}:{int(time.time() // 60)}"
    n = await redis_client.incr(key)
    if n == 1:
        await redis_client.expire(key, 120)
    if n > AI_CHAT_PER_DEVICE_PER_MINUTE:
        raise AppError("RATE_LIMITED", 429, "단말의 AI 대화 요청이 너무 잦음", "retry",
                       ["잠시 뒤에 다시 말씀해 주세요."])


router = APIRouter(
    prefix="/ai",
    tags=["ai"],
)

# [AI 추가] 261105
SOURCE = "app/api/ai.py"  # 시작할 때 docker 로그에 어느 파일이 적용됐는지 찍는다

# [AI 추가] 261006 — /ai/chat 단계별 소요 시간 로그. 앱에 로깅 설정이 없어 일반 logger 의 INFO 는 출력되지 않으므로
# uvicorn 이 INFO 로 출력해 주는 "uvicorn.error" 로거를 빌려 쓴다 (이름과 달리 에러 전용이 아님).
timing_logger = logging.getLogger("uvicorn.error")


# [백엔드 추가] 260930 — 긴 응답을 한 번에 음성 합성하면 너무 오래 걸리거나(수십 초 이상)
# 글자 수 제한에 걸려 아예 실패할 수 있어서, 문장 단위로 미리 쪼개 둔다.
# 줄바꿈을 기준으로 먼저 나눈다 — "1. [마을이장] ..." 같은 번호 매긴 줄은 그 자체로 한 덩어리라야
# 자연스럽다(번호의 마침표에서까지 쪼개면 "1." 만 따로 어색하게 끊겨 읽힌다). 한 줄이 그래도 너무
# 길면(문단형 답변) 그 줄만 문장 단위로 더 쪼갠다.
def _split_sentences(text: str, limit: int = 30, max_len: int = 200) -> list[str]:
    if not text:
        return []
    lines = [line.strip() for line in text.strip().split("\n") if line.strip()]
    result = []
    for line in lines:
        if len(line) <= max_len:
            result.append(line)
        else:
            parts = re.split(r"(?<=[.!?。])\s+", line)
            result.extend(p.strip() for p in parts if p.strip())
    return result[:limit]


# [백엔드 추가] STT 없이 텍스트로 시연할 때(조종 창 → 키오스크 창) 화면도 함께 넘어가 보이도록,
# 그래프 내부 action(app/ai/nodes/*.py 의 "action": "..." 값)을 화면 코드(frontend/src/flowRoutes.js)로 옮겨 준다. 
# 중간 입력 단계(예: 장바구니 담는 중, 모집 정보 입력 중)는 그 화면이 필요로 하는 값을 이 대화가 갖고 있지 않아서 뺐다
#  — 목록·완료처럼 그 화면이 자기 데이터를 스스로 다시 불러오는 화면만 넣는다.
# 화면표에 없는 코드가 오면 프론트가 무시하면 된다.
ACTION_SCREEN_MAP = {  # 요약: 어떤 action 일 때 어느 화면으로 이동해야 하는지 정의하기
    # 본인 확인(로그인). [백엔드 수정] 260929 — 모델이 실제로 내려주는 값(OPEN_IDENTITY)에 맞춤
    # (전에 가칭으로 적어 둔 OPEN_IDENTITY_VERIFY가 아니라 OPEN_IDENTITY였음).
    "OPEN_IDENTITY": "A-02",
    # [백엔드 추가] 261022 — 시연 가입(모델 담당자 요청).
    # 이미 회원인 세션은 모델이 IDENTITY_ALREADY_VERIFIED 를 내려주는데(이 표에 없음), 그러면 화면이 안 바뀌고 안내 문장만 나간다.
    "OPEN_SIGNUP": "A-11",
    # [AI 추가] 261115 — 내 정보(A-09). 세 action 모두 A-09 로 가고, 프론트가 action 을 보고 칸을 연다
    # (OPEN_MY_INFO: 첫 화면 그대로 / OPEN_MY_APPLICATIONS: 내 신청 내역 / OPEN_SAVED_NEWS: 저장한 소식, frontend MyInfoScreen.jsx).
    # 프론트 aiScreenMap 에 A-09 줄 추가 필요.
    "OPEN_MY_INFO": "A-09",
    "OPEN_MY_APPLICATIONS": "A-09",
    "OPEN_SAVED_NEWS": "A-09",
    # [AI 추가] 261117 얼굴 등록 제안(A-04F) 승낙 -> 얼굴 등록 동의(A-07). FACE_ENROLL_NO·UNCLEAR 는 일부러 넣지 않는다 (screen null: NO 는 Front 가 선 멘트로, UNCLEAR 는 카드 그대로)
    "FACE_ENROLL_YES": "A-07",

    # # 공지 # #
    "OPEN_NOTICE_LIST": "C-01",
    "ASK_NOTICE_SELECTION": "C-01",
    # [AI 수정] 261118 공지에서의 일상 대화는 화면 이동 없음 ("COMMUNITY_CHAT": "C-01" 줄 삭제)
    # [백엔드 수정] 260929 — 공지 내용을 실제로 답하는 경우(SHOW_NOTICE_ANSWER)가 화면 이동 목록에 빠져 있어서, 내용은 읽어주는데 화면은 안 넘어가는 문제가 있었음. 
    # 특정 공지의 상세 화면(C-02/C-03)은 notice_id·version_no 를 화면에 같이 넘겨야 정확한데 아직 그 값을 안 실어 보내서, 
    # 일단 공지 목록(C-01)으로라도 넘어가게 해서 "전혀 안 넘어가는" 것보다 낫게 함. 
    # 정확한 상세 화면 이동은 notice_id 노출 작업(할 일로 남김) 이후에 더 정확하게 만들 수 있음.
    "SHOW_NOTICE_ANSWER": "C-01",
    "OPEN_LOCAL_GOV_NOTICE_LIST": "C-06",  # [AI 추가] 261022 지자체 소식
    "OPEN_VILLAGE_HEAD_NOTICE_LIST": "C-07",  # [AI 추가] 261022 마을이장 공지
    "OPEN_WELFARE_NOTICE_LIST": "W-01",  # [AI 추가] 261022 복지 소식
    # [AI 추가] 261116 키워드 검색 결과(searched_ids)가 있으면 이 표 대신 검색 결과 화면으로 보낸다: 공지 C-08 · 복지 W-03 (아래 screen 정하는 곳)
    # [AI 추가] 261116 WELFARE_NOT_IN_LIST·NOTICE_NOT_IN_LIST(목록에 없는 번호)는 일부러 넣지 않는다 -> screen null, 화면은 보던 목록(W-03·C-08 등)에서 빠져나가지 않도록
    # [AI 추가] 261116 ITEM_NOT_IN_LIST(통합 검색 결과에서 목록에 없는 번호, 공지·복지 공용)도 같은 이유로 넣지 않는다
    # [AI 추가] 261125 NOTICE_UNCLEAR(「내가 말 안 했어」처럼 잘못 들어온 말에 「제가 잘못 알아들었나 봐요」로 다시 묻기)도 넣지 않는다 -> 보던 화면 그대로
    #   전에는 ASK_NOTICE_SELECTION(-> C-01)으로 보내서 C-02·C-08 을 보다가 마을소식 메뉴로 빠졌다
    # [AI 추가] 261125 NOTICE_NAV_EDGE(공지 상세를 보다가 「이전·다음 공지」가 끝에 닿음 등, 보던 공지가 있는데 답할 공지를 못 정함)도 넣지 않는다 -> C-02 그대로
    # [AI 추가] 261125 SAVE_NEWS(「이 소식 저장할래」 저장 안내)·UNSAVE_NEWS(「저장 취소해줘」)·SAVE_NEWS_NO_TARGET(상세를 보고 있지 않아 무엇을 저장할지 모름)도 넣지 않는다 -> 보던 화면(C-02·W-02 등) 그대로
    "OPEN_NEWS_SEARCH_RESULT": "C-08",  # [AI 추가] 261116 FE-F09 (가)안 통합 검색 결과 (지자체·마을이장·복지). 항목은 searched_items
    "SHOW_WELFARE_ANSWER": "W-02",  # [AI 추가] 261030 번호로 고른 복지 사업 상세. 어느 사업인지는 focus_record_id
    
    # # 품앗이 # #
    # 품앗이 — 모집(등록)
    # [백엔드 추가] 260930 — 
    # "품앗이 모집하고 싶어"라고 말하면 날짜·장소·할 일 등을 순서대로 묻는 PUMASI_REQUEST_COLLECTING 단계로 들어가는데, 이 값이 화면 이동 목록에 없어서 화면이 전혀 안 움직이는 문제가 있었음. 
    # E-02는 모집 등록 흐름의 첫 화면이라 우선 여기로라도 이동시킴.
    # 단, E-02~E-04는 터치로 입력받는 화면이라 지금은 음성으로 이미 답한 내용을 화면에 그대로 보여주지는 못한다(화면이 자기 데이터를 스스로 불러오는 방식이 아니라 터치 입력 상태로 관리됨).
    # 음성 대화 내용을 단계별로 화면에 실시간 반영하려면 모델이 수집 중인 값(pumasi_request_state)을 대화 응답에 함께 실어 보내고, 프론트가 그 값을 받아 화면에 채우는 작업이 추가로 필요함(할 일로 남김).
    "PUMASI_REQUEST_COLLECTING": "E-02",
    "PUMASI_REQUEST_COMPLETED": "E-05",
    
    # 품앗이 — 지원(참여)
    # E-06 지원 가능 목록, E-09 지원 완료.
    # [백엔드 수정] E-09는 "지원 완료" 화면이라(프론트 확인), 아직 완료 전인 목록/선택 단계를 잘못 E-09로 보내던 것을 E-06(목록)으로 바로잡음. 
    # 선택만 하고 아직 확정 전(APPLY_SELECTED)은 이 대화가 화면이 필요로 하는 값(E-07/E-08)을 갖고 있지 않아 화면 이동을 안 한다.
    "PUMASI_HELP_REQUEST_LIST": "E-06",
    "pumasi_apply_selection": "E-06",  # PUMASI_APPLY_LIST -> pumasi_apply_selection
    # [백엔드 추가] 260930 — 비회원이 "지원하고 싶어"라고 하면 "지원은 본인 확인 뒤에, 목록은 볼 수 있어요"라고 말은 하면서 화면은 안 움직이고 있었음. 
    # E-06은 본인 확인 없이도 목록을 스스로 불러오는 화면이라(GET /help-requests가 비회원도 허용), 말한 대로 화면도 보여준다.
    "PUMASI_APPLY_MEMBER_ONLY": "E-06",
    "PUMASI_APPLY_COMPLETED": "E-09",
    # [백엔드 추가] 261008 — 지원할 품앗이를 하나로 정하고 "지원하시겠어요?" 확인 질문을 하는 시점
    # (selected_pumasi 로 어떤 품앗이인지 이미 정해진 상태)에는 상세 화면(E-07)으로 보낼 수 있음.
    # 프론트 요청(frontend_ver2 fa78538)에 맞춰 help_request_id 도 같이 내려준다.
    "pumasi_apply_confirm": "E-08",  # [AI 수정] 261119 E-07 -> E-08
    
    # 품앗이 — 지원 취소(260928). 목록·취소 완료 모두 "내 품앗이"(E-10)에서 그대로 보인다.
    "pumasi_cancel_selection": "E-10",  # PUMASI_CANCEL_LIST -> pumasi_cancel_selection
    "PUMASI_CANCEL_COMPLETED": "E-10",

    # [백엔드 수정] 260929 — 내가 참여 지원한 품앗이 리스트
    # "내가 지원한 품앗이 보여줘"처럼 내 지원 내역만 요청한 경우, 모델이 PUMASI_HELP_REQUEST_LIST(지원 가능 목록, E-06)와 구분되는 값을 새로 내려주게 됨.
    # 응답 내용(내 지원 내역)과 화면(E-10 내 품앗이)이 이제 맞게 됨.
    "PUMASI_MY_APPLICATION_LIST": "E-10",
    
    # [AI 추가] 261115 — 내가 모집 신청한 품앗이 리스트 ("내가 모집한 품앗이 보여줘")
    # 프론트는 이 action 을 보면 내 품앗이(E-10)의 "내가 모집한 일" 탭을 연다 (frontend handleAiResponse.js mineTab() 에 recruit 쪽 한 줄 추가 필요 — FE 회신 261114)
    "PUMASI_MY_REQUEST_LIST": "E-10",
    
    # [AI 추가] 261012 — 품앗이 결과 보고.
    # 프론트는 이 action 을 보면 내 품앗이(E-10)의 "내가 모집한" 탭과 결과 보고 창을 연다(frontend/src/kiosk/ai/aiScreenMap.js HELP_RESULT_ACTIONS). 
    # 보고할 품앗이는 화면에서 고른다.
    "PUMASI_RESULT_REPORT": "E-10",
    
    # # 장터 # #
    "OPEN_MARKET_PRODUCT_LIST": "D-01",
    "OPEN_MARKET_VISIT_LIST": "D-01",
    "OPEN_MARKET_CART": "D-02",
    # [백엔드 추가] 260929 — 상품을 담고 나서 "이대로 주문하시겠어요?" 확인 질문을 할 때(장바구니
    # 내용을 그대로 읽어 주는 시점)도 화면 이동 목록에 빠져 있어서, 장바구니에 담기는 중간 과정이
    # 화면에 안 보이는 문제가 있었음. D-02는 자기 데이터를 스스로 다시 불러오는 화면이라 안전하게 매핑.
    "market_confirm": "D-02",
    "MARKET_REQUEST_SUBMITTED": "D-05",
    "OPEN_MARKET_HISTORY": "D-06",

    # 장터 — 주문 취소(260929). "취소할 물건" 목록도, 방금 취소가 끝난 것도 모두 내 신청내역(D-06)에서
    # 그대로 보인다. 품앗이 지원 취소(pumasi_cancel_selection, PUMASI_COMPLETED → E-10)와 같은 원칙.
    # [백엔드 수정] 260929 — 모델이 주문 취소 목록을 내려줄 때 화면 이동 매핑이 빠져 있어서 내용은 읽어주는데 화면은 그대로였던 문제를 SHOW_NOTICE_ANSWER 건과 같은 방식으로 바로잡음.
    "market_cancel_selection": "D-06",  # MARKET_CANCEL_LIST -> market_cancel_selection
    "MARKET_CANCEL_COMPLETED": "D-06",
    # [백엔드 추가] 261008 — 취소할 물건을 하나로 정하고 "정말 취소할까요?" 확인 질문을 하는 시점도
    # 같은 원칙으로 D-06. market_cancel(방문일·품목·예상금액)을 같이 내려준다(프론트 요청).
    "market_cancel_confirm": "D-06",
    # [AI 추가] 261103 장터 — 주문 수량 변경. 취소와 같은 원칙으로 바꿀 물건 목록·수량 질문·확인 질문·완료 모두 내 신청내역(D-06)
    "market_edit_selection": "D-06",
    "market_edit_quantity": "D-06",
    "market_edit_confirm": "D-06",
    "MARKET_EDIT_COMPLETED": "D-06",
    # [AI 추가] 261115 FE 요청(261109 4번) — 말한 내용과 같은 화면을 보여 준다
    "MARKET_ORDER_KEPT_IN_CART": "D-02",  # 주문 안 하고 장바구니에 둠 -> 장바구니
    "MARKET_CART_EMPTY": "D-01",  # 장바구니 비었음 -> 물건 고르기
    "MARKET_VISIT_CLOSED": "D-01",  # [AI 추가] 261115 FE 요청(261109 2번) 방문 일정 없음·마감으로 못 담음 -> 물건 고르기 (FE 가 「지금은 신청 받는 날이 없어요」 안내 창을 띄운다)
    "MARKET_HISTORY_EMPTY": "D-06",  # 신청내역 없음 -> 신청내역 (「아직 담은 물건이 없어요」)
    "MARKET_CANCEL_MEMBER_ONLY": "A-02",  # 회원만 취소 -> 본인 확인 (OPEN_IDENTITY 와 같은 화면)
    "MARKET_EDIT_MEMBER_ONLY": "A-02",  # 회원만 수정 -> 본인 확인

    # # 종료 # #
    "END_SESSION": "F-03",
}

# [AI 추가] 261116 공지 목록 action (notice.py notice_list_action). 키워드 검색 결과면 C-08 로 보낸다
NOTICE_LIST_ACTIONS = {"OPEN_NOTICE_LIST", "OPEN_LOCAL_GOV_NOTICE_LIST", "OPEN_VILLAGE_HEAD_NOTICE_LIST"}

# [백엔드 추가] 261013 — 명세서 API-SES-02의 next_action(6종: reply/update_draft/
# confirm_draft/call_api/verify_identity/end_confirm)과 지금 쓰는 action(위 그래프
# 상태 이름)을 맞춰 보기 위한 분류표. call_api는 안 쓴다 — 우리 구조는 프론트가 직접
# 다음 API를 호출하는 게 아니라, 모델 그래프가 이미 백엔드 호출까지 끝낸 "결과"를
# 응답에 담아 보내기 때문에(아래 help_request_id 등) target_api 개념 자체가 없다.
# 표에 없는 action은 reply로 본다(기본값) — 대부분 "조회·안내만 하고 끝"이라 맞는다.
ACTION_NEXT_ACTION_MAP = {
    "OPEN_IDENTITY": "verify_identity",
    "MARKET_CANCEL_MEMBER_ONLY": "verify_identity",  # [AI 추가] 261115 FE 요청(261109 4번)
    "MARKET_EDIT_MEMBER_ONLY": "verify_identity",  # [AI 추가] 261115
    "PUMASI_REQUEST_COLLECTING": "update_draft",
    "market_confirm": "confirm_draft",
    "pumasi_request_confirm": "confirm_draft",  # [AI 추가] 261030
    "END_SESSION": "end_confirm",
}

# [AI 추가] 261119 (FE 요청) 응/아니 대답을 위한 action 묶음
# pumasi_apply_conflict_confirm 은 넣지 않는다: 「1. 기존 / 2. 새 품앗이 … 어느 품앗이에 참여하시겠어요?」처럼 둘 중 하나를 고르는 질문이라 「응」으로 답할 수 없다
YES_NO_ACTIONS = {
    "pumasi_apply_confirm",
    "pumasi_request_confirm", "pumasi_cancel_confirm",
    "market_confirm", "market_cancel_confirm", "market_edit_confirm",
    "info_change_confirm", "feedback_confirm",
}


# [AI 추가] 261030 그래프의 진행 단계 이름과 프론트가 아는 이름이 다른 경우. 프론트는 PUMASI_REQUEST_COLLECTED 를 받아야
# 마지막 답까지 초안에 합치고 E-04 로 간다 (frontend/src/kiosk/ai/handleAiResponse.js COLLECT_ACTIONS).
CLIENT_ACTION_ALIAS = {"pumasi_request_confirm": "PUMASI_REQUEST_COLLECTED"}  # PUMASI_REQUEST_COLLECTED -> pumasi_request_confirm 교체 제안

# [AI 추가] 261027 처리 못 한 오류 뒤 안내: "조금 뒤 다시"가 아니라 지금 할 수 있는 행동을 알려 준다
ERROR_RECOVERY_MESSAGES = {
    "pumasi": "품앗이 내용을 정리하다가 문제가 생겼어요. 처음부터 다시 말씀해 주시겠어요?",
    "market": "장터 주문을 처리하다가 문제가 생겼어요. 처음부터 다시 말씀해 주시겠어요?",
    "village_info": "마을 소식을 찾다가 문제가 생겼어요. 다시 한 번 물어봐 주시겠어요?",
}
DEFAULT_RECOVERY_MESSAGE = "말씀하신 내용을 처리하다가 문제가 생겼어요. 다시 한 번 말씀해 주시겠어요?"


def _graph_detail(summary: dict | None, graph_ms: float) -> str:
    """[AI 추가] 261105 graph 시간 안쪽을 docker 로그 한 줄로: Jev(라우팅) · GPT · 나머지(규칙·API·DB·코드) · 가장 오래 걸린 노드.
    LocalTrace(AI_TURN_LOG 또는 PERF_LOG 가 켜져 있을 때)의 실행 기록에서 꺼낸다. 노드 안의 Jev·GPT 는 차례로 실행된다."""
    if not summary:
        return "(세부 없음: LocalTrace 꺼짐) "
    runs = summary["runs"]
    jev = [r for r in runs if r.get("kind") == "jev"]
    gpt = [r for r in runs if r.get("kind") == "gpt"]
    jev_ms = sum(r.get("ms") or 0 for r in jev)
    gpt_ms = sum(r.get("ms") or 0 for r in gpt)
    rest_ms = max(graph_ms - jev_ms - gpt_ms, 0)
    nodes = [r for r in runs if r.get("kind") == "node" and isinstance(r.get("ms"), (int, float))]
    slow = max(nodes, key=lambda r: r["ms"], default=None)
    tokens = f" tok={summary['input_tokens']}/{summary['output_tokens']}" if gpt else ""
    slowest = f" slowest={slow['name']}:{slow['ms'] / 1000:.2f}s" if slow else ""
    return (f"(jev={jev_ms / 1000:.2f}s/{len(jev)}회 gpt={gpt_ms / 1000:.2f}s/{len(gpt)}회{tokens} "
            f"rest={rest_ms / 1000:.2f}s{slowest}) ")


def _next_action(action: str | None) -> str:
    return ACTION_NEXT_ACTION_MAP.get(action, "reply")


# [백엔드 추가] 261014 — 명세서 1.4 intent(7종)와 그래프의 *_intent를 맞춰 보기 위한 표.
# 모델 담당자 확인: 그래프는 7종을 한 번에 안 정하고 두 단계(selected_agent → 각 노드의
# *_intent)로 나눠 정한다. 깔끔하게 대응되는 것만 옮기고, 명세서에 없는 값(PUMASI_LIST·
# PUMASI_CANCEL·PUMASI_RESULT_REPORT·MARKET_CANCEL)과 아직 모델에 없는 값
# (info_change_request·member_feedback)은 억지로 끼워 맞추지 않고 그냥 None으로 둔다.
GRAPH_TO_SPEC_INTENT = {
    "PUMASI_REQUEST": "help_request",
    "PUMASI_APPLY": "help_participation",
    "MARKET_PURCHASE": "market_order",
    "MARKET_REORDER": "market_order",  # [AI 추가] 261105
}


def _spec_intent(selected_agent: str | None, pumasi_intent: str | None, market_intent: str | None, village_intent: str | None) -> str | None:
    if pumasi_intent in GRAPH_TO_SPEC_INTENT:
        return GRAPH_TO_SPEC_INTENT[pumasi_intent]
    if market_intent in GRAPH_TO_SPEC_INTENT:
        return GRAPH_TO_SPEC_INTENT[market_intent]
    if selected_agent == "village_info" and village_intent in ("NOTICE_BROWSE", "NOTICE_QUESTION", "WELFARE_DETAIL", "WELFARE_QUESTION"):  # [AI 수정] 261030 [AI 수정] 261116 복지 상세 질문
        return "info_query"
    if selected_agent == "other":
        return "chat"
    return None


# [AI 추가] 261116 FE-F09 (가)안 통합 검색 — 지자체·마을이장·복지가 섞인 목록의 항목
# type: LOCAL_GOV(지자체 공지) | VILLAGE_HEAD(마을이장 공지) | WELFARE(복지 사업). id: 공지 ID 또는 복지 programId
class SearchedItem(BaseModel):  # 응답 searched_items 의 한 줄. 배열 순서 = 화면 번호(1번부터)
    type: str
    id: str

class VisibleItem(BaseModel):  # 요청 visible_items 의 한 줄. 통합 결과 화면(C-08)의 지금 쪽 항목
    no: int  # 화면에 적힌 전체 번호 (쪽이 바뀌어도 이어진다)
    type: str
    id: str


class AIChatIn(BaseModel):
    # [회원/비회원] member_id 는 무시된다(모델 호환용으로만 남김).
    # 회원 여부와 회원 ID 는 세션 토큰의 본인 확인 상태로만 정한다 (클라이언트가 보낸 값을 믿지 않음).
    member_id: str | int | None = None
    message: str
    # 대화 이름. 안 보내면 세션당 하나의 대화로 이어진다 (프론트가 따로 만들지 않아도 됨)
    thread_id: str | None = None
    # 세션 시작(SES-01)에서 받은 값. Authorization: Bearer 헤더로 보내도 된다.
    session_id: str | None = None
    session_token: str | None = None
    
    # [AI 추가] 261103 이 message 를 낸 /api/stt 응답의 stt_transcript_id. 맞아요로 보낸 문장을 그 인식 결과와 잇는다.
    # 터치·텍스트 입력처럼 음성이 아니면 안 보내도 된다(null).
    stt_transcript_id: str | None = None
    tts: bool = False  # True => 응답 문장을 음성으로 합성해 audio 로 함께 돌려줌

    # [AI 추가] 261029 사용자가 지금 보고 있는 화면. 응답의 screen·focus_record_id 와 짝이다.
    # 터치로 연 화면도 AI가 "이거 읽어줘" 의 대상으로 알게 한다. 무슨 기록인지는 화면 코드를 보고 각 기능이 해석한다
    # (예: screen=C-02 이면 focus_record_id 는 공지 ID). 안 보내면(null) AI는 대화에서 마지막으로 다룬 것을 그대로 쓴다.
    screen: str | None = None  # 화면 코드 (예: "C-02")
    focus_record_id: str | None = None  # 그 화면에 띄운 대상 ID (공지·품앗이·장터 등)
    focus_version_no: int | None = None  # 대상에 버전이 있으면 (공지)

    # [AI 추가] 261110 페이지가 있는 화면에서 현재 페이지에 보이는 항목. "첫 번째 거"를 지금 페이지 기준으로 판단하기 위해서
    # (예: screen=C-06 이면 공지 ID, 장터·품앗이면 그 화면의 항목 ID). 쪽 넘기기 목록이 아니면 안 보낸다(null)
    visible_ids: list[str] | None = None  # 지금 쪽에 실제로 보이는 항목 ID, 화면 위→아래 순서
    page: int | None = None  # 현재 페이지 (0부터 시작. 사람에게 읽어 줄 때만 +1)
    page_count: int | None = None  # 전체 페이지 수
    # [AI 추가] 261116 FE-F09 통합 검색 결과 화면(C-08)에서만 보낸다. visible_ids 와 같은 항목에 전체 번호(no)·종류(type)를 붙인 것
    # 통합 결과에서는 "N번"·"N번째 거"를 모두 화면에 적힌 전체 번호로 센다. 그 밖의 화면은 안 보낸다(null)
    visible_items: list[VisibleItem] | None = None
    # [AI 추가] 261119 FE 회신 — F-02 [나가기]로 공동구매(D-01~D-04)를 버린 뒤 첫 요청에 한 번 true. 두 번 와도 비우기만 한다
    market_cart_cleared: bool = False

    # [AI 추가] 261012
    # LangSmith 없이 시나리오 결과에서 확인하기 위한 개발용. 서버 설정 ai_debug_trace=false 면 무시한다.
    debug_trace: bool = False  # True => 이 턴의 실행 기록(노드·분기·Jev·GPT·토큰·시간)을 debug_trace 로 함께 돌려줌.


# [백엔드 추가] 260930 — 프론트가 품앗이 모집 입력 화면(E-02/E-03)에 음성으로 이미 답한 내용을
# 실시간으로 채워 보여주려고 만든 필드(frontend/src/demo/helpDraftFromAi.js). 모델 내부 상태의
# time_slot은 {code,label} 객체인데 프론트는 문자열 코드(예: "MORNING")를 기대하므로 code만 뽑아 보낸다.
def _pumasi_draft(raw: dict | None) -> dict | None:
    if not raw:
        return None
    draft = {
        "task": raw.get("task"),
        "work_date": raw.get("work_date"),
        "time_slot": (raw.get("time_slot") or {}).get("code"),  # 서버용 (시작·끝 시각이 다 있을 때 AI 가 계산)
        "start_time": raw.get("start_time"),  # [AI 추가] 261111 FE 요청 ③ 시작 시각 "HH:MM"
        "end_time": raw.get("end_time"),  # [AI 추가] 261111 끝나는 시각 "HH:MM"
        "place": raw.get("place"),
        "headcount": raw.get("headcount"),
        "equipment": raw.get("equipment"),
    }
    draft = {k: v for k, v in draft.items() if v not in (None, "")}
    return draft or None


# [AI 추가] 261105 품앗이 모집 단계 화면마다 받는 칸 (Front handleAiResponse.js 의 단계 나눔과 같다)
PUMASI_STEP_FIELDS = {
    "E-02":  ("task",),        # 1 할 일
    "E-02d": ("work_date",),   # 2 날짜
    "E-03":  ("start_time", "end_time", "time_slot"),   # 3 시간 [AI 수정] 261111 시작·끝 시각
    "E-03p": ("place",),       # 4 장소
    "E-03a": ("headcount",),   # 5 인원
    "E-03e": ("equipment",),   # 6 준비물
}


# [AI 추가] 261105 Front 요청 3번: 지금 단계 칸 값(slots)과 다른 단계 칸 값(later_slots)을 나눈다.
# 단계 화면(E-02·E-02d·E-03·E-03p·E-03a·E-03e)이 아니면(E-04·화면 모름) 나누지 않고 전부 slots 로 보낸다.  [AI 수정] 261110 3단계 -> 6단계
def _split_pumasi_slots(draft: dict | None, screen: str | None) -> tuple[dict | None, dict | None]:
    if not draft:
        return None, None
    fields = PUMASI_STEP_FIELDS.get(screen)
    if not fields:
        return dict(draft), None
    slots = {k: v for k, v in draft.items() if k in fields}
    later = {k: v for k, v in draft.items() if k not in fields}
    return slots or None, later or None


# [백엔드 추가] 261014 — market_items_on_hold(items[{product,quantity}])를 pumasi_request_state와
# 같은 방식으로 꺼낸다. 모델 담당자 확인: 아직 수량을 안 말해 담지 못한 상품도 포함된다.
def _market_draft(raw: dict | None) -> list[dict] | None:
    if not raw:
        return None
    items = [{"product": i.get("product"), "quantity": i.get("quantity")}
             for i in (raw.get("items") or []) if i.get("product")]
    return items or None


class AIChatOut(BaseModel):
    response: str
    selected_agent: str | None = None
    should_end: bool = False
    action: str | None = None  # [AI 추가] 260929 프론트엔드에 전달할 명령. 예) OPEN_IDENTITY: 본인 확인 화면을 띄움 (생년월일·비밀번호는 화면에서 받아 ACC-03 호출)
    # [백엔드 추가] 261013
    # 명세서 API-SES-02 next_action과 맞춰 보기 위해 추가. 
    # action을 ACTION_NEXT_ACTION_MAP으로 분류한 값(reply/update_draft/confirm_draft/verify_identity/end_confirm 중 하나). 
    # 기존 action·screen 필드는 그대로 두었으니 지금 프론트 코드는 안 바꿔도 된다 — 이 필드는 참고용으로 추가된 것.
    next_action: str = "reply"
    is_member: bool = False       # 이 대화가 본인 확인을 마친 회원 대화인지
    audio: TtsOut | None = None  # tts=true 요청일 때만. 합성에 실패하면 null (자막으로 대체)
    # [백엔드 추가]
    # 값이 있으면 프론트가 이 화면 코드로 이동해도 좋다(그 화면이 필요한 데이터는 자기가 알아서 다시 불러온다).
    # null이면 화면은 그대로 두고 응답 문장·소리만 보여 주면 된다.
    screen: str | None = None
    # [AI 추가] 261119 (FE 요청)
    # true 면 AI 가 「응/아니」 대답을 기다리는 확인 질문을 한 것 (지원·모집 등록·주문·취소 확인 등, YES_NO_ACTIONS).
    # Front 는 이때 짧은 대답을 키워드창 없이 바로 보낼 수 있다. action 이름 목록을 Front 가 따로 들고 있지 않게 하려는 표시
    awaiting_answer: bool = False
    # [백엔드 추가]
    # screen이 E-05/E-09/D-05(완료 화면)일 때, 방금 실제로 저장된 건의 번호.
    # 그 외에는 null. 완료 화면이 이 번호로 바로 조회하면 된다.
    help_request_id: str | None = None
    market_request_id: str | None = None
    # [백엔드 추가] 260929
    # screen이 SHOW_NOTICE_ANSWER(지금은 C-01로 매핑)일 때, 방금 답한 그 공지의 ID·버전. 
    # 있으면 공지 상세(C-02/C-03)로 정확히 이동시킬 수 있다.
    notice_id: str | None = None
    notice_version_no: int | None = None
    # [AI 추가] 261110
    # AI 가 검색으로 고른 항목의 ID 목록. 답변에서 읽어 준 번호 순서 그대로다 (1번 = 첫 번째).
    # 프론트가 화면에도 말로 읽어 준 것과 같은 목록만 보여 주게 하려고 싣는다. 그래야 "두 번째 거" 가 화면과 AI 에서 같은 항목을 가리킨다.
    # 공지 키워드 검색 결과가 여러 건일 때는 공지 ID(notice_id)로 채운다. 그 외에는 null.
    # [AI 수정] 261115 키워드 검색이 0건이면 null 이 아니라 [] (화면이 0건 검색 결과를 보여 준다). 복지 검색은 복지 사업 ID 로 채운다.
    # 장터·품앗이도 같은 필드를 쓸 예정 (무슨 항목인지는 screen·action 으로 안다).
    searched_ids: list[str] | None = None
    # [AI 추가] 261115 이번 검색의 검색어 (예: ["마을회관"]). 화면 제목 「'마을회관' 검색 결과」에 쓴다.
    # searched_ids 를 보낸 턴에만 채운다. 제외어만 말했으면("농업 말고") [] 다. 그 외에는 null.
    searched_keywords: list[str] | None = None
    # [AI 추가] 261116 FE-F09 (가)안 통합 검색 결과 (action OPEN_NEWS_SEARCH_RESULT, screen C-08 일 때만).
    # 순서: 지자체 -> 마을이장 -> 복지, 분류 안은 AI 가 정한 순서. 배열 순서가 화면 번호(1번부터)다. 0건이면 [].
    # 한 분류만 찾은 검색(C-06·C-07·W-01·W-03 화면 등)은 지금처럼 searched_ids 로 보내고 이 칸은 null.
    searched_items: list[SearchedItem] | None = None
    # [AI 추가] 261120 FE 회신(품앗이 지원 후보) — 할 일·날짜·장소 조건으로 추린 지원 후보의 help_request_id.
    # action pumasi_apply_selection · screen E-06 일 때만. 읽어 준 번호 순서 그대로(1번 = 첫 번째). 0건이면 [].
    # 조건 없는 전체 목록이나 그 밖의 응답은 null. searched_ids 를 쓰면 FE 가 공지 검색(C-08)으로 보내므로 품앗이 전용 이름을 쓴다.
    searched_help_ids: list[str] | None = None
    # [AI 추가] 261125 장터 상품 검색으로 추린 상품의 product_id. action OPEN_MARKET_PRODUCT_LIST · screen D-01 일 때만. 읽어 준 번호 순서 그대로. 0건이면 []. 조건 없는 전체 목록은 null.
    searched_product_ids: list[str] | None = None
    # [백엔드 추가] 261013
    # 명세서의 focus_record_id(화면 강조 대상, 범용 1개 필드)와 맞춰 보기 위해 추가. 
    # help_request_id/market_request_id/notice_id 중 이번 턴에 채워진 값 하나를 그대로 담는다.
    # 기존 필드들은 그대로 두었으니 지금 프론트 코드는 안 바꿔도 된다 — 이 필드는 참고용으로 추가된 것.
    focus_record_id: str | None = None
    # [백엔드 추가] 260930
    # response를 문장 단위로 미리 쪼개 둔 것. 긴 답변(공지 목록 등)을 한 덩어리로 음성 합성하면 시간이 아주 오래 걸리거나(수십 초~분 단위) 글자 수 제한에 걸려 소리가 아예 안 나올 수 있다. 
    # speak() 처럼 문장 배열을 순서대로 재생하는 함수에 response 대신 이 배열을 넘기면, 문장마다 짧게 합성되어 훨씬 빨리·안정적으로 재생된다.
    response_sentences: list[str] = []
    # [AI 추가] 261016
    # 소리로 읽을 문장. 값이 있으면 response_sentences 대신 이것만 읽고, 자막은 그대로 response_sentences 를 쓴다. 
    # null 이면 지금처럼 response_sentences 를 읽는다.
    # 예) 상품 목록: 자막은 상품 20개까지 전부, 소리는 "현재 주문 가능한 상품이에요." + "어떤 상품을 주문하시겠어요?"
    speech_sentences: list[str] | None = None
    # [백엔드 추가] 260930
    # 품앗이 모집 입력 중(PUMASI_REQUEST_COLLECTING)과 최종 확인(PUMASI_REQUEST_COLLECTED)일 때만 채워진다.
    # task/work_date/time_slot/place/headcount/equipment 중 음성으로 이미 답한 값만 담긴다.
    pumasi_request_state: dict | None = None
    # [AI 추가] 261105 pumasi_request_state 를 요청의 screen 단계로 나눈 것 (Front 요청 3번).
    # screen 이 6단계 화면(E-02·E-02d·E-03·E-03p·E-03a·E-03e)이 아니면 전부 slots, later_slots 는 null.
    slots: dict | None = None  # 지금 단계 화면의 칸 값, 
    later_slots: dict | None = None  # 다른 단계 칸 값 (그 단계 화면에서 미리 채움).
    # [백엔드 추가] 261008
    # action이 market_cancel_confirm일 때만 채워진다. 
    # 취소 확인 팝업에 필요한 방문일·품목·예상금액(visit_date, item, expected_amount). 프론트 요청.
    # [백엔드 수정] 261028 모델 담당자 요청: 실제 취소 호출에 쓸 item_ids·visit_id 추가.
    market_cancel: dict | None = None
    # [백엔드 추가] 261028
    # action이 market_cancel_selection일 때만 채워진다. "몇 번 취소할까요?"
    # 안내에서 AI가 읽어 준 번호(no)와 화면이 같은 목록을 보여줄 수 있게 쓰는 후보 목록.
    # items[{no, item_ids, visit_id, visit_date, product_name, quantity, unit, expected_amount}] (모델 담당자 요청)
    market_cancel_candidates: list[dict] | None = None
    # [AI 추가] 261103
    # action이 market_edit_confirm일 때만 채워진다. 수량 변경 확인 팝업용.
    # market_cancel 과 같은 필드에 바꿀 수량(new_quantity)·바꾼 뒤 예상금액(new_expected_amount)을 더했다.
    # {visit_date, item, quantity, new_quantity, unit, expected_amount, new_expected_amount, item_ids, visit_id}
    market_edit: dict | None = None
    # [AI 추가] 261103
    # action이 market_edit_selection일 때만 채워진다. 모양은 market_cancel_candidates 와 같다.
    market_edit_candidates: list[dict] | None = None
    # [AI 추가] 261105
    # "지난번과 같아요"로 지난번 물건을 담고 확인을 묻는 턴(action market_confirm)에만 채워진다.
    # 장바구니 팝업의 "지난번과 같은 물건을 담았어요", "n개는 이번에 없어요" 줄용 (Front 요청 261104).
    # {visit_date, added: [{product_id, name, quantity}], missing: [이름]}
    market_reorder: dict | None = None
    # [AI 추가] 261012
    # 요청에 debug_trace=true 일 때만. 그 외에는 null
    debug_trace: dict | None = None
    # [백엔드 추가] 261014
    # 장터 주문 담는 중(awaiting_product·collecting)일 때만 채워진다.
    # items[{product, quantity}] — 수량을 아직 안 말한 상품은 quantity가 null.
    market_items_on_hold: list[dict] | None = None  # [AI 수정] 261017
    # [백엔드 추가] 261014
    # 명세서 1.4 intent(7종)와 맞춰 보기 위해 추가. 모델 담당자가 확인해 준 그래프의 *_intent를 GRAPH_TO_SPEC_INTENT로 옮긴 값.
    # 대응이 없으면(PUMASI_LIST 등) null — 억지로 7종에 끼워 맞추지 않는다. 
    # pumasi_intent·market_intent·village_intent는 그래프가 실제로 쓰는 원래 값 그대로(참고용) — 이번 턴에 그 도메인이 실제로 선택됐을 때만 채워진다(상태가 다음 턴까지 남는 문제 방지).
    intent: str | None = None
    pumasi_intent: str | None = None
    market_intent: str | None = None
    village_intent: str | None = None


# [AI 추가] 261028
# STT 글자를 [맞아요] 확인 창에 보여 주기 전에, 요청을 이루는 말(기능·대상·수량·기간·장소)을 역할별로 뽑아 돌려준다.
# LLM 없이 규칙으로만 뽑는다(1초 안 목표). 확인 창 전용이고 /ai/chat 판단과는 따로 간다.
class AIKeywordsIn(BaseModel):
    text: str
    screen: str | None = None  # [AI 추가] 261104 지금 보고 있는 화면 (/ai/chat 의 screen 과 같은 코드). 품앗이 모집 화면(E-02·E-02d·E-03·E-03p·E-03a·E-03e·E-04)이면 날짜를 미리 확인한다


class AIKeyword(BaseModel):
    word: str                 # 원문에 적힌 그대로 ("이번 주", "1봉지")
    type: str                 # domain / notice_category / entity / quantity / date_range / time / place
    value: str | None = None  # 코드로 옮길 수 있을 때만 (이장님 -> VILLAGE_HEAD, 공지 -> NOTICE, 한 판 -> 1판)
    display: str | None = None  # [AI 추가] 261028 STT 오인식을 보정했을 때만 원래 말 ("투마이" -> "품앗이"). 칩에는 이것을 쓴다. 지금은 보정이 없어 늘 null (FE 요청으로 칸만 먼저 둠)
    start: int                # text 에서의 위치 (text[start:end] == word)
    end: int


class AIDateCheck(BaseModel):  # [AI 추가] 261104
    date: str          # 날짜 기준으로 정한 날 ("2026-11-07"). 「응」이면 이 날로 정한다
    said_weekday: str  # 함께 말한 요일 ("수요일")
    weekday: str       # 그 날의 실제 요일 ("토요일")


class AIChip(BaseModel):  # [AI 추가] 261105 FE 요청 4번
    text: str    # 칩 글자 ("11월 7일", "2개")
    source: str  # heard = 말한 그대로 (연두 칩) / guessed = 덧붙이거나 바꾼 말 (회색 점선 칩)
    type: str    # keywords 의 type 과 같다 (date_range / time / place / quantity / entity / notice_category / task / number)  [AI 수정] 261106


class AIKeywordsOut(BaseModel):
    text: str
    intent: str | None = None  # 그래프의 intent 이름 (NOTICE_BROWSE, MARKET_PURCHASE, PUMASI_APPLY ...). 알 수 없으면 null
    keywords: list[AIKeyword] = []
    chips: list[AIChip] = []  # [AI 추가] 261105 02 확인 단계 칩. 최대 3개, 지금 단계(요청 screen) 칸부터. keywords 는 그대로 둔다
    # [AI 추가] 261104 FE 요청(키워드창 v2 날짜 규칙): 품앗이 모집 날짜를 02 확인 단계에서 미리 확인한다
    confirm_text: str | None = None  # 02 에서 읽을 문장. null 이면 지금처럼 소리 없이 칩만 ("11월 7일은 토요일이에요. 맞나요?")
    date_check: AIDateCheck | None = None  # 날짜와 요일이 다를 때만. 있으면 「아니」는 날짜만 다시 묻는다
    date_invalid: bool = False  # 모집 날짜로 쓸 수 없음(없는 날·지난 날·오늘). confirm_text 에 그 안내


@router.post("/keywords", response_model=AIKeywordsOut)
# [백엔드 수정] 261028 FE 회신: /stt와 같게 세션 확인을 건다. 프론트가 세션 토큰을 항상 보내므로 안전.
async def keywords(data: AIKeywordsIn, state: dict = Depends(require_valid_session)):
    t_start = time.perf_counter()
    try:
        result = extract_keywords(data.text, data.screen)  # [AI 수정] 261104 screen
    except Exception:  # 키워드가 안 나와도 확인 창은 문장만으로 띄울 수 있으므로 500 대신 빈 목록
        timing_logger.exception("[ai/keywords] 키워드 칩 추출 실패: %r", data.text)
        result = {"intent": None, "keywords": []}
    timing_logger.info("[ai/keywords] 키워드 칩 추출 : %.1fms", (time.perf_counter() - t_start) * 1000)
    return AIKeywordsOut(text=data.text, **result)


@router.post("/chat", response_model=AIChatOut)
async def chat(
    data: AIChatIn,
    authorization: str | None = Depends(authorization_scheme),
    x_kiosk_key: str | None = Depends(x_kiosk_key_scheme),
):
    t_start = time.perf_counter()  # [AI 추가] 261006 단계별 시간 측정

    # 1) 세션 확인: 토큰(본문 또는 헤더)으로 세션을 찾는다. 세션이 없으면 비회원 대화.
    token = data.session_token or (
        authorization[7:].strip() if authorization and authorization.startswith("Bearer ") else None
    )
    state = await get_session_by_token(f"Bearer {token}", x_kiosk_key) if token else None
    if state and data.session_id and state["session_id"] != data.session_id:
        state = None  # 토큰과 세션 ID 가 짝이 맞지 않으면 세션으로 인정하지 않음
    # [백엔드 수정] 261222 — 보안 점검 C: 예전에는 세션이 없으면 "비회원 대화"로 그대로 진행해서, 단말 키도 세션도
    # 없이 누구나 이 API 로 OpenAI 를 부를 수 있었고, 세션 없는 대화는 모두 같은 기록(anon:main)을 함께 썼다.
    # 이제 유효한 세션(단말 키와 짝이 맞는)이 있어야 한다. 프론트는 SESSION_INVALID 를 받으면 대기 화면으로 간다.
    if state is None:
        raise session_invalid()
    await _check_chat_rate(state["device_id"])

    member = is_member(state)
    member_id = state["member_id"] if member else None   # 비회원은 None

    # 2) 대화 기록(thread)은 세션별로 분리한다 → 다른 사람이 같은 thread_id 를 써도 기록이 섞이지 않음
    thread_id = f"{state['session_id']}:{data.thread_id or 'main'}"  # [백엔드 수정] 261222 — 세션이 항상 있으므로 anon 기록 없음

    # 3) 모델은 동기 코드라 스레드에서 실행하고, 이 대화의 세션 토큰을 모델의 백엔드 호출에 전달한다
    from fastapi.concurrency import run_in_threadpool

    # [AI 추가] 261021 사용자가 보낸 말(입력·음성 인식 결과)을 docker 로그에서 바로 확인
    # [백엔드 수정] 261126 PM 확정: 운영(AI_TURN_LOG=false)에서는 발화 원문이 로그에 남지 않도록 플래그로 제어
    if settings.ai_turn_log:
        print(
            f"[user message] : {SOURCE}",
            {
                "session_id": state["session_id"] if state else None,
                "is_member": member,
                "message": data.message,
            },
            flush=True,
        )

    t_graph = time.perf_counter()  # [AI 추가] 261006
    want_trace = data.debug_trace and settings.ai_debug_trace  # [AI 추가] 261012
    # [AI 추가] 261021 대화 기록 파일(ai_turn_log)을 남길 때도 실행 기록이 필요하므로 켠다. 응답에는 요청했을 때만 싣는다.
    trace = LocalTrace() if want_trace or settings.ai_turn_log or settings.perf_log else None  # [AI 수정] 261027 perf_log

    def run():
        current_session_token.set(state["token"] if state else None)
        current_kiosk_key.set(x_kiosk_key)
        return chat_once(
            member_id=member_id,
            text=data.message,
            thread_id=thread_id,
            session_id=state["session_id"] if state else None,
            session_token=state["token"] if state else None,
            user_profile={"is_member": member, "member_id": member_id},
            callbacks=[trace] if trace else None,
            # [AI 추가] 261029 지금 보고 있는 화면 (해석은 각 기능이 한다)
            screen_context={
                "screen": data.screen, "record_id": data.focus_record_id, "version_no": data.focus_version_no,
                "market_cart_cleared": data.market_cart_cleared,  # [AI 추가] 261119
                "visible_ids": data.visible_ids, "page": data.page, "page_count": data.page_count,  # [AI 수정] 261110 페이지가 있는 화면이면 지금 페이지에 보이는 항목(visible_ids), 페이지 번호(page), 전체 페이지 개수(page_count)도 함께
                # [AI 추가] 261116 통합 검색 결과 화면의 지금 쪽 항목 (전체 번호·종류). 그래프에는 dict 로 넘긴다
                "visible_items": [item.model_dump() for item in data.visible_items] if data.visible_items else None,
            } if data.screen or data.market_cart_cleared else None,   # [AI 수정] 261119 screen 이 없어도 표시는 넘긴다
        )

    error = None  # [AI 추가] 261021 대화 기록 파일용
    welfare_program_id = None  # [AI 추가] 261030 번호로 고른 복지 사업 (오류 응답에서는 그대로 None)
    searched_ids = None  # [AI 추가] 261110 키워드 검색으로 고른 공지 ID (오류 응답에서는 그대로 None)
    searched_keywords = None  # [AI 추가] 261115
    searched_items = None  # [AI 추가] 261116 통합 검색 결과 (오류 응답에서는 그대로 None)
    searched_product_ids = None  # [AI 추가] 261125 장터 상품 검색 결과 (오류 응답에서는 그대로 None)
    searched_help_ids = None  # [AI 추가] 261120 품앗이 지원 후보 (오류 응답에서는 그대로 None)
    market_opened = False  # [AI 추가] 261115 공동구매를 막 연 턴인지 (오류 응답에서는 그대로 False)
    
    try:
        result = await run_in_threadpool(run)
        response_text = result.get("response", "")
        selected_agent = result.get("selected_agent")
        should_end = result.get("should_end", False)
        # [AI 수정] 261028 소리 조절 같은 이번 턴 명령이 있으면 그것을 보낸다. 저장된 action(진행 단계)은 상태에 그대로 남는다.
        action = result.get("kiosk_command") or result.get("action")  # [AI 추가] 260929
        speech = result.get("speech") or None  # [AI 추가] 261016
        # [백엔드 수정] 대화 기록(thread)은 세션 내내 이어지는 하나의 상태라, 완료 시점에만 한 번
        # 채워진 값이 다음 턴들에도 그대로 남아있다. 지금 턴의 action이 실제로 그 완료일 때만 내보낸다.
        help_request_id = result.get("help_request_id") if action in (
            "PUMASI_REQUEST_COMPLETED", "PUMASI_APPLY_COMPLETED") else None
        # [백엔드 추가] 261008 — 지원 확인 질문(E-07) 시점엔 selected_pumasi 에 어떤 품앗이인지 담겨 있다
        if action == "pumasi_apply_confirm":
            help_request_id = (result.get("selected_pumasi") or {}).get("help_request_id")
        market_request_id = result.get("market_request_id") if action == "MARKET_REQUEST_SUBMITTED" else None
        # [백엔드 추가] 261008 — 취소 확인 질문(D-06 팝업) 시점엔 selected_market_cancel 에 담겨 있다
        market_cancel = None
        if action == "market_cancel_confirm":
            selected = result.get("selected_market_cancel") or {}
            if selected:
                market_cancel = {
                    "visit_date": selected.get("visit_date"),
                    "item": f"{selected.get('name', '')} {selected.get('quantity', '')}{selected.get('unit', '')}".strip(),
                    "expected_amount": selected.get("expected_amount"),
                    # [백엔드 추가] 261028 모델 담당자 요청: 합쳐진 품목 전부의 ID + 방문 ID
                    "item_ids": [p.get("item_id") for p in selected.get("parts", [])],
                    "visit_id": selected.get("visit_id"),
                }
        # [백엔드 추가] 261028 모델 담당자 요청: 취소할 물건을 고르는 단계(market_cancel_selection)엔
        # AI가 번호로 읽어 준 목록(market_cancel_list)을 화면도 그대로 보여줄 수 있게 함께 내려준다.
        market_cancel_candidates = None
        if action == "market_cancel_selection":
            cancel_list = result.get("market_cancel_list") or []
            if cancel_list:
                market_cancel_candidates = [
                    {
                        "no": i,
                        "item_ids": [p.get("item_id") for p in row.get("parts", [])],
                        "visit_id": row.get("visit_id"),
                        "visit_date": row.get("visit_date"),
                        "product_name": row.get("name"),
                        "quantity": row.get("quantity"),
                        "unit": row.get("unit"),
                        "expected_amount": row.get("expected_amount"),
                    }
                    for i, row in enumerate(cancel_list, start=1)
                ]
        
        # [AI 추가] 261103 — 수량 변경 확인 질문(market_edit_confirm) 시점엔 selected_market_edit 에 담겨 있다 (취소와 같은 방식)
        market_edit = None
        if action == "market_edit_confirm":
            selected = result.get("selected_market_edit") or {}
            if selected:
                quantity, new_quantity = selected.get("quantity"), selected.get("new_quantity")
                amount = selected.get("expected_amount")
                market_edit = {
                    "visit_date": selected.get("visit_date"),
                    "item": f"{selected.get('name', '')} {quantity or ''}{selected.get('unit', '')}".strip(),  # 지금 주문
                    "quantity": quantity,
                    "new_quantity": new_quantity,
                    "unit": selected.get("unit"),
                    "expected_amount": amount,  # 지금 예상 금액
                    # 바꾼 뒤 예상 금액 (합쳐진 줄도 단가는 같으므로 지금 금액 / 지금 수량 = 단가)
                    "new_expected_amount": round(amount / quantity * new_quantity) if amount and quantity and new_quantity else None,
                    "item_ids": [p.get("item_id") for p in selected.get("parts", [])],
                    "visit_id": selected.get("visit_id"),
                }
        
        # [AI 추가] 261103 — 수량 바꿀 물건을 고르는 단계(market_edit_selection)엔 AI가 번호로 읽어 준 목록을 함께 내려준다
        market_edit_candidates = None
        if action == "market_edit_selection":
            edit_list = result.get("market_edit_list") or []
            if edit_list:
                market_edit_candidates = [
                    {
                        "no": i,
                        "item_ids": [p.get("item_id") for p in row.get("parts", [])],
                        "visit_id": row.get("visit_id"),
                        "visit_date": row.get("visit_date"),
                        "product_name": row.get("name"),
                        "quantity": row.get("quantity"),
                        "unit": row.get("unit"),
                        "expected_amount": row.get("expected_amount"),
                    }
                    for i, row in enumerate(edit_list, start=1)
                ]
        
        # [AI 추가] 261105 — 재구매로 담은 턴에만 내보낸다 (runtime 이 매 턴 비우므로 지난 턴 값은 남지 않는다)
        market_reorder = result.get("market_reorder") if action == "market_confirm" else None
        market_opened = bool(result.get("market_opened")) and selected_agent == "market"  # [AI 추가] 261115 이번 턴에 공동구매를 막 열었는지

        # [백엔드 추가] 260929 — 모델이 답한 공지의 ID·버전(current_notice_id/current_notice_version_no)을
        # 실어 보내면, 지금 턴이 실제로 그 답변(SHOW_NOTICE_ANSWER)일 때만 내보낸다.
        notice_id = result.get("current_notice_id") if action == "SHOW_NOTICE_ANSWER" else None
        notice_version_no = result.get("current_notice_version_no") if action == "SHOW_NOTICE_ANSWER" else None
        # [AI 추가] 261030 복지 상세(W-02)를 연 턴에만 그 사업 ID 를 보낸다
        welfare_program_id = result.get("current_welfare_program_id") if action == "SHOW_WELFARE_ANSWER" else None
        # [AI 추가] 261110 키워드 검색 결과 목록을 보여 준 턴에만 보낸다 (runtime 이 매 턴 비우므로 지난 턴 값은 남지 않는다)
        searched_ids = result.get("searched_ids")
        searched_keywords = result.get("searched_keywords")  # [AI 추가] 261115
        searched_items = result.get("searched_items")  # [AI 추가] 261116
        # [AI 추가] 261120 지원 후보 목록을 보여 준 턴에만 보낸다 (다른 action 에 실리면 FE 가 엉뚱한 화면에서 목록을 바꾸지 않게)
        searched_help_ids = result.get("searched_help_ids") if action == "pumasi_apply_selection" else None
        searched_product_ids = result.get("searched_product_ids") if action == "OPEN_MARKET_PRODUCT_LIST" else None  # [AI 추가] 261125

        pumasi_request_state = _pumasi_draft(result.get("pumasi_request_state")) if action in ("PUMASI_REQUEST_COLLECTING", "pumasi_request_confirm") else None  # [AI 수정] 261030 최종 확인도: 마지막 답·고친 값을 화면에 반영
        # [백엔드 추가] 261014 — *_intent는 thread state에 남아 다음 턴까지 이어질 수 있어서
        # (help_request_id에서 겪은 것과 같은 문제, 모델 담당자 지적), 이번 턴에 그 도메인이
        # 실제로 선택됐을 때(selected_agent)만 믿는다.
        pumasi_intent = result.get("pumasi_intent") if selected_agent == "pumasi" else None
        
        market_intent = result.get("market_intent") if selected_agent == "market" else None
        village_intent = result.get("village_intent") if selected_agent == "village_info" else None
        intent = _spec_intent(selected_agent, pumasi_intent, market_intent, village_intent)
        market_items_on_hold = _market_draft(result.get("market_items_on_hold")) \
            if result.get("market_order_phase") in ("awaiting_product", "collecting") else None  # [AI 수정] 261017
    except BackendUserError as e:
        # 백엔드가 사용자에게 알려 주라고 한 오류(회원 전용, 마감, 중복 지원 등)는 대화 응답으로 돌려준다
        response_text, selected_agent, should_end, action = e.message, None, False, None  # [AI 수정] 260929
        error = f"BackendUserError: {e.message}"  # [AI 추가] 261021
        speech = None  # [AI 추가] 261016
        help_request_id = market_request_id = None
        notice_id = notice_version_no = None
        pumasi_request_state = None
        market_cancel = None
        market_cancel_candidates = None  # [백엔드 추가] 261028
        market_edit = market_edit_candidates = None  # [AI 추가] 261103
        market_reorder = None  # [AI 추가] 261105
        pumasi_intent = market_intent = village_intent = intent = None  # [백엔드 추가] 261014
        market_items_on_hold = None  # [AI 수정] 261017
    except requests.RequestException as e:
        response_text = "잠시 문제가 생겼어요. 조금 뒤 다시 말씀해 주세요."
        error = f"RequestException: {e!r}"  # [AI 추가] 261021
        selected_agent, should_end, action = None, False, None  # [AI 수정] 260929
        speech = None  # [AI 추가] 261016
        help_request_id = market_request_id = None
        notice_id = notice_version_no = None
        pumasi_request_state = None
        market_cancel = None
        market_cancel_candidates = None  # [백엔드 추가] 261028
        market_edit = market_edit_candidates = None  # [AI 추가] 261103
        market_reorder = None  # [AI 추가] 261105
        pumasi_intent = market_intent = village_intent = intent = None  # [백엔드 추가] 261014
        market_items_on_hold = None  # [AI 수정] 261017
    except Exception as e:
        # [AI 수정] 261027 처리 못 한 오류도 대화를 끊지 않는다 (AI-T-006).
        # 진행 중이던 기능 상태를 비우고, 평소 대화 응답으로 다시 말해 달라고 안내한다.
        # 오류는 아래 write_turn 이 error 로 기록한다.
        timing_logger.exception("unhandled error in /ai/chat (thread_id=%s)", thread_id)
        error = f"{type(e).__name__}: {e!r}"
        failed_flow = await run_in_threadpool(reset_flow_after_error, thread_id)
        response_text = ERROR_RECOVERY_MESSAGES.get(failed_flow, DEFAULT_RECOVERY_MESSAGE)
        selected_agent, should_end, action = None, False, "ERROR_RECOVERED"
        speech = None
        help_request_id = market_request_id = None
        notice_id = notice_version_no = None
        pumasi_request_state = None
        market_cancel = None
        market_cancel_candidates = None  # [백엔드 추가] 261028
        market_edit = market_edit_candidates = None  # [AI 추가] 261103
        market_reorder = None  # [AI 추가] 261105
        pumasi_intent = market_intent = village_intent = intent = None
        market_items_on_hold = None

    # [백엔드 추가] 대화를 끝내는 응답이면 화면 이동도 종료 확인으로 맞춘다
    screen = "F-03" if should_end else ACTION_SCREEN_MAP.get(action)

    # 대화를 끝내는 응답이 아니고, action 이 응/아니 확인 질문(YES_NO_ACTIONS)이면 true
    # (고르는 단계 *_selection, 모집 내용 묻기 PUMASI_REQUEST_COLLECTING 은 자유 대답이라 넣지 않는다)
    awaiting_answer = (not should_end) and action in YES_NO_ACTIONS  # [AI 추가] 261119 (FE 요청)
    
    # [AI 추가] 261116 FE 회신(261110) — 공지 키워드 검색 결과(0건 [] 포함)면 출처가 있든 없든(C-01·C-06·C-07 대신) 검색 결과 화면 C-08
    if action in NOTICE_LIST_ACTIONS and searched_ids is not None:
        screen = "C-08"

    # [AI 추가] 261116 FE 회신(선택) — 복지 키워드 검색 결과(searched_ids 가 [] 이어도)면 W-01 이 아니라 W-03
    if action == "OPEN_WELFARE_NOTICE_LIST" and searched_ids is not None:
        screen = "W-03"
    
    # [AI 추가] 261116 상세 화면(공지 C-02~C-05, 복지 W-02)에 떠 있는 그 공지·사업에 대한 질문이면 화면을 보내지 않는다 (screen null -> 화면·쪽 그대로, 답만 읽음)
    # 같은 상세로 다시 이동하면 FE 가 화면을 새로 열어서(복지는 다시 읽기) 보던 쪽이 1쪽으로 돌아갔다. 다른 공지·사업이면 지금처럼 그 상세로 이동한다
    detail_on_screen = (data.screen in NOTICE_DETAIL_SCREENS and action == "SHOW_NOTICE_ANSWER") or (data.screen in WELFARE_DETAIL_SCREENS and action == "SHOW_WELFARE_ANSWER")
    if detail_on_screen and data.focus_record_id and (notice_id or welfare_program_id) == data.focus_record_id:
        screen = None

    # [AI 추가] 261115 FE 요청(261109 1번) — 「우유 사고 싶어」처럼 공동구매를 연 첫마디에 되묻기만 하면(수량 묻기 등) 화면이 안 정해지므로 D-01 로 보낸다.
    # market_order_missing_info 를 이동표에 넣지 않는 것은 장바구니(D-02)를 보다가 되물을 때도 쓰여서 그때 D-01 로 튀지 않게 하려는 것
    if screen is None and not should_end and market_opened:
        screen = "D-01"
    
    # [백엔드 추가] 261013
    next_action = "end_confirm" if should_end else _next_action(action)
    focus_record_id = help_request_id or market_request_id or notice_id or welfare_program_id  # [AI 수정] 261030 복지 사업
    slots, later_slots = _split_pumasi_slots(pumasi_request_state, data.screen)  # [AI 추가] 261105

    t_tts = time.perf_counter()  # [AI 추가] 261006

    # 음성 합성 실패는 대화 자체를 실패시키지 않는다
    audio = None
    if data.tts and response_text:
        try:
            audio = await get_speech(" ".join(speech) if speech else response_text)  # [AI 수정] 261016 읽기 문장이 있으면 그것만 합성한다
        except AppError:
            audio = None
            error = error or "TTS 합성 실패"  # [AI 추가] 261021

    # [AI 추가] 261021 [user message] 에 대한 최종 답과 라우팅 결과를 docker 로그에서 바로 확인
    # [백엔드 수정] 261126 PM 확정: 운영(AI_TURN_LOG=false)에서는 AI 답변 원문이 로그에 남지 않도록 플래그로 제어
    print(
        f"[ai answer] : {SOURCE}",
        {
            "session_id": state["session_id"] if state else None,
            "selected_agent": selected_agent,
            "intent": intent,
            "action": action,
            "screen": screen,
            "should_end": should_end,
            "response": response_text if settings.ai_turn_log else f"<{len(response_text)}자>",
        },
        flush=True,
    )

    # [AI 추가] 261006 — 어느 단계가 오래 걸리는지 확인용 (graph 안쪽의 노드별 시간은 LangSmith 에서 확인)
    t_end = time.perf_counter()
    summary = trace.summary() if trace else None  # [AI 수정] 261105 아래 timing 줄에 쓰려고 위로 옮김
    timing_logger.info(  # 한 번의 세션 준비, 그래프(안쪽 Jev·GPT·나머지), 전체시간
        # [AI 수정] 261105 graph 안쪽 시간을 붙이고, 화면은 TTS 를 /api/tts 로 따로 부르므로 tts 는 켰을 때만 ([tts timing] 참고)
        "[ai/chat timing] total=%.2fs session=%.2fs graph=%.2fs %s%s| agent=%s action=%s len=%d",
        t_end - t_start, t_graph - t_start, t_tts - t_graph, _graph_detail(summary, (t_tts - t_graph) * 1000),
        f"tts={t_end - t_tts:.2f}s " if data.tts else "",
        selected_agent, action, len(response_text),
    )

    # [AI 추가] 261021 대화 기록 파일: 말한 내용 → 라우팅(노드 경로·Jev·GPT) → 응답·읽기 문장 → 걸린 시간
    server_ms = {
        "session": round((t_graph - t_start) * 1000),
        "graph": round((t_tts - t_graph) * 1000),
        "tts": round((t_end - t_tts) * 1000),
        "total": round((t_end - t_start) * 1000),
    }

    log_chat_turn(summary, selected_agent=selected_agent, intent=intent, action=action, screen=screen,  # [AI 추가] 261027
                  should_end=should_end, response_text=response_text, speech=speech, error=error,
                  graph_ms=(t_tts - t_graph) * 1000, total_ms=(t_end - t_start) * 1000)

    write_turn(
        "chat",
        detail={"runs": summary["runs"]} if summary else None,
        session_id=state["session_id"] if state else None, thread_id=thread_id, is_member=member,
        message=data.message,
        stt_transcript_id=data.stt_transcript_id,  # [AI 추가] 261103 이 말을 낸 인식 결과와 잇는다
        selected_agent=selected_agent, intent=intent, action=action, next_action=next_action, screen=screen,
        should_end=should_end,
        response=response_text, speech_sentences=speech,
        tts_requested=data.tts, audio_url=audio.url if audio else None,
        node_path=summary["node_path"] if summary else None,
        model_calls=summary["model_calls"] if summary else None,
        route_confidence=summary["route_confidence"] if summary else None,  # [AI 추가] 261023
        gpt_calls=summary["gpt_calls"] if summary else None,
        gpt_ms=summary["gpt_ms"] if summary else None,
        tokens={"input": summary["input_tokens"], "output": summary["output_tokens"]} if summary else None,
        trace_errors=summary["errors"] if summary else None,
        error=error,
        ms=server_ms,
    )

    return AIChatOut(
        response=response_text,
        selected_agent=selected_agent,
        should_end=should_end,
        action=CLIENT_ACTION_ALIAS.get(action, action),  # [AI 추가] 260929  [AI 수정] 261030 # pumasi_request_confirm로 교체 제안
        next_action=next_action,  # [백엔드 추가] 261013
        awaiting_answer=awaiting_answer,  # [AI 추가] 261119
        is_member=member,
        audio=audio,
        screen=screen,
        help_request_id=help_request_id,
        market_request_id=market_request_id,
        notice_id=notice_id,
        notice_version_no=notice_version_no,
        searched_ids=searched_ids,  # [AI 추가] 261110
        searched_keywords=searched_keywords,  # [AI 추가] 261115
        searched_items=searched_items,  # [AI 추가] 261116
        searched_help_ids=searched_help_ids,  # [AI 추가] 261120
        searched_product_ids=searched_product_ids,  # [AI 추가] 261125
        focus_record_id=focus_record_id,  # [백엔드 추가] 261013
        response_sentences=_split_sentences(response_text),
        speech_sentences=speech,  # [AI 추가] 261016
        pumasi_request_state=pumasi_request_state,
        slots=slots,  # [AI 추가] 261105
        later_slots=later_slots,  # [AI 추가] 261105
        market_cancel=market_cancel,
        market_cancel_candidates=market_cancel_candidates,  # [백엔드 추가] 261028
        market_edit=market_edit,  # [AI 추가] 261103
        market_edit_candidates=market_edit_candidates,  # [AI 추가] 261103
        market_reorder=market_reorder,  # [AI 추가] 261105
        # [AI 추가] 261012 서버 쪽 단계별 시간(세션 확인·그래프·TTS)도 함께 담는다 (merge 중 빠진 것을 되살림)
        debug_trace={**summary, "server_ms": server_ms} if want_trace and summary else None,  # [AI 수정] 261021
        market_items_on_hold=market_items_on_hold,  # [백엔드 추가] 261014  [AI 수정] 261017
        intent=intent,  # [백엔드 추가] 261014
        pumasi_intent=pumasi_intent,
        market_intent=market_intent,
        village_intent=village_intent,
    )
