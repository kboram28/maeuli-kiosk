from datetime import date, datetime, timedelta
import requests
import re
from typing import Optional

from app.ai.state import AppState
from app.ai.nodes.fast_words import _fast_words, fast_text, ORDINAL_RE, SELECT_COMMON_WORDS

from app.core.config import settings
# [백엔드 수정] 세션 토큰 + 단말 키(X-Kiosk-Key) 헤더, 백엔드 오류 -> 사용자 문장 변환 도구
from app.ai.services.backend_client import auth_headers, check_response, BackendUserError  # [백엔드 수정] BackendUserError 추가
from app.ai.mocks.mock_data import (
    MOCK_PUMASI_HELP_REQUEST_LIST,
    MOCK_PUMASI_HELP_APPLICATION
)
from app.ai.nodes.fast_words import _fast_words, SELECT_COMMON_WORDS  # 품앗이·장터 공통 fast path 도구 [AI 수정] 261016
from app.ai.services.korean_time import REQUEST_TIME_SLOTS, REQUEST_TIME_SLOT_RE, TIME_SLOT_LABELS
from app.ai.services.list_filter import compact, korean_day, valid_day  # [AI 추가] 261120 같은 할 일 후보·날짜 질문
from app.ai.services.korean_number import KOREAN_COUNT_UNITS, KOREAN_COUNT_TENS, REQUEST_HEADCOUNT_RE

# 공통 조건
FILTER_WHEN_WHERE_RE = re.compile(  # 장소·날짜·기간·시간대 조건이 들어 있을 수 있는 말 (있으면 목록 검색 조건을 LLM으로 뽑는다)
    r"\d|오전|오후|아침|점심|저녁|종일|하루|오늘|내일|모레|글피|어제|이번주|다음주|담주|지난주|이번달|다음달|"
    r"주말|평일|[월화수목금토일]요일|에서|근처|장소"
)
def has_filter_cue(text: str) -> bool:
    # "1번", "2번째" 의 숫자는 날짜 조건이 아니다 (번호를 지운 뒤에 본다) [AI 수정] 261008
    return bool(FILTER_WHEN_WHERE_RE.search(ORDINAL_RE.sub("", fast_text(text))))


# # 모집 목록
# 품앗이 모집 목록 조회.
def fetch_pumasi_list() -> list[dict]:
    # 모의 데이터 사용
    if settings.use_mock:
        return [pumasi.copy() for pumasi in MOCK_PUMASI_HELP_REQUEST_LIST]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-requests",
        # [백엔드 수정] 명세 v15 는 기본으로 '지원할 수 있는 모집'만 준다. 모델 화면은 정원 마감 건도 보여주므로 함께 요청
        params={"include_full": "true"},
        headers=auth_headers(),  # [백엔드 수정] 회원이면 등록/지원한 모집의 세부 장소가 함께 온다
        timeout=settings.backend_timeout
    )
    check_response(response)  # [백엔드 수정]
    # [백엔드 수정] 명세 v15 MVP-07 응답은 {personalized, items: [...], next_cursor, is_empty} 모양이라 목록만 꺼낸다
    return response.json()["items"]

# # 지원 내역
# 내 지원 내역 조회 요청 키워드 (이 경우 전체 품앗이 목록 없이 내 지원 내역만 보여준다)
# [백엔드 수정] 260930 — "신청"도 "지원"과 같은 뜻으로 자주 쓰는데(예: "내가 신청한 목록") 이 목록에
# 없어서 전체 품앗이 목록까지 같이 보여주는 문제가 있었음 -> "신청" 계열 표현 추가
# [AI 수정] 261115 띄어쓰기에 상관없이 찾도록 공백을 뺀 말로 적고 fast_text(발화)와 비교한다 ("신청 내역" / "신청내역" 둘 다 맞음).
# FE 회신(261114): 「나 품앗이 뭐 신청해놨는지」 「내가 함께할 일」도 내 지원 내역(E-10 함께할 일 탭)이다.
# 「함께할」만으로는 넣지 않는다 (「같이 함께할 사람 구해줘」는 모집). 내가/제가 가 붙거나 「함께하기로 한」일 때만.
# 이 목록에 없는 말은 Jev 분류(PUMASI_ROUTE_CHOICE 의 PUMASI_MY_APPLICATION_LIST)가 맡는다.
MY_APPLICATION_KEYWORDS = [
    "지원내역", "지원한내역", "내가지원한", "제가지원한", "내지원",
    "참여내역", "내가참여한", "제가참여한",
    "신청내역", "신청한내역", "내가신청한", "제가신청한", "내신청", "신청한목록",
    "신청해놨", "신청해놓", "신청해둔", "신청해뒀", "지원해놨", "지원해놓", "지원해둔", "지원해뒀",  # [AI 추가] 261115
    "내가함께할", "제가함께할", "함께하기로한", "내가도와주기로", "제가도와주기로",  # [AI 추가] 261115
]
def is_my_application_request(text: str) -> bool:
    return any(keyword in fast_text(text) for keyword in MY_APPLICATION_KEYWORDS)

# 내가 모집한 품앗이 조회 요청 키워드 (E-10 「내가 모집한 일」 탭) [AI 추가] 261115
# 「내가 모집한 품앗이 결과 보고할래」는 결과 보고라서 결과·보고 말이 있으면 뺀다. 이 목록에 없는 말은 Jev(PUMASI_MY_REQUEST_LIST)가 맡는다.
MY_REQUEST_KEYWORDS = ["내가모집한", "제가모집한", "내가올린", "제가올린", "내모집", "모집해놓은", "모집해놨", "모집해둔"]
MY_REQUEST_EXCLUDE_RE = re.compile(r"결과|보고|누가왔|누구왔|다끝났")
def is_my_request_request(text: str) -> bool:
    t = fast_text(text)
    return any(keyword in t for keyword in MY_REQUEST_KEYWORDS) and not MY_REQUEST_EXCLUDE_RE.search(t)

# 지원 취소 의사 키워드 ("내가 지원한 거 취소할래" 가 지원 내역 조회로 가지 않도록)
APPLICATION_CANCEL_KEYWORDS = ["취소", "안 할래", "안할래", "빠질래"]

# 목록·지원·취소 요청에 공통으로 붙는, 조건이 아닌 말
PUMASI_FAST_COMMON_WORDS = (
    "품앗이", "일손", "일거리", "할일", "필요한일", "도울일", "도와줄일", "도움", "목록", "리스트", "내역",
    "좀", "거", "것", "꺼", "걸", "그", "요", "지금", "현재", "전체", "전부", "모든", "무슨", "어떤", "뭐", "뭔", "뭐가",
    "있어요", "있어", "있나요", "있나", "있니", "있는지", "있는", "있으면",
    "보여주세요", "보여줘요", "보여줘", "보여줄래", "볼래", "보자", "봐", "알려주세요", "알려줘요", "알려줘", "줘", "주세요",
    "할수있는", "하는", "나도", "저도", "내가", "제가", "내", "제", "하나",
    "다시",  # [AI 추가] 261012 "다시 목록 보여줘" (끝난 일 뒤의 '다시'는 PUMASI_DONE_ACTIONS 에서 먼저 본다)
)
# 목록·내 지원 내역 보기 ("품앗이 뭐 있어?", "내가 지원한 내역 보여줘")
PUMASI_FAST_LIST_RE = _fast_words(
    *PUMASI_FAST_COMMON_WORDS,
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "필요한", "도와줄", "도울",
    "함께할일", "함께할", "모집한", "올린",  # [AI 추가] 261115 「내가 함께할 일 뭐 있어?」 「내가 모집한 품앗이」는 조건 없는 말
)
# 일반 지원 의사 ("품앗이 지원하고 싶어", "일손 좀 돕고 싶어", "나도 품앗이 참여할래")
PUMASI_FAST_APPLY_WORDS = (
    "지원하고싶어요", "지원하고싶어", "지원하고싶다", "지원하고싶은데", "지원할래요", "지원할래", "지원할게요", "지원할게",
    "지원해볼래", "지원하려고", "지원하기", "지원",
    "참여하고싶어요", "참여하고싶어", "참여하고싶다", "참여할래요", "참여할래", "참여할게요", "참여할게", "참여",
    "신청하고싶어", "신청할래", "신청할게", "신청",
    "돕고싶어요", "돕고싶어", "돕고싶다", "돕고싶은데", "도와줄래", "도와줄게", "도와주고싶어", "도와드릴게", "돕기",
    "하고싶어요", "하고싶어", "하고싶다", "하고싶은데", "할래요", "할래", "할게요", "할게", "해볼래",
    "갈게요", "갈게", "갈께", "갈래요", "갈래",  # [AI 추가] 261120 「풀 뽑는 거 갈게」·「26일 거 갈게」 (keywords.py PUMASI_APPLY_RE 와 같게)
)
PUMASI_FAST_APPLY_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_APPLY_WORDS)
# 일반 지원 취소 의사 ("품앗이 지원한 거 취소할래", "취소할 수 있는 품앗이 지원 있으면 보여줘")
PUMASI_FAST_APPLY_SELECT_RE = _fast_words(
    *SELECT_COMMON_WORDS,
    "할게요", "할게", "할께", "할래요", "할래", "하겠습니다", "하겠어", "할거야", "하자",
    "지원", "지원할게", "지원할래", "지원해줘", "참여", "참여할게", "참여할래", "신청", "신청할게",
    "지원하고싶어요", "지원하고싶어", "참여하고싶어", "신청하고싶어",
)

PUMASI_FAST_CANCEL_WORDS = (
    "지원한", "신청한", "참여한", "지원", "신청", "참여", "하겠다고한", "한다고한",
    "취소하고싶어", "취소할래요", "취소할래", "취소할게요", "취소할게", "취소해줘", "취소해주세요", "취소해", "취소할수있는",
    "취소하려고", "취소", "빼줘", "뺄래", "빠질래", "안할래", "안할게",
)
PUMASI_FAST_CANCEL_RE = _fast_words(*PUMASI_FAST_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)
PUMASI_FAST_CANCEL_SELECT_RE = _fast_words(*SELECT_COMMON_WORDS, *PUMASI_FAST_CANCEL_WORDS)

# [AI 추가] 261119 이미 지원한 품앗이 (화면에서 손으로 신청한 뒤 「응」 등)
def already_applied(member_id: str, help_request_id: str) -> bool:  # 내 지원 내역에 이 품앗이의 지원(APPLIED)이 있는지. 못 불러오면 False
    result = fetch_my_pumasi_application_list(member_id)
    if not result.get("success"):
        return False
    return any(
        item.get("help_request_id") == help_request_id and (item.get("status") or {}).get("code") == "APPLIED"
        for item in result.get("data") or []
    )

def apply_duplicate_response(help_request_id: str) -> dict:
    return {
        "response": "이미 이 품앗이에 지원하셨어요.",
        "action": "PUMASI_APPLY_DUPLICATE",
        "help_request_id": help_request_id,
    }

# [AI 추가] 261120 FE 확인 부탁 261119 2번: 할 일이 같은 모집이 날짜만 다르게 여러 건일 때 (「풀 뽑는 거 갈게」 -> 11/23·11/26)
def same_task_pumasi(picked: dict, items: list[dict]) -> list[dict]:  # [AI 추가] 261120 할 일 이름이 같은 모집들 (띄어쓰기 무시)
    task = compact(picked.get("task"))  # 기준이 되는 할 일 이름 (공백 뺀 것: 「풀 뽑기」 -> 「풀뽑기」)
    return [item for item in items if compact(item.get("task")) == task]  # 이름이 똑같은 것만 (「고추밭 풀 뽑기」처럼 일부만 같은 건 뺀다)

def names_pumasi(text: str, item: dict) -> bool:  # [AI 추가] 261120 말에 그 모집의 날짜(「11월 26일」·「26일」)나 장소가 들어 있는지
    text = compact(text)  # 사용자 말 (공백 뺀 것)
    day = str(item.get("work_date") or "")[:10]  # 모집 날짜 "YYYY-MM-DD"
    try:
        d = datetime.fromisoformat(day)
        days = (day, f"{d.month}월 {d.day}일", f"{d.day}일")  # 그 날짜를 말할 수 있는 모양들: 「2026-11-26」·「11월26일」·「26일」
    except ValueError:
        days = ()  # 날짜를 읽을 수 없으면 날짜로는 짚지 않은 것으로 본다
    place = compact(item.get("place"))  # 모집 장소 (공백 뺀 것)
    return any(compact(x) in text for x in days) or bool(place and place in text)  # 날짜나 장소 중 하나라도 말에 있으면 True = 이 모집을 짚어 말함

def same_task_dates_question(items: list[dict]) -> Optional[str]:  # [AI 추가] 261120 「11월 23일, 11월 26일 중 언제 가실까요?」
    """후보가 모두 같은 할 일이고 날짜가 서로 다르면 날짜로 묻는다. 아니면 None (번호·이름으로 묻는다)."""
    if len(items) < 2 or len({compact(item.get("task")) for item in items}) != 1:  # 후보가 1건 이하이거나 할 일이 서로 다르면 날짜로 물을 수 없다
        return None
    days = [str(item.get("work_date") or "")[:10] for item in items]  # 후보들의 날짜 (목록 순서 그대로)
    if len(set(days)) != len(days) or not all(valid_day(day) for day in days):  # 같은 날이 겹치거나 읽을 수 없는 날짜가 있으면 날짜만으로 못 고른다
        return None
    return f"{', '.join(korean_day(day) for day in days)} 중 언제 가실까요?"  # 「11월 23일, 11월 26일 중 언제 가실까요?」 (목록 번호 순서와 같은 순서)


# 로그인 회원의 품앗이 지원 내역 조회
def fetch_my_pumasi_applications(
    member_id: str, 
    session_token: str | None = None, 
) -> list[dict]:
    # [백엔드 수정] 비회원(member_id 없음)은 지원 내역이 없다. 회원 전용 API 를 호출하지 않는다.
    if not member_id:
        return {
            "success": False,
            "user_sentences": ["본인 확인을 하신 뒤에 볼 수 있어요."],
        }

    # 모의 데이터 사용
    if settings.use_mock:
        return {
            "success": True,
            "data": [
                application.copy()
                for application in MOCK_PUMASI_HELP_APPLICATION
                if application.get("applicant_member_id") == member_id
            ],
        }
    
    # 백엔드 연동
    headers = auth_headers()

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"
    try:
        response = requests.get(
            f"{settings.backend_base_url}/help-applications",
            # [백엔드 수정] 회원은 세션 토큰으로 정해지므로 member_id 는 보내지 않는다
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )

        # [백엔드 수정] check_response 는 성공이면 응답 객체를(성공 응답은 bool 로 True 라서 오류로 오인됨),
        # 실패면 BackendUserError 를 던진다. 반환값을 오류로 보지 않고 예외로 받아 사용자 문장으로 바꾼다.
        try:
            check_response(response)
        except BackendUserError as e:
            return {"success": False, "user_sentences": [e.message]}

        return {
            "success": True, 
            "data": response.json(), 
        }

    except requests.RequestException:
        return {
            "success": False,
            "user_sentences": [
                "품앗이 지원 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."
            ],
        }

# 모의 데이터용 지원 상태 이름 (백엔드 명세 코드와 같게: 내부 CONFIRMED -> APPLIED)
MOCK_APPLICATION_STATUS_LABELS = {
    "APPLIED": "지원 완료",
    "CANCELLED": "지원 취소",
    "ATTENDED": "참여 완료",
    "NO_SHOW": "불참",
}

# 로그인 회원의 품앗이 지원 내역 보기용 조회 (API MVP-10 /me/help-applications)
# 모집 정보(작업 내용·작업일·장소)와 지원 상태 이름이 함께 와서, 모집이 마감·종료돼도 내역을 보여줄 수 있다.
def fetch_my_pumasi_application_list(member_id: str) -> dict:
    if not member_id:
        return {
            "success": False,
            "user_sentences": ["본인 확인을 하신 뒤에 볼 수 있어요."],
        }

    # 모의 데이터 사용
    if settings.use_mock:
        items = []
        for application in MOCK_PUMASI_HELP_APPLICATION:
            if application.get("applicant_member_id") != member_id:
                continue

            request = next(
                (
                    r for r in MOCK_PUMASI_HELP_REQUEST_LIST
                    if r.get("help_request_id") == application.get("help_request_id")
                ),
                None
            )
            if request is None:
                continue

            code = application.get("application_status")
            code = "APPLIED" if code == "CONFIRMED" else code
            items.append({
                "application_id": application.get("application_id"),
                "help_request_id": request["help_request_id"],
                "task": request["task"],
                "work_date": request["work_date"],
                "time_slot": request["time_slot"],
                "place": request["place"],
                "status": {
                    "code": code,
                    "label": MOCK_APPLICATION_STATUS_LABELS.get(code, code),
                },
            })

        return {"success": True, "data": items}

    # 백엔드 연동
    try:
        response = requests.get(
            f"{settings.backend_base_url}/me/help-applications",
            params={"limit": 100},
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )

        try:
            check_response(response)
        except BackendUserError as e:
            return {"success": False, "user_sentences": [e.message]}

        return {
            "success": True,
            "data": response.json().get("items", []),
        }

    except requests.RequestException:
        return {
            "success": False,
            "user_sentences": [
                "품앗이 지원 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."
            ],
        }

# # 품앗이 요청 # #
# 로그인 회원이 모집한 품앗이 조회 (API MVP-19 /me/help-requests) [AI 추가] 261115
def fetch_my_pumasi_request_list(member_id: str) -> dict:
    if not member_id:
        return {
            "success": False,
            "user_sentences": ["본인 확인을 하신 뒤에 볼 수 있어요."],
        }

    # 모의 데이터 사용 (모의 모집에 요청자가 적혀 있는 것만)
    if settings.use_mock:
        return {
            "success": True,
            "data": [
                r.copy() for r in MOCK_PUMASI_HELP_REQUEST_LIST
                if r.get("requester_member_id") == member_id
            ],
        }

    # 백엔드 연동
    try:
        response = requests.get(
            f"{settings.backend_base_url}/me/help-requests",
            params={"limit": 100},
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )

        try:
            check_response(response)
        except BackendUserError as e:
            return {"success": False, "user_sentences": [e.message]}

        return {
            "success": True,
            "data": response.json().get("items", []),
        }

    except requests.RequestException:
        return {
            "success": False,
            "user_sentences": [
                "모집한 품앗이를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."
            ],
        }

def answer_text(text: str) -> str:  # 공백과 문장부호를 지우는 정리 함수. 단, 날짜·시각에 쓰는 - . / : 는 남긴다.
    return re.sub(r"[^0-9A-Za-z가-힣\-./:]", "", text or "")

# 모집 시작 발화에 모집 정보(slot)가 있는지 [AI 추가] 261012
# 이 노드에 왔다면 의도는 이미 PUMASI_REQUEST 로 정해졌다. 그래서 '모집해줘' 같은 서술어는 따로 알아들을 필요가 없고,
# 서술어 앞에 일반 명사(품앗이·사람·일손…)만 있으면 날짜·장소·할 일·인원 같은 값이 없는 것이다 -> GPT 추출을 건너뛴다.
# 모르는 말이 하나라도 남으면(고추, 밭일, 청소, 내일, 두 명…) 값일 수 있으므로 기존대로 GPT 로 뽑는다.
PUMASI_REQUEST_GENERIC_RE = _fast_words("품앗이", "사람", "일손", "도우미", "도와줄", "도울", "하나", "좀")
# 모집하다·구하다·찾다·등록하다·올리다·부르다·요청하다 + 짧은 맺음말 ("모집해줘", "구해야겠어", "등록할래요")
PUMASI_REQUEST_PREDICATE_RE = re.compile(r"(?:모집|구해|구하|구합|구할|찾아|등록|올려|불러|요청)(?:[가-힣]{0,6}?(?:줘|요|래|게|자|어|다|까|해))?")
# 준비물이 없다는 답 ("없어", "필요 없어", "준비물은 따로 없어", "안 해도 돼")
REQUEST_EQUIPMENT_NONE_RE = re.compile(r"(?:(?:준비물|도구|장비|그런거|따로|딱히|별로|아무것도)(?:은|는|도|이|가)?)*(?:필요)?(?:없|안해도|안챙겨도|안가져와도)[가-힣]{0,4}")

def has_request_slot_cue(text: str) -> bool:
    """모집 시작 발화에 날짜·장소·할 일·장비·인원 후보가 될 말이 있으면 True."""
    rest = PUMASI_REQUEST_GENERIC_RE.sub("", fast_text(text))
    if FILTER_WHEN_WHERE_RE.search(rest):  # 날짜·시간대·장소 표현이 서술어에 붙어 있는 경우 ("모집해줘내일")
        return True
    return not PUMASI_REQUEST_PREDICATE_RE.fullmatch(rest)

# 값 뒤에 붙는 조사와 맺음말 ("10월 20일이요", "오전에 해줘", "2명 정도", "18일까지 받을게")
# [AI 수정] 261016 서술어 뒤는 어미에 쓰이는 글자만 허용한다. 아무 글자나 받으면 "하우스에서", "와룡리" 같은
# 장소가 서술어(하·와)로 읽혀 함께 말한 장소·할 일이 버려졌다. 맺음말이 아니면 None -> Jev/GPT 가 모두 뽑는다.
REQUEST_ANSWER_ENDING = r"[줘주줄세요야지게께래자어아다고서라봐도면려기을는니까죠습시드릴거예에이겠돼해할합하될데네나볼음함]{0,4}"
REQUEST_ANSWER_TAIL_RE = re.compile(
    r"(?:은|는|이|가|을|를|에|로|으로|만|정도|까지|부터)?"
    r"(?:(?:이|이에|에|예)?요|입니다|이야|야|(?:해|하|할|합|받|부탁|와|도와|필요|모집|구해|있|바꿔|바꾸|변경)" + REQUEST_ANSWER_ENDING + r")?"
)
REQUEST_NEGATION_RE = re.compile(r"안|말|아니|못|않|싫|지마")
# 모집 정보가 없는 말 ("그대로 등록해", "응", "알아서 해줘", "뭐라고?"): Jev 가 OTHER 로 봤을 때 이런 말뿐이면 GPT 없이 다시 묻는다 [AI 추가] 261016
# 모르는 말이 하나라도 남으면 다른 항목의 값일 수 있으므로 GPT 로 뽑는다
REQUEST_NO_VALUE_RE = _fast_words(
    "응", "어", "네", "예", "그래", "그럼", "좋아", "맞아", "그대로", "그냥", "알아서", "빨리", "얼른", "어서",
    "등록", "올려줘", "올려", "모집", "뭐라고", "뭐", "다시", "말해줘", "몰라", "글쎄", "해줘", "줘",
)

def is_request_no_value(text: str) -> bool:
    rest = REQUEST_NO_VALUE_RE.sub("", fast_text(text))
    return not rest or bool(REQUEST_ANSWER_TAIL_RE.fullmatch(rest))


def take_request_time_slot(t: str):  # 품앗이 진행 시간 : ({"time_slot": ...}, 나머지) 또는 None
    matches = list(REQUEST_TIME_SLOT_RE.finditer(t))
    codes = {REQUEST_TIME_SLOTS[m.group(0)] for m in matches}
    if len(codes) != 1:
        return None
    code = codes.pop()
    rest = REQUEST_TIME_SLOT_RE.sub("", t)
    return {"time_slot": {"code": code, "label": TIME_SLOT_LABELS[code]}}, rest

def take_request_headcount(t: str, expected: bool):  # ({"headcount": n}, 나머지) 또는 None
    matches = list(REQUEST_HEADCOUNT_RE.finditer(t))
    with_unit = [m for m in matches if m.group("u1") or m.group("u2")]
    # 묻는 중이 아니면 '명/사람'이 붙은 것만 인원으로 본다. 묻는 중이면 "둘이요", "3" 도 인원이다
    candidates = with_unit if (with_unit or not expected) else matches
    if len(candidates) != 1:
        return None
    m = candidates[0]

    if m.group("n"):
        count = int(m.group("n"))
    else:
        word = m.group("k")
        tens = next((v for k, v in KOREAN_COUNT_TENS.items() if word.startswith(k)), 0)
        unit_word = word[len(next((k for k in KOREAN_COUNT_TENS if word.startswith(k)), "")):]
        count = tens + KOREAN_COUNT_UNITS.get(unit_word, 0)

    if count < 1:
        return None
    return {"headcount": count}, t[:m.start()] + t[m.end():]

# [AI 추가] 261125 사용자 이름 불러오기. 모집 장소를 "우리 집"이라고 하면 누구 집인지 모르니 이름을 넣는다. API-MBR-10 GET /me/profile 의 display_name
# 이름은 장소를 알아듣는 데만 쓰는 보조 정보라 못 불러와도 모집은 계속한다 (None).
def fetch_my_display_name() -> str | None:
    if settings.use_mock:
        return None

    try:
        response = requests.get(
            f"{settings.backend_base_url}/me/profile",
            headers=auth_headers(),
            timeout=settings.backend_timeout
        )
        check_response(response)
    except (requests.RequestException, BackendUserError):
        return None

    return response.json().get("display_name") or None

# 품앗이 인원 모집하기
def create_pumasi_request(request: dict, session_token: str | None = None) -> dict:
    work_times = {
        field: request[field] for field in ("start_time", "end_time") if field in request
    }
    
    # 모의 데이터 사용
    if settings.use_mock:
        max_id = 0

        for item in MOCK_PUMASI_HELP_REQUEST_LIST:
            request_id = item.get("help_request_id", "")

            if request_id.startswith("HR"):
                try:
                    number = int(request_id[2:])
                    max_id = max(max_id, number)
                except ValueError:
                    pass

        new_request_id = f"HR{max_id + 1:03d}"

        new_request = {
            "help_request_id": new_request_id,
            "request_version": 1,
            "work_date": request["work_date"],
            "time_slot": request["time_slot"],
            **work_times,
            "place": request["place"],
            "task": request["task"],
            "equipment": request["equipment"],
            "headcount": request["headcount"],
            "applied_count": 0,
            "request_status": {
                "code": "RECRUITING",
                "label": "모집 중"
            },
            # [AI 수정] 261030 지원 마감은 묻지 않는다. 백엔드와 같은 규칙(작업일 전날 18:00)
            "apply_deadline_at": f"{date.fromisoformat(request['work_date']) - timedelta(days=1)}T18:00:00+09:00"
        }

        MOCK_PUMASI_HELP_REQUEST_LIST.append(new_request)

        return {
            "success": True,
            "request": new_request
        }
    
    # 백엔드 연동
    # [백엔드 수정] 세션 토큰 + 단말 키. 인자로 받은 session_token 이 있으면 그 값을 우선한다.
    headers = auth_headers()

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"

    response = requests.post(
        f"{settings.backend_base_url}/help-requests",
        json={
            "work_date": request["work_date"],
            "time_slot": request["time_slot"],
            **work_times,
            "place": request["place"],
            "task": request["task"],
            "equipment": request["equipment"],
            "headcount": request["headcount"],
        },  # [AI 수정] 261030 apply_deadline_at 보내지 않기로 (백엔드가 작업일 전날 18:00 으로 정한다)
        headers=headers,
        timeout=settings.backend_timeout
    )

    check_response(response)  # [백엔드 수정] 회원 전용/검증 오류는 사용자 문장(BackendUserError)으로

    return {
        "success": True,
        "request": response.json()
    }

# 사용자가 품앗이 지원할 때 기존에 지원했던 품앗이와 시간대가 겹치는지 확인
def fetch_my_confirmed_pumasi_schedule(member_id: str) -> list[dict]:
    # [백엔드 수정] 비회원은 확정된 일정이 없다
    if not member_id:
        return []

    # 모의 데이터 사용
    if settings.use_mock:
        all_pumasi = fetch_pumasi_list()

        # [백엔드 수정] 반환값이 {success, data} 로 바뀌어서 data 만 꺼낸다
        applications = fetch_my_pumasi_applications(member_id).get("data", [])

        result = []

        for application in applications:
            if application.get("application_status") != "CONFIRMED":
                continue

            request = next(
                (
                    item
                    for item in all_pumasi
                    if item["help_request_id"]
                    == application["help_request_id"]
                ),
                None
            )

            if request:
                result.append({  # 260924 수정
                    **request,
                    "application_id": application["application_id"]
                })

        return result
    
    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/help-applications/my",
        params={
            "status": "CONFIRMED"  # [백엔드 수정] member_id 는 세션으로 정해지므로 보내지 않음
        },
        headers=auth_headers(),
        timeout=settings.backend_timeout
    )

    check_response(response)
    return response.json()

def change_pumasi_application(
    member_id: str,
    ### 백엔드 확인 필요 ###
    old_application_id: str,  # 기존 지원 내역
    new_help_request_id: str,  # 새로 지원할 내역
    request_version: int,  # 지원서 버전
    ### 백엔드 확인 필요 ###
    session_token: str | None = None
) -> dict:  # 260924 추가 : 품앗이 지원 사항 교체 목적
    # 모의 데이터 사용
    if settings.use_mock:

        # 기존 CONFIRMED 지원 찾기
        old_application = next(
            (
                application
                for application in MOCK_PUMASI_HELP_APPLICATION
                if application["application_id"] == old_application_id
                and application["applicant_member_id"] == member_id
                and application["application_status"] == "CONFIRMED"
            ),
            None
        )

        if old_application is None:
            return {
                "success": False,
                "message": "기존 품앗이 지원을 찾을 수 없습니다."
            }

        # 새로 지원할 모집 건 찾기
        new_request = next(
            (
                request
                for request in MOCK_PUMASI_HELP_REQUEST_LIST
                if request["help_request_id"] == new_help_request_id
            ),
            None
        )

        if new_request is None:
            return {
                "success": False,
                "message": "새 품앗이 모집을 찾을 수 없습니다."
            }

        # 변경 전에 먼저 검증
        if (
            new_request["request_status"]["code"] != "RECRUITING"
            or new_request["applied_count"] >= new_request["headcount"]
        ):
            return {
                "success": False,
                "message": "새 품앗이에 현재 지원할 수 없습니다."
            }

        old_request = next(
            (
                request
                for request in MOCK_PUMASI_HELP_REQUEST_LIST
                if request["help_request_id"]
                == old_application["help_request_id"]
            ),
            None
        )

        if old_request is None:
            return {
                "success": False,
                "message": "기존 품앗이 모집 정보를 찾을 수 없습니다."
            }

        # 여기까지 모두 검증한 후 변경
        now = datetime.now().astimezone().isoformat()

        old_application["application_status"] = "CANCELLED"
        old_application["cancelled_at"] = now
        old_application["updated_at"] = now

        old_request["applied_count"] = max(0, old_request["applied_count"] - 1)
        old_request["request_version"] += 1

        # 정원이 다시 비면 모집 중으로 변경  260924 추가
        if old_request["applied_count"] < old_request["headcount"]:
            old_request["request_status"] = {
                "code": "RECRUITING",
                "label": "모집 중"
            }

        new_application = {
            "application_id": (
                f"HA{len(MOCK_PUMASI_HELP_APPLICATION) + 1:03d}"
            ),
            "help_request_id": new_help_request_id,
            "applicant_member_id": member_id,
            "applied_request_version": new_request["request_version"],
            "application_status": "CONFIRMED",
            "note": None,

            # 어떤 지원을 교체한 것인지 기록
            "replaced_application_id": old_application_id,

            "cancelled_at": None,
            "applied_at": now,
            "updated_at": now,
        }

        MOCK_PUMASI_HELP_APPLICATION.append(new_application)

        new_request["applied_count"] += 1
        new_request["request_version"] += 1

        if new_request["applied_count"] >= new_request["headcount"]:
            new_request["request_status"] = {
                "code": "FULL",
                "label": "모집 완료"
            }

        return {
            "success": True,
            "application": new_application
        }

    # 백엔드
    # [백엔드 수정] 세션 토큰 + 단말 키
    headers = auth_headers()

    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"

    response = requests.post(
        f"{settings.backend_base_url}/help-applications/change",
        json={
            "member_id": member_id,
            "old_application_id": old_application_id,
            "new_help_request_id": new_help_request_id,
            "request_version": request_version
        },
        headers=headers,
        timeout=settings.backend_timeout
    )

    # 404 / 409는 마감, 기한 경과, 중복 지원, 버전 불일치 등 사용자에게 안내할 수 있는 업무 오류 (260924 추가)
    # [백엔드 수정] 401/403(회원 전용, 세션 문제)도 안내 문장이 오므로 같은 방식으로 처리
    if response.status_code in (401, 403, 404, 409):
        error_data = response.json()

        return {
            "success": False,
            "error_code": error_data.get("error_code"),
            "user_sentences": error_data.get("user_sentences") or [],
            "message": error_data.get("message")
        }

    # 그 외 HTTP 오류
    response.raise_for_status()

    return {
        "success": True,
        "application": response.json()
    }

# 의도 변경 (260924) : 단순 품앗이 취소 기능 (지원 교체에서는 사용하지 않기로)
def cancel_existing_pumasi_application(state: AppState, help_request_id: str):
    member_id = state.get("member_id")

    # 모의 데이터 사용
    if settings.use_mock:
        cancelled = False

        for application in MOCK_PUMASI_HELP_APPLICATION:
            if (
                application["applicant_member_id"] == member_id
                and application["help_request_id"] == help_request_id
                and application["application_status"] == "CONFIRMED"
            ):
                application["application_status"] = "CANCELLED"
                cancelled = True
                break

        if not cancelled:
            return {
                "success": False
            }

        # 기존 모집 건 applied_count 감소
        for request in MOCK_PUMASI_HELP_REQUEST_LIST:
            if request["help_request_id"] == help_request_id:
                request["applied_count"] = max(
                    0,
                    request["applied_count"] - 1
                )
                request["request_version"] += 1
                break

        return {
            "success": True
        }

    # 백엔드 연동
    # 현재 CONFIRMED 지원 내역 조회
    # [백엔드 수정] 반환값이 {success, data} 로 바뀌어서 data 만 꺼낸다
    applications = fetch_my_pumasi_applications(member_id).get("data", [])

    target_application = next(
        (
            application
            for application in applications
            if application["help_request_id"] == help_request_id
            and application["application_status"] == "CONFIRMED"
        ),
        None
    )

    if target_application is None:
        return {
            "success": False,
            "message": "취소할 기존 품앗이 지원 내역을 찾지 못했습니다."
        }

    application_id = target_application["application_id"]

    # 실제 endpoint는 백엔드 API 명세 확정 후 변경
    response = requests.post(  # 260924 수정
        f"{settings.backend_base_url}/help-applications/{application_id}/cancellations",  # 260924 수정
        headers=auth_headers(),  # [백엔드 수정] 세션 토큰 + 단말 키 (member_id 는 세션으로 정해짐)
        timeout=settings.backend_timeout
    )

    check_response(response)  # [백엔드 수정]

    return {
        "success": True,
        "application_id": application_id
    }
