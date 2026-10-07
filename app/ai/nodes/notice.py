import re
import json
import requests
from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.core.config import settings
from app.ai.state import AppState
from app.ai.llm import model
from app.ai.services.notice_service import (
    NOTICE_CATEGORY_LABELS,  # [AI 추가] 260929
    NOTICE_SOURCE_LABELS,  # [AI 추가] 260929
    fetch_notice_list,
    fetch_notice_detail,
)
from app.ai.services.backend_client import BackendUserError  # [AI 추가] 260925
from app.ai.services.list_filter import (  # 목록 검색 공통 도구 [AI 추가] 260929
    compact, describe_date_range, in_date_range, normalize_date_range, today_line, valid_day,
)


class VillageDecision(BaseModel):
    intent: Literal["NOTICE_BROWSE", "NOTICE_QUESTION"]  # 공지 목록, 특정 공지에 대한 질문
    notice_id: Optional[str] = Field(
        default=None,
        description=(
            "현재 제공된 공지 목록 중 사용자가 선택하거나 질문한 공지의 noticeId. "
            "특정 공지가 식별되지 않으면 null"
        ),
    )
    question: Optional[str] = None

village_router_model = model.with_structured_output(VillageDecision)

def source_tag(notice: dict) -> str:  # 예: "[마을이장] " — 출처를 모르면 빈 문자열 [AI 추가] 260929
    label = NOTICE_SOURCE_LABELS.get(notice.get("noticeSource"))
    return f"[{label}] " if label else ""

def build_notice_catalog(notice_list: list[dict]) -> str:
    # if not notice_list:
    #     return "현재 조회된 공지가 없습니다."

    # return "\n".join(
    #     f'{i+1}. {n["noticeId"]}: {source_tag(n)}'  # [AI 수정] 260929 "이장님이 올린 거" 도 고를 수 있게 출처 표시
    #     f'{n.get("title", "")} - {n.get("summary", "")}'
    #     for i, n in enumerate(notice_list)
    # )
    return "공지사항 목록"

def validate_notice_id(notice_id: Optional[str], notice_list: list[dict]) -> Optional[str]:
    if not notice_id:
        return None

    valid_ids = {
        notice["noticeId"]
        for notice in notice_list
    }

    if notice_id in valid_ids:
        return notice_id

    return None

def resolve_notice_by_order(text: str, notice_list: list[dict]) -> Optional[str]:
    normalized = text.replace(" ", "")

    # 1) 숫자형 표현: "3번", "27번째", "103번 공지"
    match = re.search(r"(\d+)(?:번|번째)", normalized)

    if match:
        order = int(match.group(1))
        index = order - 1

        if 0 <= index < len(notice_list):
            return notice_list[index]["noticeId"]

        return None

    # 2) 자주 쓰는 한글 서수 표현만 보조
    korean_ordinals = {
        "첫번째": 1, "첫째": 1,
        "두번째": 2, "둘째": 2,
        "세번째": 3, "셋째": 3,
        "네번째": 4, "넷째": 4,
    }

    for expression, order in korean_ordinals.items():
        if expression in normalized:
            index = order - 1

            if 0 <= index < len(notice_list):
                return notice_list[index]["noticeId"]

    return None

# [AI 수정] 260929
VILLAGE_ROUTER_SYSTEM = '''
너는 마을정보 전문 에이전트다.

사용자 발화를 아래 의도 중 하나로 분류한다.

NOTICE_BROWSE:
- 마을 소식이나 공지 목록을 보고 싶어 함
- 키워드, 분류, 출처(지자체·이장님), 날짜·기간 조건으로 공지 목록을 추려 보고 싶어 함 (여러 개를 보여 달라는 요청)
- 예: "마을 소식 보여줘", "요즘 뭐 있어?", "복지 관련 공지만 보여줘", "노인 교육 소식 있나?",
      "이번 주에 올라온 공지 보여줘", "9월 10일부터 20일까지 공지", "이장님 공지 보여줘", "군청에서 온 공지만"

NOTICE_QUESTION:
- 현재 공지 목록에서 특정 공지를 선택함
- 특정 공지의 내용을 자세히 보고 싶어 함
- 특정 공지에 대해 질문함 (후속 질문 포함)
- 예: "누가 받을 수 있어?", "언제까지야?", "어디에서 해?", "첫 번째 거", "난방비 지원 보여줘", "얼마고?"

규칙:
- 현재 공지 목록은 사용자 메시지와 함께 별도로 제공된다.
- notice_id는 반드시 제공된 현재 공지 목록 안에 존재하는 ID만 선택한다.
- 특정 공지가 명확하면 반드시 그 공지의 noticeId를 반환한다.
- 특정 공지에 대한 짧은 후속 질문을 하면 해당 공지의 noticeId를 유지한다.
- 사용자가 구체적인 질문을 하면 question에 그 질문을 그대로 넣는다.
- 목록 중 공지 하나를 고르면 NOTICE_QUESTION, 조건에 맞는 공지들을 추려 달라고 하면 NOTICE_BROWSE 다.
'''

# 공지 목록 검색 [AI 추가] 260929
NOTICE_SHOW_LIMIT = 20  # 조건 검색 결과를 한 번에 보여줄 최대 개수
NOTICE_GROUP_SHOW_LIMIT = 5  # 지자체·마을이장·복지처럼 묶음째 물으면 최근 이만큼만 읽어 준다 (음성으로 너무 길지 않게) [AI 추가] 260930

# "복지 관련 공지만", "이번 주에 올라온 거", "9월 10일부터 20일까지" 처럼 조건을 말하면 목록을 추려서 보여준다.
# 날짜는 공지 원문에 적힌 일정(eventDate)이 있으면 그 날짜, 없으면 게시일(publishStart)로 본다.
class NoticeListFilter(BaseModel):
    keywords: list[str] = Field(default_factory=list)  # 제목·요약에 들어가야 하는 말 (모두 들어간 공지만)
    category: Optional[Literal["BUS", "WELFARE", "NOTICE", "LOCAL"]] = None
    # 공지 묶음: 지자체 / 마을이장 / 복지 — 공지 화면(C-01)의 세 묶음과 같다 [AI 수정] 260930
    # 복지(WELFARE)는 올린 곳이 아니라 복지 분류 공지 전체다 (이장님이 올린 복지 공지도 들어간다)
    source: Optional[Literal["LOCAL_GOV", "VILLAGE_HEAD", "WELFARE"]] = None
    date_from: Optional[str] = None  # YYYY-MM-DD (이 날부터)
    date_to: Optional[str] = None  # YYYY-MM-DD (이 날까지)

notice_list_filter_model = model.with_structured_output(NoticeListFilter)

NOTICE_GROUP_LABELS = {**NOTICE_SOURCE_LABELS, "WELFARE": "복지"}  # [AI 추가] 260930

NOTICE_LIST_FILTER_SYSTEM = """
너는 사용자가 마을 공지(마을 소식) 목록을 어떤 조건으로 추려 보고 싶은지 추출한다.

- keywords: 공지 제목·내용에 들어 있어야 하는 핵심 단어. 짧은 명사로 뽑는다.
  "노인 교육 소식 있나?" -> ["노인", "교육"], "난방비 관련 공지만" -> ["난방비"]
- category: 사용자가 분류를 콕 집어 말할 때만 고른다.
  버스·버스 시간 -> BUS, "공지사항만" -> NOTICE, "지역별 소식만" -> LOCAL
  복지는 category 가 아니라 source=WELFARE 다.
  단, "이장님이 올린 복지 공지"처럼 올린 곳(이장님·지자체)과 복지를 함께 말하면 source 는 올린 곳, category=WELFARE 로 쓴다.
  "마을 소식", "소식", "공지", "마을 공지" 는 목록 전체를 부르는 말이지 분류가 아니다. 이때는 null 이다.
  분류로 고른 말은 keywords 에 다시 넣지 않는다.
- source: 공지 묶음(지자체 공지 / 마을이장 공지 / 복지)을 콕 집어 말할 때만 고른다.
  이장님·이장·마을 이장이 올린 공지 -> VILLAGE_HEAD, 군청·면사무소·지자체·기관에서 온 공지 -> LOCAL_GOV,
  복지·복지 정보·복지 혜택·지원금 -> WELFARE
  "지역별 소식" 은 분류(category=LOCAL)이지 이장님 공지가 아니다.
  묶음으로 고른 말은 keywords 에 다시 넣지 않는다.
- date_from, date_to: 날짜 조건. 반드시 YYYY-MM-DD 로 쓴다.
  하루만 말하면 두 값을 같은 날로 쓴다. ("25일에 올라온 거" -> 둘 다 이번 달 25일)
  기간이면 시작일과 끝나는 날을 쓴다. ("10일부터 20일까지", "이번 주", "지난주", "이번 달")
  "최근 일주일" 은 오늘을 포함한 7일이다.
  한쪽만 말하면 그쪽만 쓴다. ("15일 이후" -> date_from 만, "20일까지" -> date_to 만)
  이번 주·지난주는 월요일부터 일요일까지로 본다.

"공지", "소식", "마을 소식", "목록", "보여줘", "관련", "요즘", "최근" 같은 말은 keywords 가 아니다.
사용자가 말하지 않은 조건은 추측하지 말고 비워 둔다.
"""  # [AI 수정] 260929

def extract_notice_list_filter(text: str) -> NoticeListFilter:
    found = notice_list_filter_model.invoke([
        {"role": "system", "content": NOTICE_LIST_FILTER_SYSTEM},
        {"role": "user", "content": f"{today_line()}\n사용자 발화: {text}"},
    ])
    found.date_from, found.date_to = normalize_date_range(found.date_from, found.date_to)
    found.keywords = [k.strip() for k in found.keywords if k and k.strip()]
    if found.category == "WELFARE" and not found.source:  # 복지를 분류로 골라도 복지 묶음으로 본다 [AI 추가] 260930
        found.category, found.source = None, "WELFARE"
    return found

def has_notice_filter(f: NoticeListFilter | None) -> bool:
    return bool(f and (f.keywords or f.category or f.source or f.date_from or f.date_to))  # [AI 수정] 260929

def notice_day(notice: dict) -> Optional[str]:  # 공지의 날짜: 원문 일정이 날짜로 읽히면 그 날, 아니면 게시일
    return (
        valid_day(notice.get("eventDate"))
        or valid_day(notice.get("publishStart"))
        or valid_day(notice.get("asOf"))
    )

def matches_notice_filter(notice: dict, f: NoticeListFilter) -> bool:
    if f.category and notice.get("category") not in (f.category, NOTICE_CATEGORY_LABELS[f.category]):
        return False

    if f.source == "WELFARE":  # 복지 묶음은 올린 곳과 관계없이 복지 분류 공지 [AI 추가] 260930
        if notice.get("category") not in ("WELFARE", NOTICE_CATEGORY_LABELS["WELFARE"]):
            return False
    elif f.source and notice.get("noticeSource") != f.source:  # [AI 수정] 260930
        return False

    text = compact(notice.get("title")) + compact(notice.get("summary")) + compact(notice.get("category"))
    if any(compact(keyword) not in text for keyword in f.keywords):
        return False

    return in_date_range(notice_day(notice), f.date_from, f.date_to)

def describe_notice_filter(f: NoticeListFilter) -> str:  # 예: "노인·교육, 복지 혜택, 9월 10일~9월 20일"
    parts = []
    if f.keywords:
        parts.append("·".join(f.keywords))
    if f.category:
        parts.append(NOTICE_CATEGORY_LABELS[f.category])
    if f.source:  # [AI 추가] 260929
        parts.append(f"{NOTICE_GROUP_LABELS[f.source]} 공지")  # [AI 수정] 260930
    if days := describe_date_range(f.date_from, f.date_to):
        parts.append(days)
    return ", ".join(parts)

def shown_notices(state: AppState) -> list[dict]:  # 사용자에게 번호를 붙여 보여준 목록 (조건 검색 결과일 수 있다)
    return (state.get("notice_context") or {}).get("items") or state.get("notice_list", [])


def village_info_agent_node(state: AppState):
    text = state.get("user_message", "")
    current_notice_id = state.get("current_notice_id")

    # 현재 State에 저장된 공지 목록
    notice_list = state.get("notice_list", [])

    # 아직 목록이 없다면 Backend/Mock에서 가져옴
    if not notice_list:
        # # [백엔드 수정] 백엔드 공지 API 는 세션이 필요해서 session_id / session_token 을 함께 전달
        # notice_list = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925 
        try:
            notice_list = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "response": e.message,
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "action": "NOTICE_API_ERROR",
                "notice_list": [],
            }
        

    # 조건으로 추린 목록을 보여준 뒤라면 번호("2번")와 이름은 그 목록 기준이다 [AI 수정] 260929
    shown = shown_notices(state) or notice_list
    notice_catalog = build_notice_catalog(shown)

    decision = village_router_model.invoke([
        {
            "role": "system",
            "content": VILLAGE_ROUTER_SYSTEM
        },
        {
            "role": "user",
            "content": f"""
현재 공지 목록:
{notice_catalog}

현재 선택된 공지 ID:
{current_notice_id or "없음"}

사용자 발화:
{text}
"""
        },
    ])

    # 1. LLM이 반환한 ID가 실제 목록에 있는지 확인
    resolved = validate_notice_id(
        decision.notice_id,
        shown + notice_list  # [AI 수정] 260929
    )

    # 2. "첫 번째", "2번" 같은 표현은
    #    실제 현재 목록 index 기준으로 보조 처리
    if not resolved:
        resolved = resolve_notice_by_order(
            text,
            shown  # [AI 수정] 260929
        )

    # 3. 후속 질문이고 새 공지가 지정되지 않았다면
    #    현재 보고 있던 공지를 그대로 유지
    if (
        decision.intent == "NOTICE_QUESTION"
        and not resolved
    ):
        resolved = current_notice_id

    return {
        "notice_list": notice_list,
        "village_intent": decision.intent,
        "current_notice_id": resolved or current_notice_id,
        "question": decision.question or text,
    }

def route_village_info(state: AppState):
    return state["village_intent"]


# NOTICE_BROWSE : 마을 공지 목록을 보여달라는 요청
def browse_notices_node(state: AppState):
    notices = state.get("notice_list", [])

    if not notices:
        # # [백엔드 수정] 세션 정보 전달 (백엔드 공지 API 인증용)
        # notices = fetch_notice_list(
        #     state.get("session_id"), state.get("session_token")
        # )
        # [AI 수정] 260925
        try:
            notices = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token")
            )

        except BackendUserError as e:
            return {
                "action": "NOTICE_API_ERROR",
                "response": e.message,
                "notice_list": [],
            }

        except requests.RequestException:
            return {
                "action": "NOTICE_API_ERROR",
                "response": "마을 소식을 불러오는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
                "notice_list": [],
            }

    # 검색 조건 (키워드, 분류, 날짜·기간) [AI 추가] 260929
    text = state.get("user_message", "").strip()
    list_filter = extract_notice_list_filter(text)
    shown = notices

    if has_notice_filter(list_filter):
        # 최근 20건만이 아니라 게시 중인 공지 전체에서 찾는다
        try:
            all_notices = fetch_notice_list(
                state.get("session_id"),
                state.get("session_token"),
                fetch_all=True,
            )
        except (BackendUserError, requests.RequestException):
            all_notices = notices  # 전체를 못 불러오면 가지고 있는 목록 안에서라도 찾는다

        found = [n for n in all_notices if matches_notice_filter(n, list_filter)]
        found.sort(key=lambda n: str(n.get("publishStart") or ""), reverse=True)  # 최근 게시 순 (모의 데이터는 순서가 섞여 있다) [AI 추가] 260930
        condition = describe_notice_filter(list_filter)

        if not found:
            return {
                "notice_list": notices,
                "action": "OPEN_NOTICE_LIST",
                "notice_context": {"items": []},
                "response": f"{condition} 조건에 맞는 마을 소식이 없어요.\n다른 조건으로 찾아보시겠어요?",
            }

        # 분류(복지 등)나 출처(지자체·이장님)로 물으면 최근 5개만 [AI 수정] 260930
        limit = NOTICE_GROUP_SHOW_LIMIT if list_filter.category or list_filter.source else NOTICE_SHOW_LIMIT
        shown = found[:limit]
        if len(found) > len(shown):
            lines = [f"{condition} 조건에 맞는 마을 소식이 {len(found)}개 있어요. 최근 {len(shown)}개를 보여드릴게요."]
        else:
            lines = [f"{condition} 조건에 맞는 마을 소식이에요."]
    else:
        lines = ["현재 등록된 마을 소식이에요."]

    # 묶음(지자체·마을이장·복지)으로 물었으면 줄마다 출처를 붙이지 않는다 — 복지 목록에 [지자체]·[마을이장]이 붙으면
    # 다른 묶음까지 섞어 읽는 것처럼 들린다 [AI 추가] 260930
    grouped = bool(list_filter.source)
    for i, n in enumerate(shown, 1):
        summary = n.get("summary")  # 요약이 없는 공지는 제목만 (None 이 그대로 찍히지 않도록) [AI 수정] 260929
        tag = "" if grouped else source_tag(n)  # [AI 수정] 260930
        lines.append(f'{i}. {tag}{n.get("title", "")}' + (f' — {summary}' if summary else ""))  # [AI 수정] 260929 출처 표시

    lines.append("궁금한 소식을 말씀해 주세요.")

    return {
        "notice_list": notices,
        "action": "OPEN_NOTICE_LIST",
        "notice_context": {"items": shown},  # [AI 수정] 260929 화면에 보여준 목록 (번호 선택 기준)
        "response": "\n".join(lines),
    }


# NOTICE_QUESTION : 특정 공지에 대한 질문
RAG_SYSTEM = '''
너는 농촌 고령자에게 마을 공지를 설명하는 안내 에이전트다.

반드시 아래 [공지 근거]에 있는 정보만 사용한다.
근거에 없는 사실은 추측하거나 일반상식으로 보충하지 않는다.
근거에 없으면 "현재 등록된 마을정보에서는 확인하기 어려워요."라고 답한다.

답변 규칙:
- 먼저 질문에 직접 답한다.
- 짧고 쉬운 한국어를 사용한다.
- 중요한 날짜, 금액, 장소, 대상은 정확히 말한다.
- 불필요하게 장황하게 설명하지 않는다.

중요:
- 현재 선택된 공지는 이미 시스템에서 결정되어 있다.
- 사용자의 표현에 '첫 번째', '두 번째', '3번' 등이 있어도 그것을 새로운 의미로 재해석하지 말고, 현재 선택된 공지에 대한 질문으로 이해하라.
- 반드시 제공된 공지 근거만 사용한다.
- 근거에 없는 내용은 추측하지 않는다.
'''

# [백엔드 수정] session_id / session_token 인자 추가 (백엔드 공지 API 인증용, 기본값 None 이라 기존 호출과 호환)
def ask_notice_question(
    notice_id: str,
    question: str,
    session_id: str | None = None,
    session_token: str | None = None,
    version_no: int | None = None,  # [AI 추가] 260929
) -> dict:  # 모의 데이터 사용
    notice = fetch_notice_detail(notice_id, session_id, session_token, version_no)  # [AI 수정] 260929

    if notice is None:
        return {
            "answer": None,
            "error": "NOTICE_NOT_FOUND",
        }

    answer = model.invoke([
        {
            "role": "system",
            "content": RAG_SYSTEM,
        },
        {
            "role": "user",
            "content": (
                f"현재 선택된 공지 ID: {notice_id}\n"
                f"현재 선택된 공지:\n"
                f"{json.dumps(notice, ensure_ascii=False, indent=2)}\n\n"
                f"사용자 질문:\n{question}"
            ),
        },
    ])

    return {
        "noticeId": notice_id,
        "versionNo": notice.get("versionNo"),  # 실제로 불러온 공지의 버전 [AI 추가] 260929
        "question": question,
        "answer": answer.content,
    }

def question_notice_node(state: AppState):
    notice_id = state.get("current_notice_id")
    question = state.get("question") or state.get("user_message", "")

    if not notice_id:
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "어떤 마을 소식에 대해 물으시는지 먼저 골라 주세요.",
        }

    # 검색으로 찾은 오래된 공지는 최근 목록에 없으므로, 보여준 목록에서 버전을 찾아 넘긴다 [AI 추가] 260929
    version_no = next(
        (n.get("versionNo") for n in shown_notices(state) + state.get("notice_list", []) if n["noticeId"] == notice_id),
        None,
    )

    # [AI 수정] 260925
    try:
        result = ask_notice_question(
            notice_id,
            question,
            state.get("session_id"),      # [백엔드 수정]
            state.get("session_token"),   # [백엔드 수정]
            version_no,                   # [AI 추가] 260929
        )
    
    except BackendUserError as e:
        return {
            "action": "NOTICE_API_ERROR",
            "response": e.message,
        }

    except requests.RequestException:
        return {
            "action": "NOTICE_API_ERROR",
            "response": "공지 내용을 확인하는 중 문제가 생겼어요. 잠시 후 다시 이용해 주세요.",
        }

    if result.get("error"):
        return {
            "action": "ASK_NOTICE_SELECTION",
            "response": "해당 마을 소식을 찾지 못했어요.",
        }

    # [백엔드 확인] 260929 — 여기 없는 notice/field_text 변수를 쓰는 옛 주석이라 삭제함.
    # (위의 result["answer"]로 이미 답변을 만드는 방식으로 대체됨)
    return {
        "action": "SHOW_NOTICE_ANSWER",
        "response": result["answer"],
        # 백엔드가 "지금 답한 그 공지" 상세 화면으로 이동할 수 있도록 공지 ID와 버전을 상태에 싣는다 [AI 추가] 260929
        "current_notice_id": notice_id,
        "current_notice_version_no": result.get("versionNo") or version_no,
    }
