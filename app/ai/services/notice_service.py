from typing import Optional  # [백엔드 수정] 261013 — shown_notices·load_notice_list 등이 쓰는데 빠져 있었음
import requests

from app.ai.state import AppState  # [백엔드 수정] 261013 — 위와 같은 이유로 빠져 있었음
from app.core.config import settings
from app.ai.services.backend_client import (
    auth_headers,  # [백엔드 수정]
    check_response,  # [AI 추가] 260925
    BackendUserError,  # [백엔드 추가] 261125 — save_news
)
from app.ai.mocks.mock_data import (
    MOCK_NOTICE_LIST,
    MOCK_NOTICE_VERSIONS,
    NOTICE_SOURCE_LOCAL_GOV,  # [AI 추가] 260929
    NOTICE_SOURCE_VILLAGE_HEAD,  # [AI 추가] 260929
    MOCK_WELFARE_PROGRAMS  # [AI 추가] 261030
)


# 공지 분류 코드 -> 이름 (백엔드 app/api/notice.py 의 CATEGORY_LABELS 와 같게 유지) [AI 추가] 260929
# 백엔드는 분류 이름(label)을 주므로 모의 데이터도 이름으로 맞춘다. "복지 공지만" 같은 분류 검색에 쓴다.
NOTICE_CATEGORY_LABELS = {
    "BUS": "버스 시간",
    "WELFARE": "복지 혜택",
    "NOTICE": "공지사항",
    "LOCAL": "지역별 소식",
}

# 공지 출처 코드 -> 이름. "이장님 공지만" 같은 출처 검색과 목록 안내에 쓴다 [AI 추가] 260929
NOTICE_SOURCE_LABELS = {
    NOTICE_SOURCE_LOCAL_GOV: "지자체",
    NOTICE_SOURCE_VILLAGE_HEAD: "마을이장",
}

def source_tag(notice: dict) -> str:  # 공지 카테고리. [AI 추가] 260929
    label = NOTICE_SOURCE_LABELS.get(notice.get("noticeSource"))
    return f"[{label}] " if label else ""  # 예: "[마을이장] " — 출처를 모르면 빈 문자열 ""

# village_info_agent_node 가 발화를 해석해 이번 턴에 내린 결정을 다음 노드(browse_notices·question_notice)에 넘기는 값들의 키
# village_info_agent_node는 무엇을 할지 정하기만 하고 응답을 만들지 않음: 실제로 목록을 읽어 주거나 공지 상세를 불러오는 건 다음 노드인 browse_notices와 question_notice가
NOTICE_TURN_KEYS = (
    "query",  # 검색 조건(NoticeSearchQuery)
    "target",  # 사용자가 가리킨 공지 한개의 noticeId.
    "candidates",  # 하나로 못 정했을 때 다시 물을 후보 공지들
    "save_target",  # [AI 추가] 261125 저장할 공지·복지 {"type": NOTICE|WELFARE, "id"} (「이 소식 저장할래」)
    "target_version",  # 이전/다음 공지의 버전 번호
    "nav_edge",  # 이전이나 다음 공지로 이동하지 못한 이유: first(맨 첫번째 공지), last(맨 마지막 공지), no_current(보고있던 공지 없음)
    "welfare_target",  # [AI 추가] 261116 통합 검색 결과에서 번호로 고른 복지 사업 programId (welfare_detail 이 번호로 다시 세지 않고 이 ID 로 연다) / 복지 상세(W-02)에서 질문받은 사업 (welfare_question)
)

# [AI 추가] 261116 FE-F09 통합 검색 결과(news_items)가 지금 번호 기준인지. 기준이면 그 목록, 아니면 None
# 한 분류 목록 화면(C-06·C-07·W-01·W-03)으로 옮겼거나, 화면이 보낸 지금 쪽 항목(visible_ids)이 통합 목록 밖이면 다른 목록을 보는 것
def current_news_items(state: AppState, notice_context: dict) -> Optional[list[dict]]:
    items = notice_context.get("news_items")  # 지난 통합 검색(browse_news_search)이 기억해 둔 목록 [{type, id, data}]
    
    if not items or source_on_screen(state) or welfare_on_screen(state):  # 기억해 둔 통합 목록이 없거나, 한 분류 목록 화면(지자체 C-06·이장 C-07 / 복지 W-01·W-03)으로 옮겼으면
        return None  # 통합 목록 기준 아님 -> None
    
    ids = {item["id"] for item in items}  # 통합 목록에 든 공지·복지 ID
    
    if (visible := visible_on_screen(state)) and not all(i in ids for i in visible):  # 화면이 지금 쪽 항목(visible_ids)을 보냈는데 통합 목록 밖 ID 가 섞여 있으면
        return None  # 다른 목록을 보고 있다 (안 보냈으면 그대로 통합 목록 기준) -> None
    
    return items  # 지금도 통합 목록을 보고 있다 -> 그 목록 기준으로 번호를 센다

# [AI 추가] 261116 FE-F09 요청 3 — 통합 검색 결과를 화면과 같은 번호로 읽어 주기
NEWS_GROUP_LABELS = {"LOCAL_GOV": "지자체 공지", "VILLAGE_HEAD": "마을이장 공지", "WELFARE": "복지 소식"}  # 화면(Figma S-04u) 분류 제목
NEWS_PAGE_SIZE = 3  # 통합 결과 화면(C-08) 한 쪽에 보이는 건수 (스크롤 없음)
def news_page_speech(items: list[dict], page: int) -> list[str]:  # 그 쪽(0부터) 항목을 분류 이름·전체 번호를 붙여 읽는 문장. 분류마다 한 문장
    # 예: 1쪽 -> ["지자체 공지 1번 노인 건강 교실, 2번 경로당 보수.", "마을이장 공지 3번 노인 교육 안내."]
    start = page * NEWS_PAGE_SIZE
    groups = []  # [[분류 이름, "1번 제목", "2번 제목"], ...]
    for no, item in enumerate(items[start:start + NEWS_PAGE_SIZE], start + 1):  # 번호는 쪽이 바뀌어도 이어진다 (2쪽 첫 줄 = 4번)
        part = f"{no}번 {item['data'].get('title') or ''}"
        if groups and groups[-1][0] == NEWS_GROUP_LABELS[item["type"]]:
            groups[-1].append(part)  # 같은 분류면 이어서 읽는다
        else:
            groups.append([NEWS_GROUP_LABELS[item["type"]], part])  # 분류가 바뀌면(쪽 첫 줄 포함) 분류 이름부터
    return [f"{label} " + ", ".join(parts) + "." for label, *parts in groups]

def news_page_turn_speech(state: AppState, route: str) -> Optional[list[str]]:  # 통합 결과 화면에서 "다음 쪽"·"이전 쪽" -> 넘긴 쪽을 읽는 문장. 통합 결과가 아니면 None
    screen = state.get("screen_context") or {}
    items = current_news_items(state, state.get("notice_context") or {})
    if screen.get("screen") != "C-08" or not items:  # C-08 이 한 분류 검색 결과(공지만)면 지금처럼 화면만 넘긴다
        return None
    page = (screen.get("page") or 0) + (1 if route == "next_page" else -1)  # FE 가 보낸 지금 쪽(0부터) 기준으로 넘긴 쪽
    if page < 0 or page * NEWS_PAGE_SIZE >= len(items):  # 넘길 쪽이 없다 (양끝 안내는 page_edge 가 먼저 한다)
        return None
    return news_page_speech(items, page)

NOTICE_UNCLEAR_MESSAGE = "제가 잘못 알아들었나 봐요. 어떤 소식이 필요하신지 다시 말씀해 주세요."  # [AI 추가] 261011
NOTICE_VIEWED_LIMIT = 3  # 최근에 본 공지를 몇 개까지 기억할지 [AI 추가] 261011
NOTICE_LIST_ERROR = "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요."

# 공지(지자체, 마을이장) 화면
def shown_notices(state: AppState) -> list[dict]:  # 사용자에게 번호를 붙여 보여준 목록 (조건 검색 결과일 수 있다)
    return (state.get("notice_context") or {}).get("items") or state.get("notice_list", [])

# 프론트 NoticeDetailScreen [AI 추가] 261029
NOTICE_DETAIL_SCREENS = {"C-02", "C-03", "C-04", "C-05"}  # 공지 하나를 띄우는 화면: 상세(C-02)·답변(C-03)·답 없음(C-04)·관리자에게 묻기(C-05) — 
def notice_on_screen(state: AppState) -> dict:  # 화면에 띄운 공지 -> 보던 공지 값. 공지 화면이 아니면 {} [AI 추가] 261029
    screen = state.get("screen_context") or {}
    if screen.get("screen") not in NOTICE_DETAIL_SCREENS or not screen.get("record_id"):
        return {}
    return {"current_notice_id": screen["record_id"], "current_notice_version_no": screen.get("version_no")}

# [AI 추가] 261107 출처별 공지 목록 화면. 터치로 연 화면도 "첫 번째 공지"를 그 화면 순서로 센다
SCREEN_NOTICE_SOURCE = {"C-06": "LOCAL_GOV", "C-07": "VILLAGE_HEAD"}  # 지자체 공지 · 마을이장 공지
def visible_on_screen(state) -> list[str]:  # 현재 페이지에 보이는 항목의 id. 위에서 아래로 정렬. 없으면 [] [AI 추가] 261110
    return (state.get("screen_context") or {}).get("visible_ids") or []

def source_on_screen(state: AppState) -> Optional[str]:  # 지금 화면이 출처별 공지 목록이면 그 출처, 아니면 None [AI 추가] 261107
    return SCREEN_NOTICE_SOURCE.get((state.get("screen_context") or {}).get("screen"))


# 복지 화면
# [AI 추가] 261110 복지 목록 화면. 터치로 연 화면도 "첫 번째 거"를 그 화면(지금 쪽) 순서로 센다
# [AI 수정] 261116 복지 검색 결과 화면(W-03)도 복지 목록으로 본다
WELFARE_LIST_SCREENS = {"W-01", "W-03"}  # 복지 목록 · 복지 검색 결과
def welfare_on_screen(state: AppState) -> bool:  # 지금 화면이 복지 목록(검색 결과 포함)이면 True
    return (state.get("screen_context") or {}).get("screen") in WELFARE_LIST_SCREENS

# [AI 추가] 261116 복지 상세 화면(W-02). 터치로 연 복지 사업도 "어디서 해?" 같은 질문을 그 사업에 대한 질문으로 받는다
# 공지 상세(notice_on_screen, C-02~C-05)와는 따로 본다: 복지는 공지 API 가 아니라 복지 API(/welfare-programs)를 쓴다
WELFARE_DETAIL_SCREENS = {"W-02"}  # 복지 상세
def welfare_detail_on_screen(state: AppState) -> Optional[str]:  # 지금 화면이 복지 상세면 그 사업 ID, 아니면 None
    screen = state.get("screen_context") or {}
    if screen.get("screen") not in WELFARE_DETAIL_SCREENS:
        return None
    return screen.get("record_id") or None


def without_turn_keys(notice_context: Optional[dict]) -> dict:  # notice_context 에서 이번 턴에만 쓰는 값(NOTICE_TURN_KEYS)을 뺀 사본
    return {k: v for k, v in (notice_context or {}).items() if k not in NOTICE_TURN_KEYS}

def load_notice_list(state: AppState) -> tuple[list[dict], Optional[dict]]:  # (목록, 오류 응답) — 받아 둔 목록이 있으면 그대로, 없으면 백엔드에서 최근 목록을 받는다. 실패하면 빈 목록 + 오류 응답
    if notices := state.get("notice_list"):
        return notices, None
    try:
        return fetch_notice_list(state.get("session_id"), state.get("session_token")), None
    except BackendUserError as e:  # [AI 수정] 260925
        return [], {"response": e.message, "action": "NOTICE_API_ERROR", "notice_list": []}
    except requests.RequestException:
        return [], {"response": NOTICE_LIST_ERROR, "action": "NOTICE_API_ERROR", "notice_list": []}

def notice_lines(notices: list[dict], with_source: bool = True, with_summary: bool = True) -> list[str]:  # 공지마다 "1. [출처] 제목 — 요약" 한 줄씩 만든다 (사용자에게 읽어 줄 번호 목록) [AI 추가] 261109
    lines = []
    for i, n in enumerate(notices, 1):
        summary = n.get("summary") if with_summary else None  # 요약이 없는 공지는 제목만 [AI 수정] 260929
        tag = source_tag(n) if with_source else ""
        lines.append(f'{i}. {tag}{n.get("title", "")}' + (f' — {summary}' if summary else ""))
    return lines

# ============================================================
# [백엔드 수정] 실제 백엔드 공지 API 연동
# 백엔드 공지 API(API-NTC-01/02)는 세션이 필수이므로
#   쿼리에 session_id, 헤더에 Authorization: Bearer {session_token} 을 요구한다.
# 응답은 snake_case 이고 category 가 {code, label} 객체이므로
# 모델이 쓰는 camelCase 형식(noticeId, versionNo, category, summary ...)으로 변환한다.
# ============================================================
def _backend_notice_headers(session_token: str | None) -> dict:
    # 대화의 세션 토큰 + 단말 키(X-Kiosk-Key)를 함께 보낸다 (backend_client.auth_headers)
    headers = auth_headers()
    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"
    return headers


# 백엔드 응답의 공지 출처 (notice_source: "LOCAL_GOV" | "VILLAGE_HEAD", {code, label} 객체도 받음) [AI 추가] 260929
# 아직 백엔드가 주지 않으면 None (지자체·이장 어느 쪽인지 추측하지 않는다)
def _notice_source(item: dict) -> str | None:
    source = item.get("notice_source")
    return source.get("code") if isinstance(source, dict) else source

def _to_model_notice_item(item: dict) -> dict:  # 백엔드 공지 목록 항목(snake_case) -> 모델이 쓰는 camelCase 공지 [AI 추가] 261109
    category = item.get("category")
    return {
        "noticeId": item["notice_id"],
        "versionNo": item["version_no"],
        "category": category.get("label") if isinstance(category, dict) else category,
        "noticeSource": _notice_source(item),  # [AI 추가] 260929
        "title": item.get("title", ""),
        "summary": item.get("summary") or "",
        "publishStart": item.get("publish_start"),
        "asOf": item.get("as_of"),
        "eventDate": item.get("event_date"),  # 공지 원문에 명시된 일정 [AI 추가] 260929
        "applicationDeadline": item.get("application_deadline"),  # 화면과 같은 마감 임박순 정렬용 [AI 추가] 261029
    }


# 공지 불러오기
def get_mock_notices():  # 모의 데이터 용
    result = []

    for notice in MOCK_NOTICE_LIST:
        if notice["publish_status"] != "PUBLISHED":
            continue

        version = MOCK_NOTICE_VERSIONS.get(notice["notice_id"])

        if not version:
            continue

        result.append({
            "noticeId": notice["notice_id"],
            "versionNo": notice["published_version_no"],
            "category": NOTICE_CATEGORY_LABELS.get(notice["category"], notice["category"]),  # [AI 수정] 260929
            "noticeSource": notice["notice_source"],  # 지자체 / 마을이장 공지 구분 [AI 추가] 260929
            "title": version["title"],
            "summary": version["easy_description"],
            "providerOrg": notice["provider_org"],
            "publishStart": notice["publish_start"],
            "publishEnd": notice["publish_end"],
            "asOf": version["as_of"],
            "eventDate": version["event_date"],  # 공지 원문에 명시된 일정 [AI 추가] 260929
            "applicationDeadline": version["application_deadline"],  # 화면과 같은 마감 임박순 정렬용 [AI 추가] 261029
        })

    return result

def fetch_notice_list(  # 게시 중인 공지 목록 (모의 모드면 모의 데이터, 세션이 없으면 빈 목록) [AI 추가] 261109
    session_id: str | None = None,
    session_token: str | None = None,
    fetch_all: bool = False,  # True: 최근 20건만이 아니라 다음 쪽까지 모두 가져온다 (공지 검색용) [AI 추가] 260929
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notices()

    # [백엔드 수정] 세션이 없으면 백엔드 공지 API 를 호출할 수 없으므로 빈 목록 반환
    if not session_id or not session_token:
        return []

    # 백엔드 연동
    items = []  # 불러올 공지를 모으는 리스트
    cursor = None  # 다음에 요청할 쪽의 위치. 처음엔 None이라서 cursor 없이 첫 쪽을 요청하고, 그 뒤로는 응답의 next_cursor(예: "20", "40")로 바꿔 가며 다음 쪽을 요청
    seen_cursors = set()  # [AI 추가] 261029  이미 요청한 cursor를 적어 두는 기록. 백엔드 오류로 같은 next_cursor가 다시 오면 같은 쪽을 끝없이 요청하게 되는 상황 방지 목적

    # [AI 수정] 261029 10쪽(200건) 상한을 없애고 다음 쪽이 없을 때까지 읽는다. 같은 쪽을 다시 주면 멈춘다
    while True:
        response = requests.get(
            f"{settings.backend_base_url}/notices",
            # [백엔드 수정] 명세 v15: 세션은 Authorization 헤더만으로 확인한다(session_id 쿼리 불필요).
            # 기본 4개씩 주므로 모델이 목록 전체를 보도록 limit 를 크게 보낸다.
            params={"limit": 20, **({"cursor": cursor} if cursor else {})},
            headers=_backend_notice_headers(session_token),
            timeout=settings.backend_timeout
        )

        check_response(response)  # [AI 수정] 260925 — [백엔드 확인] 260929: 이 한 줄이 아래 옛 주석들을 대체함

        data = response.json()
        items.extend(_to_model_notice_item(i) for i in data.get("items", []))
        cursor = data.get("next_cursor")
        if not fetch_all or not cursor or cursor in seen_cursors:  # [AI 수정] 261029
            break
        seen_cursors.add(cursor)  # [AI 추가] 261029

    return items


# ============================================================
# [백엔드 추가] 261029 — 복지 질문은 공지(WELFARE 분류)가 아니라 이 API를 본다.
# 화면(W-01, WelfareScreen.jsx)도 같은 API(/api/welfare-programs)로 채워지므로
# 이제 AI가 말하는 내용과 화면 내용이 같은 데이터를 본다. (팀 결정 2026-10-29)
# ============================================================
WELFARE_LIST_ERROR = "복지 정보를 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요."

# 복지 목록·상세 [AI 수정] 261030 program_id 가 없으면 목록, 있으면 그 사업의 상세 (번호로 고른 복지 사업을 읽어 줄 때)
def get_mock_welfare_programs(program_id: str | None = None):  # 모의 데이터 용
    if program_id is None:
        return [dict(p) for p in MOCK_WELFARE_PROGRAMS]
    p = next((p for p in MOCK_WELFARE_PROGRAMS if p["programId"] == program_id), None)
    if not p:
        return None
    return {  # 백엔드 상세(welfare_detail_from_api)와 같은 키 [AI 수정] 261116
        **{key: p.get(key) for key in WELFARE_DETAIL_KEYS.values()},
        "programId": p["programId"], "title": p["title"],
        "targetSummary": p.get("summary"),
        "applicationEnd": p.get("applicationEnd") or p.get("applicationDeadline"),
        "readSentences": [p["title"], p["summary"], p["howToApply"]],  # 백엔드 read_sentences 처럼 제목·대상·신청 방법
    }

# 복지 상세 API(GET /welfare-programs/{id}) 응답 키 -> AI 에서 쓰는 키 [AI 추가] 261116 복지 상세 질문용
WELFARE_DETAIL_KEYS = {
    "target_summary": "targetSummary",  # 지원 대상
    "how_to_apply": "howToApply",  # 신청 방법
    "application_start": "applicationStart",  # 신청 시작일 (YYYY-MM-DD)
    "application_end": "applicationEnd",  # 신청 마감일 (YYYY-MM-DD)
    "application_period_text": "applicationPeriodText",  # 날짜로 못 적는 신청 기간 ("상시 접수" 등)
    "required_documents": "requiredDocuments",  # 준비 서류
    "contact_org": "contactOrg",  # 문의 기관
    "contact_phone": "contactPhone",  # 문의 전화
    "contact_place": "contactPlace",  # 접수·문의 장소
    "as_of": "asOf",  # 정보 기준 시각
}

def welfare_detail_from_api(data: dict) -> dict:  # 복지 상세 응답 -> AI 에서 쓰는 복지 사업 [AI 추가] 261116
    return {
        "programId": data["program_id"],
        "title": data.get("title", ""),
        **{key: data.get(api_key) for api_key, key in WELFARE_DETAIL_KEYS.items()},
        "readSentences": data.get("read_sentences") or [],  # 백엔드가 읽기용으로 만든 문장 (제목 + 대상 + 신청 방법)
    }

def fetch_welfare_programs(session_id: str | None = None, session_token: str | None = None, program_id: str | None = None,
                           fetch_all: bool = False):  # 복지 사업 목록, program_id 를 주면 그 사업의 읽기용 상세 [AI 추가] 261109
    # fetch_all: True 면 첫 20건만이 아니라 다음 쪽까지 모두 가져온다 (복지 키워드 검색용) [AI 추가] 261114
    if settings.use_mock:
        return get_mock_welfare_programs(program_id)

    if not session_id or not session_token:
        return None if program_id else []

    # 상세: GET /welfare-programs/{id} [AI 수정] 261114
    if program_id:
        response = requests.get(
            f"{settings.backend_base_url}/welfare-programs/{program_id}",
            headers=_backend_notice_headers(session_token),
            timeout=settings.backend_timeout
        )
        check_response(response)
        return welfare_detail_from_api(response.json())  # [AI 수정] 261116 상세 질문에 답하도록 대상·기간·서류·문의처도 받는다

    # 목록: GET /welfare-programs (MVP-17). fetch_all 이면 공지 목록(fetch_notice_list)처럼 next_cursor 를 따라 끝까지 [AI 수정] 261114
    items, cursor, seen_cursors = [], None, set()
    while True:
        response = requests.get(
            f"{settings.backend_base_url}/welfare-programs",
            params={"limit": 20, **({"cursor": cursor} if cursor else {})},
            headers=_backend_notice_headers(session_token),
            timeout=settings.backend_timeout
        )
        check_response(response)
        data = response.json()
        items.extend(data.get("items", []))
        cursor = data.get("next_cursor")
        if not fetch_all or not cursor or cursor in seen_cursors:
            break
        seen_cursors.add(cursor)

    return [
        {
            "programId": p["program_id"],
            "title": p.get("title", ""),
            "summary": p.get("target_summary") or "",
            "applicationDeadline": p.get("application_end")
        }  # 화면(W-01)과 같은 마감 임박순 정렬용 [AI 수정] 261030
        for p in items  # [AI 수정] 261114
    ]


# [백엔드 추가] 261125 — 공지·복지 소식 저장(SAVE)·저장 취소(UNSAVE, AI 요청 261125) 백엔드 연결.
# 복지는 welfare_interest, 공지는 notice_interest — 둘 다 이미 있는 "같은 모양"의 API다
# (POST/DELETE .../{id}/interest, 두 번 불러도 안전). 실패하면 BackendUserError·requests.RequestException을
# 그대로 던진다(호출한 쪽인 question_notice_node가 사용자 문장으로 바꾼다).
def save_news(target_type: str, target_id: str, session_id: str | None = None,
              session_token: str | None = None, unsave: bool = False) -> None:
    if settings.use_mock:
        return  # 모의 모드는 실제로 저장할 백엔드가 없어 성공한 것처럼 둔다
    if not session_id or not session_token:
        raise BackendUserError("세션이 끊겨서 저장할 수 없어요. 다시 시도해 주세요.", "SESSION_INVALID")
    path = "notices" if target_type == "NOTICE" else "welfare-programs"
    call = requests.delete if unsave else requests.post
    response = call(
        f"{settings.backend_base_url}/{path}/{target_id}/interest",
        headers=_backend_notice_headers(session_token),
        timeout=settings.backend_timeout
    )
    check_response(response)


# 공지 내용 불러오기
def get_mock_notice_versions(notice_id: str):  # 모의 공지 내용
    notice = next(
        (
            n for n in MOCK_NOTICE_LIST
            if n["notice_id"] == notice_id
        ),
        None,
    )

    version = MOCK_NOTICE_VERSIONS.get(notice_id)

    if not notice or not version:
        return None

    return {
        "noticeId": notice["notice_id"],
        "versionNo": version["version_no"],
        "category": notice["category"],
        "noticeSource": notice["notice_source"],  # 지자체 / 마을이장 공지 구분 [AI 추가] 260929
        "providerOrg": notice["provider_org"],
        "publishStatus": notice["publish_status"],

        "title": version["title"],
        "originalText": version["original_text"],
        "easyDescription": version["easy_description"],
        "infoType": version["info_type"],
        "source": version["source"],
        "asOf": version["as_of"],

        "eventDate": version["event_date"],
        "eventPlace": version["event_place"],
        "applicationDeadline": version["application_deadline"],
        "preparation": version["preparation"],
        "cost": version["cost"],
        "contact": version["contact"],
        "operatingHours": version["operating_hours"],
        "targetConditions": version["target_conditions"],
        "howToApply": version["how_to_apply"],
        "reviewStatus": version["review_status"],
        "reviewed_by_account_id": version["reviewed_by_account_id"],
        "reviewed_at": version["reviewed_at"],
        "created_at": version["created_at"],
    }

# [백엔드 수정] session_id / session_token 인자 추가 (백엔드 공지 API 인증용, 기본값 None 이라 기존 호출과 호환)
def fetch_notice_detail(  # 공지 하나의 상세 (언제·어디·대상·준비물 등). 없는 공지면 None [AI 추가] 261109
    notice_id: str,
    session_id: str | None = None,
    session_token: str | None = None,
    version_no: int | None = None,  # 이미 아는 버전 (검색으로 찾은 오래된 공지는 최근 20건 목록에 없다) [AI 추가] 260929
):
    # 모의 데이터 사용
    if settings.use_mock:
        return get_mock_notice_versions(notice_id)

    # [백엔드 수정] 상세 조회는 version_no 가 필수라서 목록에서 해당 공지의 버전을 먼저 찾는다.
    if version_no is None:  # [AI 수정] 260929
        notice = next(
            (n for n in fetch_notice_list(session_id, session_token, fetch_all=True)
             if n["noticeId"] == notice_id),
            None,
        )
        if notice is None:
            return None
        version_no = notice["versionNo"]

    # 백엔드 연동
    response = requests.get(
        f"{settings.backend_base_url}/notices/{notice_id}",
        params={"version_no": version_no},  # [백엔드 수정] session_id 쿼리 불필요(헤더로 확인)
        headers=_backend_notice_headers(session_token),
        timeout=settings.backend_timeout
    )
    # [백엔드 수정] 410(공지 내려감) 등은 '없는 공지'로 처리
    check_response(response)  # [AI 수정] 260925 — [백엔드 확인] 260929: 이 한 줄이 아래 옛 주석들을 대체함

    d = response.json()
    category = d.get("category")
    return {
        "noticeId": d["notice_id"],
        "versionNo": d["version_no"],
        "category": category.get("label") if isinstance(category, dict) else category,
        "noticeSource": _notice_source(d),  # [AI 추가] 260929
        "providerOrg": d.get("provider_org"),
        "title": d.get("title"),
        "originalText": d.get("original_text"),
        "easyDescription": d.get("easy_description"),
        "source": d.get("source"),  # [AI 추가] 260929
        "asOf": d.get("as_of"),

        # 공지 상세 항목 (언제·어디·대상·준비 등). 모의 데이터 응답과 같은 키로 맞춘다 [AI 추가] 260929
        "eventDate": d.get("event_date"),
        "eventPlace": d.get("event_place"),
        "applicationDeadline": d.get("application_deadline"),
        "preparation": d.get("preparation"),
        "cost": d.get("cost"),
        "contact": d.get("contact"),
        "operatingHours": d.get("operating_hours"),
        "targetConditions": d.get("target_conditions"),
        "howToApply": d.get("how_to_apply"),
    }
