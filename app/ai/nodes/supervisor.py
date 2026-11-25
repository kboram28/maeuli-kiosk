import re  # [AI 추가] 261120 재질문 표현
from pydantic import BaseModel, Field
from typing import Literal, Optional

# [백엔드 수정] SystemMessage / HumanMessage 를 사용하지만 import 가 누락되어 NameError 발생 -> 추가
from langchain_core.messages import SystemMessage, HumanMessage
from langchain_typesafe import Choice, TypeSafeClassifier  # [AI 추가] 261007

from app.ai.state import AppState
from app.ai.llm import model

from app.ai.keywords import PUMASI_REQUEST_SCREENS
from app.ai.prompts.prompts_supervisor import SUPERVISOR_SYSTEM
from app.ai.nodes.market import pause_market_order, is_market_reorder  # [AI 추가] 260929, 261105
from app.ai.services.notice_service import notice_on_screen, source_on_screen, welfare_on_screen, welfare_detail_on_screen  # [AI 추가] 261029 [AI 수정] 261110 공지·복지 목록 화면 [AI 수정] 261116 복지 상세 화면
from app.ai.nodes.kiosk_control import is_paged_screen  # [AI 추가] 261110 페이지가 있는 화면인지
from app.ai.nodes.face_enroll import FACE_ENROLL_ACTIONS, FACE_OFFER_WAITING, is_face_offer_screen  # [AI 추가] 261117 얼굴 등록 제안 (A-04F)
from app.ai.nodes.fast_words import fast_text  # [AI 추가] 261120 재질문 표현 비교
from app.ai.nodes.pumasi import APPLY_CONFIRM_SCREEN, apply_confirm_from_screen  # [AI 추가] 261124 화면으로 기다리는 질문 알아보기 (E-08)


# # 에이전트 감독관 # #
supervisor_classifier = TypeSafeClassifier()
SUPERVISOR_ROUTE_INSTRUCTIONS = (
    "농촌 고령자용 AI 키오스크에서 사용자의 현재 발화를 어느 담당 영역으로 전달해야 하는지 하나만 선택한다. "
    "현재 진행 중인 기능과 답을 기다리는 상태를 반드시 함께 고려한다."
)
SUPERVISOR_ROUTE_CRITERIA = {  # [AI 수정] 261110 페이지가 없는 화면용 선택지를 따로 만들려고 Choice 밖으로 꺼냈다
        "signup": (
            "회원가입이나 본인 등록을 명확하게 요청하는 경우. "
            "예: 회원가입할래, 가입할래, 가입하고 싶어, 가입 좀 시켜줘."
        ),
        "login": (
            "로그인이나 본인 확인을 명확하게 요청하는 경우. "
            "예: 로그인할래, 본인 확인할게, 내 이름으로 들어갈래, 회원으로 할래."
        ),
        # [AI 추가] 261028 소리 크기 조절. 회원 여부·진행 중인 기능과 상관없이 쓴다.
        "volume_up": (
            "키오스크가 읽어 주는 소리를 더 크게 해 달라는 요청. "
            "예: 소리 키워줘, 소리 좀 높여, 볼륨 올려, 잘 안 들려, 크게 말해 줘, 소리가 너무 작아. "
            "단, 답을 기다리는 질문이 있을 때 소리 이야기가 없는 '크게', '높여' 같은 짧은 답은 other."
        ),
        "volume_down": (
            "키오스크가 읽어 주는 소리를 더 작게 해 달라는 요청. "
            "예: 소리 줄여줘, 소리 좀 낮춰, 볼륨 내려, 너무 시끄러워, 소리가 너무 커, 작게 말해 줘. "
            "단, 장터·품앗이 이용 후기처럼 다른 곳의 소리를 이야기하는 말은 포함하지 않는다."
        ),
        # [AI 추가] 261108 뒤로 가기, 홈 화면으로 가기
        "go_back": (
            "키오스크 화면을 바로 전 화면으로 되돌려 달라는 요청. "
            "예: 뒤로 가 줘, 아까 화면으로 가 줘, 전 화면 보여 줘, 뒤로 가서 다른 거 볼래. "
            "단, 공지를 보는 중 '앞에 거', '이전 공지'처럼 공지를 넘기는 말은 village_info. "
            "'이전 페이지', '앞 쪽'처럼 목록의 쪽을 넘기는 말은 prev_page. "  # [AI 추가] 261110
            "답을 기다리는 질문이 있을 때 화면 이야기가 없는 '아니 됐어' 같은 답은 other."
        ), 
        "go_home": (
            "하던 것을 그만두고 키오스크 첫 화면(홈)으로 가자는 요청. "
            "예: 처음으로 돌아가 줘, 홈 화면 보여 줘, 첫 화면으로 가, 처음부터 다시 할래."
        ), 
        "next_page": (  # [AI 추가] 261110
            # 쪽 넘기기와 헷갈리는 말의 경계
            "현재 화면의 페이지에서 다음 페이지로 이동하기 위한 발화. "
            "예: 다음 장으로, 다음 페이지로, 다음 쪽, 넘겨 줘, "
            "화면(screen)이 C-06·C-07·C-08·W-01·W-03이면 '새로운 소식 없어?', '다른 소식 없어?', '새 소식 있어?'처럼 "  # [AI 수정] 261111 실제 말 예시 [AI 수정] 261120
            "무엇에 대한 소식인지 말하지 않고 새 소식을 더 보여 달라는 말도 next_page. "  # [AI 추가] 261120
            "'임산물 소식 있어?', '교육 소식 없어?', '추석 관련한 거 있나?'처럼 찾는 대상(주제·이름)을 말하면 검색이므로 village_info. "  # [AI 추가] 261120
            "그 밖의 화면에서는 새 소식을 묻는 말은 village_info. "
            # [AI 추가] 261112 장터 물품 고르기(D-01) 목록에서 물건을 더 보여 달라는 말
            "화면(screen)이 D-01이면 '더 많은 물건 없어?', '이거 말고 더 들어온 거 없어?', '다른 물건 더 없어?', '다른 거 더 보여 줘'처럼 "
            "상품 이름 없이 물건을 더 보여 달라는 말도 next_page. "
            "'라면 있어?', '두부 더 없어?'처럼 상품 이름을 말하면 market. "

            "단, '다음 거', '다음 공지'처럼 공지 하나를 넘기는 말은 village_info."
        ),
        "prev_page": (  # [AI 추가] 261110
            "현재 화면의 페이지에서 이전 페이지로 이동하기 위한 발화. "
            "예: 전 장으로, 전 페이지로, 이전 페이지로, 앞 쪽. "  # '이전 화면으로'는 go_back 예시와 겹쳐서 뺐다
            "화면(screen)이 C-06·C-07·W-01이면 '예전 소식 보여줘', '앞에 소식 다시 볼래'처럼 앞서 본 소식을 다시 찾는 말도 prev_page. "  # [AI 수정] 261111 실제 말 예시
            "그 밖의 화면에서는 예전 소식을 찾는 말은 village_info. "
            # [AI 추가] 261112 장터 물품 고르기(D-01) 목록에서 전 페이지의 물건을 보여 달라는 말
            "화면(screen)이 D-01이면 '아까 본 물건 다시 보여 줘', '앞에 물건 다시 볼래'처럼 앞서 본 물건 목록으로 돌아가는 말도 prev_page. "
            "단, '뒤로 가', '이전 화면'처럼 화면을 되돌리는 말은 go_back, '앞에 거', '이전 공지'처럼 공지 하나를 넘기는 말은 village_info."
        ),
        "my_page": (  # [AI 추가] 261115 내 정보 화면(A-09): 내 정보 · 내 신청 내역 · 저장한 소식
            "내 정보 화면을 열어 보려는 요청: 내 정보 보기, 품앗이·장터를 따로 말하지 않은 '내 신청 내역' 보기, 저장한 소식 보기. "
            "예: 내 정보 보여줘, 내 정보 볼래, 내 신청 내역 보여줘, 신청 내역 볼래, 내가 신청한 거 전부 보여줘, 저장한 소식 보여줘, 저장해 둔 거 볼래. "
            "단, '품앗이 신청한 거', '내가 지원한 품앗이', '내가 모집한 품앗이'처럼 품앗이를 말하면 pumasi, "
            "'장터 주문 내역', '공동구매 신청내역', '뭐 주문했지'처럼 장터를 말하면 market. "
            "전화번호가 바뀌었다, 이사했다처럼 정보를 실제로 고쳐 달라는 말은 member_request. "
            "새 소식이나 공지를 보려는 말은 village_info. "
            # [AI 추가] 261125 저장하기(village_info)와 저장한 것 보기(my_page) 구분
            "my_page 는 이미 저장해 둔 소식을 '보는' 말만이다(저장한 소식 보여줘, 저장된 공지 볼래). "
            "'이 공지 저장할래', '관심 등록해줘', '저장 취소해줘'처럼 지금 보는 소식을 '저장하거나 취소하는' 말은 village_info. "
            # [AI 추가] 261115 메뉴 이름 없는 「신청 내역」은 지금 있는 메뉴를 따른다 (품앗이 신청 내역은 품앗이에서, 장터 신청 내역은 장터에서)
            "화면(screen)이 E-로 시작하면(품앗이 메뉴) 품앗이·장터를 말하지 않은 '신청 내역', '내 신청 내역'은 pumasi, "
            "화면(screen)이 D-로 시작하면(장터 메뉴) market. 그 밖의 화면에서만 my_page."
        ),
        "member_request": (  # [AI 추가] 261014
            "본인 정보가 바뀌었거나 틀려서 고쳐 달라는 요청, 또는 품앗이·장터를 이용하고 나서 남기는 칭찬·불만·건의·후기. "
            "예: 전화번호가 바뀌었어, 이사했어, 내 정보 고쳐줘, 품앗이 신청이 편했어요, 품앗이 신청은 그냥 그랬어요, 도와주기로 한 사람이 안 왔어요, "
            "품앗이 온 사람이 일을 대충 했어, 장터 물건이 상했더라, 품앗이 일정을 미리 알려주면 좋겠어요, 이런 게 있으면 좋겠어, "
            "보고할 게 있어, 불편한 게 있었어, 건의할 게 있어. "  # [AI 수정] 261031
            "단, 모집한 품앗이가 끝나고 누가 와서 일했는지 알리는 '품앗이 결과 보고'는 pumasi."
        ),
        # [AI 수정] 261029 일상 대화(other)와 기능 안에서의 후속 발화(followup)를 나눈다
        "followup": (
            "새 기능을 요청하지 않고, 지금 쓰고 있는 기능이나 보고 있는 화면 안에서만 뜻이 통하는 후속 발화. "
            "번호·개수·지시어로 고르기, 짧은 대답, 보고 있는 것을 읽거나 다시 보여 달라는 말. "
            "예: 첫 번째 거, 2개, 언제까지?, 그걸로 해줘, 응, 아니, 됐어, 이거 읽어줘, 다시 보여줘. "
            # [AI 추가] 261116 W-02 에서 「뭐 준비할거 있나?」가 other(일상 대화)로 빠져 C-01 로 나갔다 (터치로 연 화면이라 active_flow 도 없었다)
            "화면(screen)이 공지 상세(C-02·C-03·C-04·C-05)나 복지 상세(W-02)이면 보고 있는 공지·복지 내용을 묻는 말도 followup. "
            "예: 뭐 준비할 거 있나?, 누가 할 수 있어?, 어디 가면 돼?, 돈 들어?, 이거 나도 되나?, 어떻게 하면 돼?."
        ),
        "village_info": (
            "마을 소식, 공지, 복지, 행사, 건강검진, 지원금, 공동수거 등 마을정보 관련 요청. "
            "마을 공지를 보고 있는 중 날짜, 기간, 키워드, 분류 등의 조건으로 공지 목록을 좁혀 달라는 요청도 포함한다. "
            "단, 사용자가 품앗이에 참여하거나 지원하는 의미의 '지원'은 포함하지 않는다."
            # [AI 추가] 261120
            "화면(screen)이 공지·복지 목록(C-01·C-06·C-07·C-08·W-01·W-03)이면 사거나 주문하겠다는 말이 아닌 한, "
            "'임산물 찾아줘', '임산물 거 있나?'처럼 무언가를 찾거나 있는지 묻는 말은 village_info. "
            # [AI 추가] 261125 C-02·W-02 의 「소식 저장」을 말로. 저장한 소식 '보기'는 my_page
            "보고 있는 공지·복지 소식을 저장(관심 등록·북마크)하거나 그 저장을 취소해 달라는 말도 village_info. "
            "예: 저장해줘, 관심 등록해줘, 북마크해줘, 복지 저장해줘, 공지 저장해줘, 저장 취소해줘, 관심 취소해줘. "
        ),
        "market": (
            "이동장터, 장보기, 상품 검색, 물건 주문, 장바구니, 주문 내역 확인, 주문 취소, 장터 방문 일정 관련 요청. "
            "화면(screen)이 D-로 시작하면 '신청 내역 보여줘', '내 신청 내역'처럼 메뉴 이름 없이 신청 내역을 보려는 말도 market. "  # [AI 추가] 261115
            # [AI 추가] 261007 "물 있어?", "계란 살래" 처럼 '장터' 없이 상품만 말하면 일상대화로 빠지던 문제
            # [AI 수정] 261119 「감자 사고 싶어」가 other 로 빠져 하던 기능(품앗이)으로 갔다 (작물을 상품으로 안 보고, 「~고 싶다」를 일상 대화로 봄)
            "'장터'라는 말이 없어도 식료품·생활용품·농산물이 있는지 묻거나 사겠다는(사고 싶다, 사려고, 살래) 말은 장터 요청이다. "
            "예: 물 있어?, 휴지 있어?, 라면 있어?, 계란 살래, 우유 두 팩 줘, 마실 거 뭐 있어?, 반찬거리 뭐 있나, 생활용품 뭐 있어?, "
            "감자 사고 싶어, 사과 좀 사려고, 고추 살 수 있어?, 라면 사고 싶네. "
            "장터 기능 사용 중 상품을 조건에 따라 찾아 달라는 후속 요청도 포함한다. "
            "단, 화면(screen)이 D-01이고 상품 이름 없이 '더 많은 물건 없어?', '이거 말고 더 들어온 거 없어?'처럼 목록의 물건을 더 보여 달라는 말은 next_page."  # [AI 추가] 261112
        ),
        "pumasi": (
            "품앗이, 일손 돕기, 도움 요청, 품앗이 참여·지원, 지원 내역 확인·취소, 품앗이 목록 조회 관련 요청. "
            "현재 품앗이 기능을 사용하는 중 장소, 날짜, 기간 등의 조건으로 목록을 좁혀 달라는 후속 요청도 포함한다. "
            # [AI 추가] 261119 홈에서 「감자 캐는 거 갈게」가 other, 「감자 캐러 갈게」가 market 으로 빠졌다 (작물 이름을 상품으로 봄)
            "'품앗이'라는 말이 없어도 작물을 캐거나 따거나 심는 등 남의 밭일·마을 일을 하러 가겠다, 돕겠다, 일손을 구한다, 그 일을 취소한다는 말은 품앗이다. "
            "작물 이름이 있어도 사거나 주문하는 말이 아니면 장터가 아니다. "
            "단, 작물을 사겠다는 말(수확한 감자 살래), 언제 오는지·있는지 묻는 말(감자 언제 와?, 감자 있어?)은 market. "
            "자기가 한 농사 이야기(오늘 감자 캤어, 고추 따는 게 힘들어)는 other. "
            "예: 감자 캐는 거 갈게, 감자 캐러 갈게, 사과 따는 데 가 볼래, 내일 고추 따러 갈게, 마늘 심으러 갈게, 비닐하우스 고치는 거 갈게, 감자 캐는 거 취소할래, 양파 심을 사람 필요해. "
            "복지제도나 지원금 문의는 여기에 포함하지 않는다. "
            "품앗이를 이용한 소감·칭찬·불만·건의는 '품앗이'라는 말이 있어도 member_request. "  # [AI 추가] 261031
            "화면(screen)이 E-로 시작하면 '신청 내역 보여줘', '내 신청 내역'처럼 메뉴 이름 없이 신청 내역을 보려는 말도 pumasi."  # [AI 추가] 261115
        ),
        "other": (
            "위 영역에 해당하지 않는 일상 대화. "
            "예: 날씨, 안부, 건강 이야기, '손주가 라면을 좋아해'처럼 물건을 사거나 찾지 않는 이야기, '물 마시고 싶다', '배고프다'처럼 지금 먹거나 마시고 싶다는 말. "  # [AI 추가] 261007
            "번호·지시어·짧은 대답처럼 문맥이 있어야 뜻이 통하는 말은 followup."
        ),
        "exit_check": (
            "사용자가 대화나 키오스크 이용 자체를 끝내려는 의사를 명확하게 표현한 경우. "
            "예: 그만하자, 이제 갈란다, 오늘은 여기까지, 이제 끝낼게. "
            "단, 어떤 확인 질문의 답을 기다리는 중 나온 '됐어', '아니', '그냥 둘래', '그만할게' 같은 짧은 답은 종료로 분류하지 않는다."
        ),
}

# [AI 추가] 261110 페이지 넘기기(next_page·prev_page)는 페이지가 있는 화면에서만 고를 수 있게 선택지를 두 벌 둔다
#   - 페이지가 있는 화면: 모든 선택지 ("새 소식 없어?" -> next_page)
#   - 페이지가 없는 화면: 페이지 넘기기를 뺀 선택지 -> next_page 가 절대 나오지 않는다 ("새 소식 없어?" -> village_info)
#   분류기는 화면을 모르므로 설명으로 막는 것보다 선택지에서 빼는 쪽이 확실하다
PAGE_ROUTES = ("next_page", "prev_page")
SUPERVISOR_ROUTE_CHOICE = Choice(instructions=SUPERVISOR_ROUTE_INSTRUCTIONS, criteria=SUPERVISOR_ROUTE_CRITERIA)
SUPERVISOR_ROUTE_CHOICE_NO_PAGES = Choice(
    instructions=SUPERVISOR_ROUTE_INSTRUCTIONS,
    criteria={k: v for k, v in SUPERVISOR_ROUTE_CRITERIA.items() if k not in PAGE_ROUTES},
)

# 사용자의 답을 기다리는 단계 (이때 "됐어", "아니" 같은 말은 종료가 아니라 질문에 대한 답이다) [AI 추가] 260928
WAITING_ACTIONS = {
    # # 품앗이 # #
    # 품앗이 지원
    "pumasi_apply_selection": "품앗이 지원: 지원할 품앗이를 고르는 중",  # [AI 수정] 261019 PUMASI_APPLY_LIST -> pumasi_apply_selection
    "pumasi_apply_confirm": "품앗이 지원: '이 품앗이에 지원하시겠어요?'에 대한 답을 기다리는 중 (\"됐어\", \"아니\"는 지원하지 않겠다는 답, \"다시\", \"딴 거 볼래\"는 다른 품앗이를 보겠다는 답, 못 들었다·다시 말해 달라는 말도 이 질문에 대한 답)",  # [AI 수정] 261124 다시 보기·재질문도 이 질문의 답
    "pumasi_apply_conflict_confirm": "품앗이 지원: 같은 시간대에 겹치는 두 품앗이 중 어느 것에 참여할지 답을 기다리는 중",
    # 품앗이 모집 등록
    "PUMASI_REQUEST_COLLECTING": "품앗이 모집 등록: 날짜·시간·장소·할 일 등 모집 내용을 묻고 답을 기다리는 중 (\"됐어\", \"필요없겠다\"는 모집을 그만둔다는 답)",  # pumasi_request_collecting 으로(소문자로) 교체 제안 
    "pumasi_request_confirm": "품앗이 모집 등록: '모집 내용을 확인해 주세요'라고 안내하고 등록·수정·그만두기 답을 기다리는 중 (\"됐어\", \"그만할게\"는 등록하지 않겠다는 답)",  # [AI 수정] 261023 pumasi_confirm -> pumasi_request_confirm  # [AI 수정] 261030
    # 품앗이 지원 취소
    "pumasi_cancel_selection": "품앗이 지원 취소: 취소할 품앗이를 고르는 중 (\"됐어\", \"그냥 둘래\"는 취소를 그만둔다는 답)",  # [AI 수정] 261019 PUMASI_CANCEL_LIST -> pumasi_cancel_selection
    "pumasi_cancel_confirm": "품앗이 지원 취소: '정말 취소할까요?'에 대한 답을 기다리는 중",
    
    # # 장터 # #
    # 장터 주문 취소 [AI 추가] 260929
    "market_cancel_selection": "장터 주문 취소: 취소할 물건을 고르는 중 (\"됐어\", \"그냥 둘래\"는 취소를 그만둔다는 답)",  # [AI 수정] 261019 MARKET_CANCEL_LIST -> market_cancel_selection
    "market_cancel_confirm": "장터 주문 취소: '이 주문을 정말 취소할까요?'에 대한 답을 기다리는 중",
    
    # 장터 주문 [AI 추가] 261119
    "market_order_missing_info": "장터 주문: '계란은 몇 판 주문하시겠어요?'처럼 담을 상품이나 수량을 묻고 답을 기다리는 중 (\"한 판\", \"두 개\" 같은 수량만 한 말도 그 답이다)",  # 담을 상품이나 수량을 물은 뒤 「한 판」 같은 짧은 대답이 다른 기능·일상 대화로 빠지지 않게
    
    # # 사용자 요청 # #
    # 정보 수정 요청 [AI 추가] 261015
    "info_change_confirm": "정보 수정 요청: 요약 문장을 들려주고 '이 내용이 맞나요?'에 대한 답을 기다리는 중 (\"아니\"는 요약이 틀렸다는 답, \"됐어\"는 요청을 그만둔다는 답)",
    # 이용 후기·건의 [AI 추가] 261015
    "feedback_confirm": "이용 후기: 요약 문장을 들려주고 '이 내용으로 전달할까요?'에 대한 답을 기다리는 중 (\"아니\"는 요약이 틀렸다는 답, \"됐어\"는 전하지 않겠다는 답)",
}

# [AI 추가] 261118 이 질문에 대답할 수 있는 화면 묶음. FE 가 실제로 여는 화면 기준 (FE 회신 261109 짝 표)
PUMASI_REQUEST_GROUP = {"E-02", "E-02d", "E-03", "E-03p", "E-03a", "E-03e", "E-04"}
WAITING_SCREENS = {  # 대답을 받을 수 있는 화면
    "pumasi_apply_selection": {"E-06"},
    "pumasi_apply_confirm": {"E-07", "E-08"},  # [AI 수정] 261118 "지원하시겠어요?" 발화에 대한 화면으로 E-08 추가
    # "pumasi_apply_conflict_confirm": {"E-07"},  # ← 실제 화면 확인 필요
    "PUMASI_REQUEST_COLLECTING": PUMASI_REQUEST_GROUP,  # 묻는 중에 화면이 계속 바뀌니 한 묶음
    "pumasi_request_confirm": PUMASI_REQUEST_GROUP,
    "pumasi_cancel_selection": {"E-10"},
    "pumasi_cancel_confirm": {"E-10"},
    "market_cancel_selection": {"D-06"},
    "market_cancel_confirm": {"D-06"},
    # info_change_confirm · feedback_confirm 은 화면을 안 옮김 → 표에 없음 → 지우지 않는다 (나중에 질문한 화면 기억 추가 예정)
}

# 자유롭게 답하는 질문을 기다리는 단계: 
# 답에 '기초연금', '지원', '소득' 같은 말이 섞여 다른 기능(마을정보 등)으로 빠지기 쉬우므로 분류하지 않고 진행 중인 기능으로 보낸다. 
# 그만두는 말은 그 노드가 처리한다. [AI 추가] 261015
FREE_ANSWER_ACTIONS = {
    "INFO_CHANGE_TOPIC": "member_request",
    "INFO_CHANGE_DETAIL": "member_request",
    # 이용 후기: "품앗이", "공동구매", "장터 차가 안 왔어" 같은 답이 품앗이·장터 기능으로 빠지지 않도록 [AI 추가] 261015
    "FEEDBACK_SERVICE": "member_request",
    "FEEDBACK_CATEGORY": "member_request",
    "FEEDBACK_DETAIL": "member_request",
}

# 기능별로 진행 중이던 단계를 비우는 값 (기능 전환, 대화 종료 때 사용) [AI 추가] 260928
def flow_state_reset() -> dict:
    return {
        "action": None,
        "last_question": None,  # [AI 추가] 261120 기다리던 질문이 풀리면 재질문할 질문도 없다

        # 장터
        "market_intent": None,
        "market_visit_list": [],
        "market_order_phase": None,
        "market_items_on_hold": {},  # [AI 수정] 261017
        "market_missing_fields": [],
        "market_confirm": None,
        "market_product_list": [],  # [AI 추가] 260929
        "market_cancel_list": [], "selected_market_cancel": None, "market_cancel_confirm": None,  # [AI 추가] 260929
        "market_edit_list": [], "selected_market_edit": None, "market_edit_confirm": None, "market_edit_pending": None,  # [AI 추가] 261103

        # 품앗이
        "pumasi_intent": None,
        "pumasi_help_request_list": [],
        "my_pumasi_application_list": [],  # [AI 추가] 260929
        "selected_pumasi": None,
        "pumasi_apply_confirm": None,
        "conflicting_pumasi": None,
        "pumasi_apply_confirm_conflict": None,
        "pumasi_apply_phase": None,
        "pumasi_request_state": None,
        "pumasi_missing_fields": [],
        "pumasi_confirm": None,
        "pumasi_cancel_list": [], "selected_pumasi_cancel": None, "pumasi_cancel_confirm": None,

        # 마을 공지
        "village_intent": None,
        "notice_list": [],
        "current_notice_id": None,
        "current_notice_version_no": None,  # [AI 추가] 260929
        "question": None,
        "notice_context": {},
        
        # 회원 요청 [AI 추가] 261014
        "member_request_intent": None,
        "info_change_state": None,  # [AI 추가] 261015
        "info_change_next": None,
        "feedback_state": None,  # [AI 추가] 261015
        "feedback_next": None,
    }


# [AI 추가] 261123
def spoken_on_screen(state: AppState) -> Optional[dict]:  # 지금 화면에 해당하는 last_spoken. 화면·대상·버전 중 하나라도 다르면 None
    spoken = state.get("last_spoken") or {}
    screen = state.get("screen_context") or {}
    if not spoken or screen.get("screen") != spoken.get("screen"):
        return None
    if str(screen.get("record_id")) != str(spoken.get("target_id")):  # 화면이 다른 공지를 띄움 (또는 공지 ID 를 안 보냄)
        return None
    if screen.get("version_no") and spoken.get("version_no") and screen["version_no"] != spoken["version_no"]:  # 공지가 고쳐짐
        return None
    return spoken

# # screen guard 노드 [AI 추가] 261118 # #
def guard_waiting_question(state: AppState):  # [AI 수정] 261123 screen_guard_node 에서 기다리던 질문 부분을 이름만 나눔 (내용은 그대로)
    action = state.get("action")
    now = (state.get("screen_context") or {}).get("screen")
    remember = {"last_request_screen": now}  # 지난 턴의 화면: 매 턴 저장 -> 다음 턴 비교 기준
    clear = {  # 기다리던 질문 지우기 (담아 둔 물건·주문 단계는 남김)
        **remember,
        **flow_state_reset(),
        "market_items_on_hold": state.get("market_items_on_hold") or {},
        "market_order_phase": state.get("market_order_phase"),
        **pause_market_order(state),
    }
    
    # [AI 추가] 261119 FE 회신 — F-02 [나가기]로 공동구매를 버렸으면 주문 단계·수량 묻던 물건을 비운다
    #   screen 이 없거나 D- 로 바로 다시 들어온 경우에도 비운다 (그래서 아래 검사들보다 먼저)
    if (state.get("screen_context") or {}).get("market_cart_cleared"):  # state["screen_context"]["market_cart_cleared"] = True
        dropped = {"market_order_phase": None, "market_items_on_hold": {}, "market_confirm": None}  # market_order_phase, market_items_on_hold, market_confirm을 비움
        if (action or "").lower().startswith(("market", "open_market")):  # 직전 action이 market나 open_market으로 시작하면
            dropped["action"] = None  # 그 주문하며 남은 action(market나 open_market으로 시작한)도 (market_confirm 등) 비움
        
        # [AI 추가] 261119 FE 확인 부탁 3번 — 공동구매 밖(홈 등)이면 하던 기능(장터)도 끝낸다
        #   남겨 두면 「응」 한마디가 후속 발화로 장터에 가서, 다시 담은 장바구니로 「이대로 주문할까요?」를 물었다 (active_flow="market"으로 유지됐기 때문)
        #   「주문해 줘」처럼 분명히 말하면 분류기가 장터로 보낸다. D- 로 다시 들어왔거나 화면을 모르면 그대로 둔다 (「두 개」 -> 「어떤 물건을 두 개 ~」)
        if now and not now.startswith("D-") and state.get("active_flow") == "market":
            dropped["active_flow"] = None  # 주문 단계를 비우면서 active_flow도 비운다
        
        return {**remember, **dropped}

    if not now:
        return remember

    if now == "F-02": # [AI 추가] 261118 F-02 예외: 본 화면에서(작성하던 내용 그만둘까요?) 온 요청은 질문을 지우지도 화면을 기억하지도 않음
        return {}
    
    # [AI 추가] 261118 FE 회신 — 터치로 공동구매 밖에 나가면 말로 다른 기능에 갈 때처럼 "주문할까요?" 확인만 담는 단계로 되돌린다
    #   (「이대로 주문할까요?」 뒤 [나가기] -> 다시 담기 -> 다른 데서 「응」이 확인 질문 없이 주문되는 것을 막는다)
    if not now.startswith("D-"):
        remember = {**remember, **pause_market_order(state)}
    
    # (1) 화면을 옮기며 묻는 질문
    if action in WAITING_SCREENS:
        return remember if now in WAITING_SCREENS[action] else clear

    # (2) 화면을 안 옮기는 질문
    asked = state.get("last_request_screen")
    if not asked or now == asked:
        return remember
    if action in WAITING_ACTIONS or action in FREE_ANSWER_ACTIONS:
        return clear
    if state.get("exit_confirm_pending"):
        return {**remember, "exit_confirm_pending": False}
    
    return remember

# 사용자가 질문을 띄운 화면을 떠나면 기다리던 질문을 지우는 함수 (FE 회신 261109 「질문한 화면」)
#   예: D-06 에서 "정말 취소할까요?" 를 묻고, 터치로 C-06 에 가서 "응" 하면 취소 승낙으로 보지 않는다
def screen_guard_node(state: AppState):
    # [AI 추가] 261123 방금 읽어 준 답(last_spoken)은 그 화면·대상에 있을 동안만 남긴다 (떠났으면 지움 -> 늦은 「뭐라고?」에 옛 답을 읽지 않음)
    drop_spoken = {"last_spoken": None} if state.get("last_spoken") and not spoken_on_screen(state) else {}
    return {**guard_waiting_question(state), **question_on_screen(state), **drop_spoken}  # [AI 수정] 261124 화면으로 기다리는 질문 알아보기 추가

# [AI 추가] 261124 PM 요청 ② — 확인 질문 화면은 화면 자체가 질문이다 (E-08 = 「이 품앗이에 지원하시겠어요?」).
#   버튼으로 들어왔든 음성으로 들어왔든, AI 가 소리로 물은 기록(last_question)이 없어도
#   요청에 함께 온 화면 정보(screen·record_id)로 「이 대상에 대한 답을 기다리는 중」으로 본다.
#   [AI 수정] 261124 재질문 말일 때만이 아니라 이 화면의 모든 말을 그 질문의 대답으로 본다
#     -> 버튼 진입도 음성 진입과 같은 대답 분류(신청 / 다시 보기·거절 / 재질문)를 탄다. 정규식에 없는 재질문도 분류기가 뜻으로 받는다
#     -> 「응」「신청할게」는 화면의 [신청하기]와 같은 대답이다. 재질문만으로는 신청하지 않는다
#   - 화면에 들어올 때 자동으로 묻지 않는다 (AI 는 말했을 때만 불린다)
#   - 음성으로 물은 질문이 아직 유효하면 건드리지 않는다
#   - 다른 기능 요청(「계란 사고 싶어」)은 supervisor 가 그 기능으로 보낸다 (기능 전환 때 이 상태도 지워진다)
# 화면 -> 화면 대상 ID 로 「기다리는 질문」 상태를 만드는 함수 (각 기능 노드 파일에 둔다).
#   만든 상태의 action 은 REPEAT_QUESTION_NODES 와 WAITING_ACTIONS 에 있어야 한다. 새 화면은 여기에 한 줄씩 늘린다 (예: 장터 취소 확인 D-06)
SCREEN_QUESTIONS = {  # 재질문을 받는 화면
    APPLY_CONFIRM_SCREEN: apply_confirm_from_screen,  # E-08 품앗이 지원 확인 (pumasi.py)
}
def question_on_screen(state: AppState) -> dict:
    screen = state.get("screen_context") or {}
    make_question = SCREEN_QUESTIONS.get(screen.get("screen"))
    record_id = screen.get("record_id")
    if not make_question or not record_id:
        return {}
    if valid_waiting_question(state):  # 음성으로 물은 질문이 그대로 있음 -> 지금처럼
        return {}
    print(f"[재질문] {screen.get('screen')} 화면의 대상({record_id})에 대한 질문의 대답으로 본다 (버튼 진입 포함)")
    return make_question(str(record_id))

# [AI 추가] 261120 재질문 처리 (PM 기준, 첫 적용 FE-F50 품앗이 지원 확인 E-08)
#   「뭐라고?」「다시 말해 줘」「잘 안 들려」 -> 기다리던 확인 질문을 다시 읽고 새 대답을 받는다.
#   Jev 분류에 선택지를 넣지 않는다: 확인 분류(confirm/reject)가 이 말을 둘 중 하나로 억지로 나누면 지원이 되거나 거절된다.
#   공백·문장부호를 지운 말 전체가 맞을 때만 (「뭐 준비해야 해?」「우유 다시 담아 줘」는 새 요청이라 supervisor 로)
REPEAT_ASK_RE = re.compile(
    r"(?:아니|어|응|네)?"  # 「어 뭐라고?」 (「네?」 한 단어는 fast_text 뒤 「네」라서 승낙과 구별할 수 없으니 넣지 않는다)
    r"(?:뭐|머|뭐여|뭣이여|뭐시여|뭐라고|머라고|뭐라구|뭐라고요|뭐라구요|뭐라고했어|뭐라고했어요|뭐라고하셨어요|뭐라카노|뭐라고했지"
    # [AI 수정] 261124 뜻이 여러 개인 말(「다시」「다시요」「다시 한번」「한번 더」 혼자)은 뺀다: E-08 [다시 보기]처럼 다른 품앗이를 보겠다는 뜻일 수 있다
    #   -> 규칙으로 가로채지 않고 각 질문의 분류기(예: PUMASI_APPLY_CONFIRM_CHOICE 의 repeat)가 뜻으로 판단한다
    r"|다시말해줘|다시말해줘요|다시말해주세요|다시한번말해줘|다시한번말해주세요|한번더말해줘|한번더말해주세요"
    r"|다시들려줘|다시들려주세요|다시읽어줘|다시읽어주세요"
    r"|잘못들었어|잘못들었어요|잘못들었는데|잘못들었는데요|못들었어|못들었어요|못들었는데|못들었는데요"
    r"|잘안들려|잘안들려요|안들려|안들려요|잘안들리는데|안들리는데|잘안들렸어|안들렸어)"
)
def is_repeat_ask(text: str) -> bool:
    return bool(REPEAT_ASK_RE.fullmatch(fast_text(text)))

# 재질문을 받는 질문: action -> (다시 물을 노드, 지금 대상 ID 를 꺼내는 함수)
#   다시 물을 노드는 질문만 만들고 등록·주문을 부르지 않아야 한다. 장터 수량 질문 등은 여기에 한 줄씩 늘린다
REPEAT_QUESTION_NODES = {
    "pumasi_apply_confirm": ("confirm_pumasi_apply", lambda state: (state.get("selected_pumasi") or {}).get("help_request_id")),  # 품앗이 지원에 대한 재질문
    # 추후에 장터구매 및 공지에 대한 재질문 로직이 필요할 때 여기에 추기할 것
}
def valid_waiting_question(state: AppState) -> Optional[dict]:  # 지금도 유효한 last_question. 행동·화면·대상 중 하나라도 다르면 None
    question = state.get("last_question") or {}  # 이 칸이 없던 옛 대화 기록이면 {} -> None
    action = state.get("action")
    if action not in REPEAT_QUESTION_NODES or question.get("action") != action:
        return None
    if (state.get("screen_context") or {}).get("screen") != question.get("screen"):  # 화면을 모르거나 다른 화면이면 되살리지 않는다
        return None
    _, target_of = REPEAT_QUESTION_NODES[action]
    if str(target_of(state)) != str(question.get("target_id")):
        return None
    return question


# # [AI 추가] 261123 재질문 — 기다리는 질문이 아니라 방금 읽어 준 답을 다시 읽는 화면 (첫 적용: 공지 상세 C-02) # #
#   답을 저장해 두었다가 그대로 읽으므로 LLM(RAG)을 다시 부르지 않는다. 다른 공지 상세 화면(C-03~C-05)·복지 상세(W-02)는 여기에 늘린다
REPEAT_SPOKEN_SCREENS = {"C-02", "W-02"}
REPEAT_SPOKEN_COMMAND = "REPEAT_ANSWER"  # 이번 턴에만 보내는 명령(kiosk_command) -> 응답 action. 이동표에 없어 screen null (화면·쪽 그대로, 소리만)
REPEAT_NOTHING_MESSAGE = "무엇을 다시 묻고 싶으신가요?"  # 이 화면에서 아직 읽어 준 답이 없을 때 (버튼으로 들어와 바로 「뭐라고?」)
def repeat_spoken_node(state: AppState):  # 방금 읽어 준 답을 그대로 다시 읽는다. 없으면 무엇을 다시 물을지 묻는다
    # action(진행 단계)·current_notice_id 는 건드리지 않는다 -> 다음 「모집 인원은?」도 보던 공지 질문으로 그대로 간다
    if spoken := spoken_on_screen(state):
        print("[재질문] 방금 읽어 준 답을 다시 읽는다 (LLM 없음)")
        return {"response": spoken.get("response") or "", "speech": spoken.get("speech"), "kiosk_command": REPEAT_SPOKEN_COMMAND}
    print("[재질문] 이 화면에서 읽어 준 답이 없어 무엇을 다시 물을지 묻는다")
    return {"response": REPEAT_NOTHING_MESSAGE, "kiosk_command": REPEAT_SPOKEN_COMMAND}

def route_after_screen_guard(state: AppState):  # (라우팅 함수) 상태는 바꾸지 않고 갈 곳만 정한다
    # 1. 재질문 확인
    if not is_repeat_ask(state.get("user_message", "")):  # 재질문이 아니면
        return "supervisor"  # 그냥 일반 supervisor 분류

    # 2. 재질문이 맞음
    if valid_waiting_question(state):
        print("[재질문] 기다리던 질문을 다시 묻는다 (rule-based)")
        return REPEAT_QUESTION_NODES[state["action"]][0]  # 아까 했던 질문을 다시 묻는다.

    # 3. 재질문이 아니면 다시 말해달라는 요청인지 확인
    if (state.get("screen_context") or {}).get("screen") in REPEAT_SPOKEN_SCREENS:  # [AI 추가] 261123 그냥 다시 말해달라는 요청이면
        return "repeat_spoken"  # 다시 말해 준다.
    
    # 재질문도 아니고 다시 말해달라는 요청도 아니면
    return "supervisor"  # 그냥 supervisor 분류


# # Supervisor 노드 # #
def supervisor_node(state: AppState):
    text = state.get("user_message", "").strip()
    waiting = WAITING_ACTIONS.get(state.get("action"))  # [AI 추가] 260928  사용자의 어떤 답을 기다리고 있는지

    # 본인 확인 창을 띄우라는 명령은 한 번만 보낸다. 다음 턴에 남아 있으면 창이 다시 뜨므로 지운다.
    # clear_login = {"action": None} if state.get("action") == "OPEN_IDENTITY" else {}  # [AI 추가] 260929
    clear_login = {"action": None} if state.get("action") in ("OPEN_IDENTITY", "OPEN_SIGNUP", *FACE_ENROLL_ACTIONS) else {}  # [AI 추가] 261021  [AI 수정] 261117 얼굴 등록 제안 대답도 한 번만

    # 불확실한 슬롯 목록은 그 턴에만 의미가 있다. 다음 턴에 남아 있으면 이전 값이 응답에 다시 나가므로 매 턴 비운다. [AI 추가] 261014
    # 소리 조절 명령도 그 턴에만 보낸다. [AI 추가] 261028
    clear_turn = {"uncertain_fields": [], "kiosk_command": None, "kiosk_route": None}

    # [AI 추가] 261117 얼굴 등록 제안 카드(A-04F) 위가 아니면 알 수 없는 대답 횟수를 0으로 (카드 위에서는 소리 조절 등이 끼어도 이어서 센다)
    face_offer = is_face_offer_screen(state)
    if not face_offer:
        clear_turn["face_enroll_unclear_count"] = 0

    # 종료 확인 질문에 대한 답변을 기다리는 중이면 일반 의도 분류를 하지 않고 종료 확인 노드로 보낸다.
    if state.get("exit_confirm_pending"):
        return {
            **clear_login,  # [AI 추가] 260929
            **clear_turn,  # [AI 추가] 261014
            "selected_agent": "exit_check",
            "should_end": False,
        }

    if free_answer_flow := FREE_ANSWER_ACTIONS.get(state.get("action")):  # [AI 추가] 261015
        return {
            **clear_turn,
            "selected_agent": free_answer_flow,
            "should_end": False,
        }

    # # 에이전트 라우팅 # #
    screen_notice = notice_on_screen(state)  # 화면에 공지가 떠 있으면(터치로 연 공지 포함) 그 공지가 보던 공지다 [AI 추가] 261029
    current_notice_id = screen_notice.get("current_notice_id") or state.get("current_notice_id")  # [AI 수정] 261029
    
    # [AI 추가] 261116 복지 상세(W-02)를 보고 있으면 그 사업이 지금 보는 것이다 (분류기에 "하나를 골라 보는 중" 으로 알린다. 예전에 본 공지 ID 보다 먼저)
    current_notice_id = welfare_detail_on_screen(state) or current_notice_id
    active_flow = state.get("active_flow")

    # [AI 추가] 261117 얼굴 등록 제안 카드(A-04F): 분류기에 「얼굴 등록 제안의 답을 기다리는 중」으로 알린다.
    # 분류 뒤 다른 기능 요청이면 그 기능으로 / 후속 발화·일상 대화면 얼굴 등록 제안 노드로 보낸다 (아래)
    if face_offer:
        waiting = FACE_OFFER_WAITING

    # [AI 추가] 261105 「지난번과 같아요」 같은 짧은 재구매 말은 장터를 아직 안 쓰고 있으면(공동구매 화면에 막 들어옴)
    # 분류기가 followup 으로 보고 장터로 보내지 않는다 -> 분류 없이 장터로. 다른 기능 중이면 지금처럼 분류기에 맡긴다
    if is_market_reorder(text) and active_flow in (None, "market"):
        print("[supervisor-fastpath] market reorder")
        return {
            **clear_login,
            **clear_turn,
            "selected_agent": "market",
            "should_end": False,
            "active_flow": "market",
        }

    # 1. 우선 현재 발화의 의도를 판단 [AI 수정] 260928
    decision = supervisor_classifier.invoke(  # [AI 수정] 261007
        {
            "state": {
                "user_message": text,
                "current_notice_id": current_notice_id,  # supervisor에게 현재 공지 하나를 골라서 보고있는지, 보고있다면 어떤 공지인지 id로 알려주기
                "active_flow": active_flow,
                "waiting": waiting,
                "screen": (state.get("screen_context") or {}).get("screen"),  # [AI 추가] 261111 supervisor에게 지금 무슨 화면인지 알려주기
            },
            "questions": {
                # [AI 수정] 261110 페이지가 없는 화면에서는 페이지 넘기기를 뺀 선택지
                "route": SUPERVISOR_ROUTE_CHOICE if is_paged_screen(state) else SUPERVISOR_ROUTE_CHOICE_NO_PAGES,
            },
        }
    )

    route_answer = decision.choices["route"]
    route = route_answer.choice

    print(
        "[Supervisor (jev)]",
        {
            "route": route,
            "confidence": route_answer.confidence,
            "probabilities": route_answer.probabilities,
        }
    )

    # [AI 추가] 261029
    # 마을 공지에 대한 후속 발화
    # 다른 기능의(품앗이, 장터 등) 화면에서 화면 조작 등으로 지자체·이장·복지 공지 목록 화면(C-06·C-07·W-01)으로 옮겼을 때 "이거 읽어줘" 같은 발화를 현재 공지 화면에 대한 후속발화(followup)가 되도록. 즉, 화면을 기준으로 작동
    # 진행 중인 기능이 있든 없든 해당 공지 화면에 대한 후속 발화로 본다
    # [AI 수정] 261116 복지 상세 화면(W-02)도 포함: "어디서 해?", "서류 뭐 필요해?" 를 그 복지 사업에 대한 질문으로
    if route == "followup" and (screen_notice or source_on_screen(state) or welfare_on_screen(state) or welfare_detail_on_screen(state)):  # [AI 수정] 261110 "첫 번째 거", "이거 읽어줘", "그거 신청할래" 같은 말을했고, 현재 화면은 공지일 때
        route = "village_info"  # 공지에 대한 기능으로 판단 (공지 화면이니까)

    # [AI 추가] 261117 얼굴 등록 제안 카드(A-04F)에서 기능 요청이 아닌 말(「그래 한번 해 보지」「뭐라고?」「오늘 날씨 좋네」)은 제안에 대한 대답으로 본다.
    # 하던 기능(active_flow)은 건드리지 않는다
    if face_offer and route in ("followup", "other"):
        return {
            **clear_login,
            **clear_turn,
            "selected_agent": "face_enroll",
            "should_end": False,
        }

    # 2. 종료 의사
    if route == "exit_check":  # [AI 수정] 261007
        return {
            **clear_login,  # [AI 추가] 260929
            **clear_turn,  # [AI 추가] 261014
            "selected_agent": "exit_check",
            "should_end": False,
            "active_flow": None,
        }

    # 3. 로그인(본인 확인) 요청: 창만 띄우고, 하던 기능(active_flow)은 그대로 둔다. [AI 추가] 260929
    # 본인 확인 뒤 "주문할래"처럼 이어서 말하면 하던 기능으로 돌아간다.
    if route == "login":  # [AI 수정] 261007
        return {
            **clear_turn,  # [AI 추가] 261014
            "selected_agent": "login",
            "should_end": False,
        }
    
    # 4. 소리 크기 조절·쪽 넘기기 요청: 하던 기능(active_flow)과 답을 기다리던 단계(action)는 그대로 둔다. [AI 추가] 261028
    # [AI 수정] 261110 쪽 넘기기(next_page·prev_page)도 같은 목록을 계속 보는 것이라 대화를 지우지 않는다 (아래 go_back 과 다르다)
    #   지우면 넘긴 뒤 "첫 번째 거"가 그 목록(검색 결과 등) 안에서 동작하지 않는다
    if route in ("volume_up", "volume_down", "next_page", "prev_page"):
        return {
            **clear_turn,
            "selected_agent": "kiosk_control",
            "kiosk_route": route,
            "should_end": False,
        }

    # 5. 화면 이동 요청: 보던 맥락을 떠나므로 답을 기다리던 단계를 지운다. [AI 추가] 261108
    if route in ("go_back", "go_home"):
        reset = flow_state_reset()
        reset["market_items_on_hold"] = state.get("market_items_on_hold") or {}  # 담아 둔 물건은 유지
        
        # 품앗이 모집 화면 안에서 뒤로 가면 Front 가 입력을 남기므로 모집 값도 남긴다 [AI 추가] 261109
        screen = (state.get("screen_context") or {}).get("screen")
        if route == "go_back" and screen in PUMASI_REQUEST_SCREENS:
            reset["pumasi_request_state"] = state.get("pumasi_request_state")

        # [AI 추가] 261116 FE-F09 통합 검색 결과(C-08)에서 상세(C-02·W-02)를 열었다가 말로 뒤로 가면 화면에서 보던 결과·쪽으로 돌아간다
        # -> 통합 목록(news_items)은 남겨야 돌아온 뒤 "5번" 이 같은 목록 기준이 된다.
        # [AI 수정] 261118 한 분류 공지 검색 결과(C-08)도 같다: 검색 목록(items, searched)을 남겨야 돌아온 뒤 "두 번째 거"가 검색 목록 기준이 된다 (notice.py 6-1)
        # 처음으로(go_home)는 지금처럼 모두 비운다
        notice_context = state.get("notice_context") or {}
        news_items = notice_context.get("news_items")

        # (1) 통합 검색 (지자체·마을이장·복지를 한 번에 찾음, action OPEN_NEWS_SEARCH_RESULT)
        #     - 목록: news_items (분류가 섞인 항목, 화면 번호가 쪽을 넘어 이어짐: 2쪽 = 4~6번)
        #     - 상세: 공지면 C-02, 복지면 W-02
        #     - 번호 세는 곳: notice.py 6-0 (전체 번호 + 화면이 보낸 visible_items)
        if route == "go_back" and news_items:
            reset["notice_context"] = {"news_items": news_items}

        # (2) 한 분류 공지 검색 (공지만 찾음, action OPEN_NOTICE_LIST 등 + searched_ids) [AI 추가] 261118
        #     - 목록: items + searched=True (공지만, 번호는 쪽마다 1부터)
        #     - 상세: C-02
        #     - 번호 세는 곳: notice.py 6-1 (화면이 보낸 visible_ids 가 모두 이 목록 안에 있으면 지금 쪽 기준)
        #     - searched 가 없으면 6-1 을 건너뛰고 최근 공지 목록으로 세서, 화면 번호와 다른 공지가 열렸다
        elif route == "go_back" and notice_context.get("searched") and notice_context.get("items"):
            reset["notice_context"] = {"items": notice_context["items"], "searched": True}

        return {
            **clear_turn,
            **reset,
            **({"active_flow": None} if route == "go_home" else {}),
            "selected_agent": "kiosk_control",
            "kiosk_route": route,
            "should_end": False,
        }

    # 6. 회원가입 요청 [AI 추가] 261021
    if route == "signup":
        return {
            **clear_turn, 
            "selected_agent": "signup", 
            "should_end": False
        }

    # 7. 명확하게 다른 기능을 요청했다면 그쪽으로 전환
    if route in ["village_info", "market", "pumasi", "member_request", "my_page"]:  # [AI 수정] 261014 [AI 수정] 261115 my_page
        # 다른 기능으로 넘어가면 이전 기능에서 진행 중이던 단계(action 등)를 비운다.
        # 나중에 그 기능으로 돌아왔을 때 끝나지 않은 단계(예: 품앗이 취소 확인)에서 이어지는 현상 방지 목적
        # reset = flow_state_reset() if decision.route != active_flow else {}  # [AI 수정] 260928
        reset = flow_state_reset() if route != active_flow else {}  # [AI 수정] 261007

        # 단, 장터에서 담아 둔 물건은 잠시 다른 기능을 써도 남긴다 (확인 단계만 되돌린다) [AI 추가] 260929
        # 대화를 끝낼 때(end_session_node)는 다음 사용자를 위해 모두 비운다.
        if reset:
            reset = {
                **reset,
                "market_items_on_hold": state.get("market_items_on_hold") or {},  # [AI 수정] 261017
                "market_order_phase": state.get("market_order_phase"),
                **pause_market_order(state),
            }

        return {
            **clear_login,  # [AI 추가] 260929
            **clear_turn,  # [AI 추가] 261014
            **reset,  # [AI 수정] 260928
            **(screen_notice if route == "village_info" else {}),  # 기능 전환 초기화(reset) 뒤에 넣어 화면의 공지가 지워지지 않게 [AI 추가] 261029
            # "selected_agent": decision.route,
            "selected_agent": route,  # [AI 수정] 261007
            "should_end": False,
            # "active_flow": decision.route, 
            "active_flow": route,  # [AI 수정] 261007
        }

    # 4. 후속 발화(followup)·일상 대화(other)라면 기존 대화 문맥 유지 — 무엇을 가리키는지는 그 기능 노드가 판단한다
    if route in ("followup", "other") and active_flow:  # [AI 수정] 261029 followup 추가
        return {
            **clear_login,  # [AI 추가] 260929
            **clear_turn,  # [AI 추가] 261014
            **(screen_notice if active_flow == "village_info" else {}),  # 마을소식 중 터치로 다른 공지를 열었으면 그 공지 [AI 추가] 261029
            "selected_agent": active_flow,
            "should_end": False,
        }

    # 4-1. 어느 기능에도 속하지 않은 화면에서의 후속 발화("첫 번째 거") -> 화면은 그대로 두고 메뉴를 고르라고만 안내 [AI 추가] 261029
    if route == "followup":
        return {
            **clear_login,
            **clear_turn,
            "selected_agent": "no_context",
            "should_end": False,
        }

    # 5. 진행 중인 기능도 없으면 일반 대화
    return {
        **clear_login,  # [AI 추가] 260929
        **clear_turn,  # [AI 추가] 261014
        "selected_agent": "other",
        "should_end": False,
    }

def route_after_supervisor(state: AppState):
    return state.get("selected_agent", "other")

# 어느 기능에도 속하지 않은 화면에서 "첫 번째 거", "응" 처럼 문맥이 있어야 뜻이 통하는 말 [AI 추가] 261029
def no_context_node(state: AppState):
    return {"action": None, "response": "어떤 것을 말씀하시는지 먼저 메뉴를 골라 주세요."}  # 무엇을 가리키는지 알 수 없으므로 화면은 바꾸지 않고(action 없음) 메뉴를 먼저 고르라고 안내한다


# # 대화 세선 종료 # #
# 종료할지 말지 결정
EXIT_CONFIRM_CHOICE = Choice(  # [AI 수정] 261016
    instructions="'종료하시겠어요?'라는 질문에 대한 사용자 응답을 분류한다.",
    criteria={
        "confirm": (
            "사용자가 종료에 명확히 동의한 경우. "
            "예: 그래, 응, 네, 끝내, 종료해, 이제 갈게, 그만할래, 맞아."
        ),
        "reject": (
            "사용자가 종료를 원하지 않거나 계속 이용하겠다고 한 경우, "
            "또는 종료 의사가 명확하지 않은 경우. "
            "예: 아니, 계속할래, 잠깐만, 더 볼래, 아직 아니야, 무슨 말이야, 잘 모르겠어."
        ),
    },
)

def confirm_end_session_node(state: AppState):  # 종료 여부 확인 노드
    # 1. 종료 의사를 밝히면 우산 종료 여부만 묻는다
    if not state.get("exit_confirm_pending"):  # 실행 도중에는 exit_confirm_pending가 False
        return {
            "response": "종료하시겠어요?",
            "exit_confirm_pending": True,  # 종료할건지 물어보는 단계니까 True
            "exit_confirm_decision": None,
        }

    # 2. 이제 사용자가 종료 여부를 밝힐 시간
    text = state.get("user_message", "").strip()
    
    # [AI 수정] 261016
    decision = supervisor_classifier.invoke(
        {
            "state": {"user_message": text},
            "questions": {"exit_confirm": EXIT_CONFIRM_CHOICE},
        }
    )

    exit_answer = decision.choices["exit_confirm"]
    print(
        "[종료 확인 (jev)]",
        {
            "choice": exit_answer.choice,
            "confidence": exit_answer.confidence,
            "probabilities": exit_answer.probabilities,
        }
    )
    # # Jev # #

    # if decision.decision == "confirm":
    if exit_answer.choice == "confirm":  # 사용자가 종료 수락
        return {
            "exit_confirm_pending": False,
            "exit_confirm_decision": "exit",  # 종료 결정
        }

    return {  # 종료를 거절
        "response": "네, 계속 이용하시면 돼요.",
        "exit_confirm_pending": False,
        "exit_confirm_decision": "continue", # 계속 대화 진행
    }

def route_after_confirm_end_session(state: AppState):  # (라우팅 함수) 종료 여부 확인
    # 아직 "종료하시겠어요?"에 대한 답변을 기다리는 상태
    if state.get("exit_confirm_pending"):
        return "wait"

    # 사용자가 종료 의사를 밝힘
    decision = state.get("exit_confirm_decision")

    if decision == "exit":  # 종료
        return "exit"
    
    return "continue"  # 계속 진행

def end_session_node(state: AppState):  # 대화 종료 노드
    return {
        **flow_state_reset(),
        "response": "네, 알겠어요. 다음에 또 말씀해 주세요.",
        "action": "END_SESSION",
        "active_flow": None,
    }