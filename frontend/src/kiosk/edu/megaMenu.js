// 메가커피 키오스크 연습(K-03) — 상품 데이터.  11/27 보람 수정 (프론트 담당 허가: 편의기능 한정)
// 왜: 예전엔 Figma 그림 위에 누름 칸만 올려서 어떤 상품을 눌러도 「(ICE) 할메가미숫커피」 옵션 그림만 떴다.
//     Figma 메뉴 화면 49장의 상품 이름·가격·일시품절을 그대로 옮겨 적고(314칸 · 겹치는 상품 빼면 253개),
//     상품 사진은 그 그림에서 잘라 public/kiosk-edu/megacoffee/items/<id>.webp 로 두었다.
// - orig: 할인 전 가격(취소선) · sold: 일시품절(담을 수 없음) · drink: 음료 옵션(텀블러·샷·시럽·토핑)을 고를 수 있음

export function mcImage(name) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}kiosk-edu/megacoffee/${name}.webp`;
}

export const PRODUCTS = {
  "p001": {"name": "커피&샌드위치 세트", "price": 6900},
  "p002": {"name": "MEGA FRESH\\n샌드위치", "price": 5200},
  "p003": {"name": "딥 초코 체리 프라페", "price": 4400, "drink": true},
  "p004": {"name": "쫀득 모찌 밀크티", "price": 3800, "drink": true},
  "p005": {"name": "(HOT) 매실 모과차", "price": 3500, "sold": true, "drink": true},
  "p006": {"name": "(ICE) 매실 모과차", "price": 3500, "sold": true, "drink": true},
  "p007": {"name": "바삭허니 엠지씨네\\n컵치킨", "price": 4400},
  "p008": {"name": "엠지씨네 마라 떡볶이", "price": 4400},
  "p009": {"name": "꼭꼭 숨었돼지", "price": 0},
  "p010": {"name": "(ICE) 하우스밀크 라떼", "price": 3500, "drink": true},
  "p011": {"name": "(HOT) 무카페인\\n오르조라떼", "price": 3300, "drink": true},
  "p012": {"name": "(ICE) 무카페인\\n오르조라떼", "price": 3300, "drink": true},
  "p013": {"name": "바삭허니 맛있는\\n겨울 세트", "price": 7700},
  "p014": {"name": "밀크티를 참지\\n마라 세트", "price": 8200},
  "p015": {"name": "이 조합으로 먹으면\\n맛있대 세트", "price": 12300},
  "p016": {"name": "달콤한게 땡긴당 세트", "price": 7300},
  "p017": {"name": "중식마녀 마라크림\\n새우토스트", "price": 4600, "sold": true},
  "p018": {"name": "내 맘대로 마라홀 세트", "price": 7600, "sold": true},
  "p019": {"name": "나 혼자만 토핑 UP!\\n단항 큐브 레몬에이드", "price": 3900, "sold": true, "drink": true},
  "p020": {"name": "음, 괜찮은 휴식이군\\n블레이드 초코크림커피", "price": 3900, "drink": true},
  "p021": {"name": "붕괴: 스타레일\\n아크릴 스탠드", "price": 21800},
  "p022": {"name": "붕괴: 스타레일\\n장패드", "price": 22900},
  "p023": {"name": "붕괴: 스타레일\\n캔배지 세트", "price": 10800},
  "p024": {"name": "붕괴: 스타레일\\n아크릴 코스터 (랜덤)", "price": 8500},
  "p025": {"name": "붕괴: 스타레일\\n변온 텀블러 (단항)", "price": 19500, "sold": true},
  "p026": {"name": "붕괴: 스타레일\\n변온 텀블러 (블레이드)", "price": 19500},
  "p027": {"name": "햄치즈에그 샌드위치", "price": 5200, "sold": true},
  "p028": {"name": "에그마요 샌드위치", "price": 5200},
  "p029": {"name": "크래미마요 샌드위치", "price": 5200},
  "p030": {"name": "스파이시 치킨텐더\\n샌드위치", "price": 5800},
  "p031": {"name": "불고기 에그 샌드위치", "price": 5400, "sold": true},
  "p032": {"name": "모짜렐라 바질치킨\\n샌드위치", "price": 5400},
  "p033": {"name": "MY WISH\\n미니로그 키링", "price": 26900, "sold": true},
  "p034": {"name": "MY WISH 스트로우픽\\n& 틴케이스 세트", "price": 15900},
  "p035": {"name": "[굿즈] 하츄핑\\n랜덤 인형 키링", "price": 16900, "sold": true},
  "p036": {"name": "랜덤 티니핑 파츠 3종", "price": 3800},
  "p037": {"name": "듀얼바이오틱 소다\\n레드 루비 갈로어", "price": 2000},
  "p038": {"name": "듀얼바이오틱 소다\\n포지티브 오렌지", "price": 2000},
  "p039": {"name": "듀얼바이오틱 소다\\n클리어레몬", "price": 2000},
  "p040": {"name": "듀얼바이오틱 소다\\n피치망고 호라이즌", "price": 2000},
  "p041": {"name": "포스트바이오틱 에너지\\n드링크 레몬크레스트", "price": 2000},
  "p042": {"name": "포스트바이오틱 에너지\\n드링크 오렌지아워", "price": 2000},
  "p043": {"name": "포스트바이오틱 에너지\\n드링크 트로피칼웨이브", "price": 2000},
  "p044": {"name": "유자생강차", "price": 3300, "drink": true},
  "p045": {"name": "(HOT) 사과유자차", "price": 3500, "drink": true},
  "p046": {"name": "(HOT) 자몽차", "price": 3300, "drink": true},
  "p047": {"name": "저당 골든애플 블랙티", "price": 3500, "drink": true},
  "p048": {"name": "(HOT) 토피넛라떼", "price": 3800, "drink": true},
  "p049": {"name": "(ICE) 토피넛라떼", "price": 3800, "drink": true},
  "p050": {"name": "(ICE) 녹차라떼", "price": 3500, "drink": true},
  "p051": {"name": "플레인퐁크러쉬", "price": 3900, "drink": true},
  "p052": {"name": "저당 꿀배\\nXO야쿠르트", "price": 3700, "drink": true},
  "p053": {"name": "(ICE) 할메가미숫커피", "price": 3100, "drink": true},
  "p054": {"name": "(ICE) 큐브라떼", "price": 4200, "drink": true},
  "p055": {"name": "(ICE) 라이트 바닐라\\n아몬드 라떼", "price": 3900, "drink": true},
  "p056": {"name": "제로 부스트 에이드", "price": 3000, "drink": true},
  "p057": {"name": "블루베리요거트스무디", "price": 3900, "drink": true},
  "p058": {"name": "코코넛커피 스무디", "price": 4800, "drink": true},
  "p059": {"name": "쿠키프라페", "price": 3900, "drink": true},
  "p060": {"name": "요거젤라또\\n초코베리믹스", "price": 3900},
  "p061": {"name": "버터가 쫀득해떡", "price": 1400},
  "p062": {"name": "감자빵", "price": 3500},
  "p063": {"name": "버터버터소금빵", "price": 3200},
  "p064": {"name": "(ICE) 메가리카노", "price": 3300, "drink": true},
  "p065": {"name": "(ICE) 왕메가\\n헛개리카노", "price": 3400, "drink": true},
  "p066": {"name": "왕메가카페라떼", "price": 4400, "drink": true},
  "p067": {"name": "왕메가사과유자차", "price": 4400, "drink": true},
  "p068": {"name": "왕메가초코", "price": 4400, "drink": true},
  "p069": {"name": "왕메가아이스티", "price": 3900, "drink": true},
  "p070": {"name": "(ICE) 할메가커피", "price": 2300, "drink": true},
  "p071": {"name": "(ICE) 왕할메가커피", "price": 3400, "drink": true},
  "p072": {"name": "메가에이드", "price": 3900, "drink": true},
  "p073": {"name": "메가초코 마카롱", "price": 2100},
  "p074": {"name": "메가쿠키(초코칩)", "price": 2000, "sold": true},
  "p075": {"name": "메가쿠키\\n(마카다미아)", "price": 2000},
  "p076": {"name": "버터가 쫀득해떡\\n(6개입)", "price": 8000},
  "p077": {"name": "정신차려 이 각박한\\n세상 속에서 세트", "price": 7300},
  "p078": {"name": "아침엔 정신이\\n헛개 세트", "price": 6300},
  "p079": {"name": "왕메가 스모어\\n듀엣 세트", "price": 7300, "sold": true},
  "p080": {"name": "(NEW) 수고했어\\n오늘도 세트", "price": 5600, "sold": true},
  "p081": {"name": "(NEW) 든든한\\n한끼 먹자 세트", "price": 7300, "sold": true},
  "p082": {"name": "든든한 제로\\n아이스티 세트", "price": 6600, "sold": true},
  "p083": {"name": "든든하게 즐겨봄 세트", "price": 5900, "sold": true},
  "p084": {"name": "너랑 썸탈꺼야 세트", "price": 10200, "sold": true},
  "p085": {"name": "달콤한하루세트", "price": 5500},
  "p086": {"name": "달콤달콤해세트", "price": 5800, "sold": true},
  "p087": {"name": "메가꿀조합세트", "price": 10400, "sold": true},
  "p088": {"name": "더블 아아 세트", "price": 4000},
  "p089": {"name": "아침은 내가\\n챙겨줄게 세트", "price": 5800, "sold": true},
  "p090": {"name": "달콤충전세트", "price": 10000, "sold": true},
  "p091": {"name": "달콤한잔세트", "price": 4100},
  "p092": {"name": "베리설렘세트", "price": 6000},
  "p093": {"name": "달콤 아메 세트", "price": 5700, "sold": true},
  "p094": {"name": "더블 바닐라라떼 세트", "price": 6800},
  "p095": {"name": "더블 따아 세트", "price": 3400},
  "p096": {"name": "더블 라떼 세트", "price": 5800},
  "p097": {"name": "감사합니다", "price": 5500},
  "p098": {"name": "항상 고마워", "price": 4900, "sold": true},
  "p099": {"name": "생일 축하해", "price": 12200, "sold": true},
  "p100": {"name": "달콤한마카롱세트", "price": 12600},
  "p101": {"name": "버터버터소금빵 세트", "price": 4900, "sold": true},
  "p102": {"name": "버터버터소금빵\\n(쥬에그잼) 세트", "price": 5500, "sold": true},
  "p103": {"name": "늘 감사해요", "price": 6700, "sold": true},
  "p104": {"name": "기분좋은 하루 보내요", "price": 6100},
  "p105": {"name": "크로크무슈 세트", "price": 5500, "sold": true},
  "p106": {"name": "감자빵세트(HOT)", "price": 5200, "sold": true},
  "p107": {"name": "감자빵세트(ICE)", "price": 5500, "sold": true},
  "p108": {"name": "(DC) 초코스모어쿠키", "price": 2900, "orig": 2900},
  "p109": {"name": "(DC) 감자빵", "price": 3500, "orig": 3500},
  "p110": {"name": "(DC) 크로크무슈", "price": 3800, "orig": 3800},
  "p111": {"name": "(DC) 메가쿠키\\n(초코칩)", "price": 2000, "sold": true},
  "p112": {"name": "(DC) 메가쿠키\\n(마카다미아)", "price": 2000},
  "p113": {"name": "(DC) 유니콘프라페\\n마카롱", "price": 2100, "orig": 2100},
  "p114": {"name": "(DC) 메가초코 마카롱", "price": 2100, "orig": 2100},
  "p115": {"name": "(DC) 딸기요거트\\n마카롱", "price": 2100, "orig": 2100},
  "p116": {"name": "(DC) 치즈케이크", "price": 3500, "orig": 3500},
  "p117": {"name": "(DC) 초코무스케이크", "price": 3500, "orig": 3500},
  "p118": {"name": "(DC) 티라미수케이크", "price": 3500, "orig": 3500},
  "p119": {"name": "(ICE) 아메리카노", "price": 2000, "drink": true},
  "p120": {"name": "(ICE) 헛개리카노", "price": 2400, "drink": true},
  "p121": {"name": "(ICE) 꿀아메리카노", "price": 2700, "drink": true},
  "p122": {"name": "(ICE) 바닐라\\n아메리카노", "price": 2700, "drink": true},
  "p123": {"name": "(ICE) 헤이즐넛\\n아메리카노", "price": 2700, "drink": true},
  "p124": {"name": "(HOT) 아메리카노", "price": 1700, "drink": true},
  "p125": {"name": "(HOT) 헛개리카노", "price": 2400, "drink": true},
  "p126": {"name": "(HOT) 꿀아메리카노", "price": 2700, "drink": true},
  "p127": {"name": "(HOT) 바닐라\\n아메리카노", "price": 2700, "drink": true},
  "p128": {"name": "(HOT) 헤이즐넛\\n아메리카노", "price": 2700, "drink": true},
  "p129": {"name": "에스프레소", "price": 1500, "drink": true},
  "p130": {"name": "에스프레소 도피오", "price": 2000, "drink": true},
  "p131": {"name": "(ICE) 카페라떼", "price": 2900, "drink": true},
  "p132": {"name": "초코젤라또 말차라떼", "price": 4400, "sold": true, "drink": true},
  "p133": {"name": "(ICE) 바닐라라떼", "price": 3400, "drink": true},
  "p134": {"name": "(ICE) 연유라떼", "price": 3900, "drink": true},
  "p135": {"name": "(ICE) 카페모카", "price": 3900, "drink": true},
  "p136": {"name": "(ICE) 카푸치노", "price": 2900, "drink": true},
  "p137": {"name": "(ICE) 카라멜마끼아또", "price": 3700, "drink": true},
  "p138": {"name": "(ICE) 헤이즐넛라떼", "price": 3400, "drink": true},
  "p139": {"name": "(HOT) 카페라떼", "price": 2900, "drink": true},
  "p140": {"name": "(HOT) 바닐라라떼", "price": 3400, "drink": true},
  "p141": {"name": "(HOT) 연유라떼", "price": 3900, "drink": true},
  "p142": {"name": "(HOT) 카페모카", "price": 3900, "drink": true},
  "p143": {"name": "(HOT) 카푸치노", "price": 2900, "drink": true},
  "p144": {"name": "(HOT) 카라멜마끼아또", "price": 3700, "drink": true},
  "p145": {"name": "(HOT) 헤이즐넛라떼", "price": 3400, "drink": true},
  "p146": {"name": "(ICE) 디카페인\\n메가리카노", "price": 4500, "drink": true},
  "p147": {"name": "(ICE) 디카페인\\n아메리카노", "price": 3000, "drink": true},
  "p148": {"name": "(ICE) 디카페인\\n헛개리카노", "price": 3400, "drink": true},
  "p149": {"name": "(ICE) 디카페인\\n왕메가헛개리카노", "price": 4900, "drink": true},
  "p150": {"name": "(ICE) 디카페인\\n꿀아메리카노", "price": 3700, "drink": true},
  "p151": {"name": "(ICE) 디카페인\\n바닐라아메리카노", "price": 3700, "drink": true},
  "p152": {"name": "(ICE) 디카페인\\n헤이즐넛아메리카노", "price": 3700, "drink": true},
  "p153": {"name": "(HOT) 디카페인\\n아메리카노", "price": 2500, "drink": true},
  "p154": {"name": "(HOT) 디카페인\\n헛개리카노", "price": 3400, "drink": true},
  "p155": {"name": "(HOT) 디카페인\\n꿀아메리카노", "price": 3700, "drink": true},
  "p156": {"name": "(HOT) 디카페인\\n바닐라아메리카노", "price": 3700, "drink": true},
  "p157": {"name": "(HOT) 디카페인\\n헤이즐넛아메리카노", "price": 3700, "drink": true},
  "p158": {"name": "디카페인 에스프레소", "price": 2500, "drink": true},
  "p159": {"name": "(ICE) 디카페인\\n왕메가카페라떼", "price": 5900, "drink": true},
  "p160": {"name": "(ICE) 디카페인\\n라이트바닐라아몬드라떼", "price": 4900, "drink": true},
  "p161": {"name": "(ICE) 디카페인\\n카페라떼", "price": 3900, "drink": true},
  "p162": {"name": "(ICE) 디카페인\\n바닐라라떼", "price": 4400, "drink": true},
  "p163": {"name": "(ICE) 디카페인\\n연유라떼", "price": 4900, "drink": true},
  "p164": {"name": "(ICE) 디카페인\\n카페모카", "price": 4900, "drink": true},
  "p165": {"name": "(ICE) 디카페인\\n카푸치노", "price": 3900, "drink": true},
  "p166": {"name": "(ICE) 디카페인\\n카라멜마끼아또", "price": 4700, "drink": true},
  "p167": {"name": "(ICE) 디카페인\\n헤이즐넛라떼", "price": 4400, "drink": true},
  "p168": {"name": "(HOT) 디카페인\\n카페라떼", "price": 3900, "drink": true},
  "p169": {"name": "(HOT) 디카페인\\n바닐라라떼", "price": 4400, "drink": true},
  "p170": {"name": "(HOT) 디카페인\\n연유라떼", "price": 4900, "drink": true},
  "p171": {"name": "(HOT) 디카페인\\n카페모카", "price": 4900, "drink": true},
  "p172": {"name": "(HOT) 디카페인\\n카푸치노", "price": 3900, "drink": true},
  "p173": {"name": "(HOT) 디카페인\\n카라멜마끼아또", "price": 4700, "drink": true},
  "p174": {"name": "(HOT) 디카페인\\n헤이즐넛라떼", "price": 4400, "drink": true},
  "p175": {"name": "(ICE) 콜드브루\\n디카페인", "price": 3500, "drink": true},
  "p176": {"name": "(ICE) 콜드브루\\n디카페인 라떼", "price": 4000, "drink": true},
  "p177": {"name": "(HOT) 콜드브루\\n디카페인", "price": 3500, "drink": true},
  "p178": {"name": "(HOT) 콜드브루\\n디카페인 라떼", "price": 4000, "drink": true},
  "p179": {"name": "콜드브루 디카페인\\n상품용", "price": 20000},
  "p180": {"name": "레몬에이드", "price": 3500, "drink": true},
  "p181": {"name": "블루레몬에이드", "price": 3500, "drink": true},
  "p182": {"name": "자몽에이드", "price": 3500, "drink": true},
  "p183": {"name": "청포도에이드", "price": 3500, "drink": true},
  "p184": {"name": "라임모히또", "price": 3800, "drink": true},
  "p185": {"name": "체리콜라", "price": 3300, "drink": true},
  "p186": {"name": "초코허니퐁크러쉬", "price": 3900, "drink": true},
  "p187": {"name": "딸기퐁크러쉬", "price": 3900, "drink": true},
  "p188": {"name": "바나나퐁크러쉬", "price": 3900, "drink": true},
  "p189": {"name": "딸기쿠키프라페", "price": 3900, "drink": true},
  "p190": {"name": "리얼초코프라페", "price": 3900, "drink": true},
  "p191": {"name": "커피프라페", "price": 3900, "drink": true},
  "p192": {"name": "녹차프라페", "price": 3900, "drink": true},
  "p193": {"name": "골드키위주스", "price": 4000, "drink": true},
  "p194": {"name": "귤 톡톡 젤리 스무디", "price": 3900, "drink": true},
  "p195": {"name": "골드망고스무디", "price": 3900, "drink": true},
  "p196": {"name": "망고요거트스무디", "price": 3900, "drink": true},
  "p197": {"name": "딸기요거트스무디", "price": 3900, "drink": true},
  "p198": {"name": "플레인요거트스무디", "price": 3900, "drink": true},
  "p199": {"name": "딸기바나나주스", "price": 4000, "drink": true},
  "p200": {"name": "딸기주스", "price": 4000, "drink": true},
  "p201": {"name": "딸기라떼", "price": 3700, "drink": true},
  "p202": {"name": "(ICE) 오레오초코라떼", "price": 3900, "drink": true},
  "p203": {"name": "아이스초코", "price": 3500, "drink": true},
  "p204": {"name": "(ICE) 곡물라떼", "price": 3300, "drink": true},
  "p205": {"name": "(ICE) 고구마라떼", "price": 3500, "drink": true},
  "p206": {"name": "(ICE) 로얄밀크티라떼", "price": 3700, "drink": true},
  "p207": {"name": "(ICE) 흑당라떼(펄X)", "price": 3300, "drink": true},
  "p208": {"name": "(ICE)\\n흑당밀크티라떼(펄X)", "price": 3500, "drink": true},
  "p209": {"name": "(ICE) 흑당버블라떼", "price": 3700, "drink": true},
  "p210": {"name": "(ICE)\\n흑당버블밀크티라떼", "price": 3800, "drink": true},
  "p211": {"name": "핫초코", "price": 3500, "drink": true},
  "p212": {"name": "(HOT) 곡물라떼", "price": 3300, "drink": true},
  "p213": {"name": "(HOT) 녹차라떼", "price": 3500, "drink": true},
  "p214": {"name": "(HOT) 고구마라떼", "price": 3500, "drink": true},
  "p215": {"name": "(HOT) 로얄밀크티라떼", "price": 3700, "drink": true},
  "p216": {"name": "복숭아아이스티", "price": 3000, "drink": true},
  "p217": {"name": "제로 복숭아 아이스티", "price": 3000, "drink": true},
  "p218": {"name": "(ICE) 사과유자차", "price": 3500, "drink": true},
  "p219": {"name": "(ICE) 허니자몽블랙티", "price": 3700, "drink": true},
  "p220": {"name": "(ICE) 자몽차", "price": 3300, "drink": true},
  "p221": {"name": "(ICE) 상큼 리치티", "price": 3900, "drink": true},
  "p222": {"name": "(ICE) 레몬차", "price": 3300, "drink": true},
  "p223": {"name": "(ICE) 유자차", "price": 3300, "drink": true},
  "p224": {"name": "(HOT) 허니자몽블랙티", "price": 3700, "drink": true},
  "p225": {"name": "(HOT) 상큼 리치티", "price": 3900, "drink": true},
  "p226": {"name": "(HOT) 레몬차", "price": 3300, "drink": true},
  "p227": {"name": "(HOT) 유자차", "price": 3300, "drink": true},
  "p228": {"name": "(ICE) 캐모마일", "price": 2500, "drink": true},
  "p229": {"name": "(ICE) 얼그레이", "price": 2500, "drink": true},
  "p230": {"name": "(ICE) 페퍼민트", "price": 2500, "drink": true},
  "p231": {"name": "(ICE) 녹차", "price": 2500, "drink": true},
  "p232": {"name": "(HOT) 캐모마일", "price": 2500, "drink": true},
  "p233": {"name": "(HOT) 얼그레이", "price": 2500, "drink": true},
  "p234": {"name": "(HOT) 페퍼민트", "price": 2500, "drink": true},
  "p235": {"name": "(HOT) 녹차", "price": 2500, "drink": true},
  "p236": {"name": "요거젤라또 씨리얼\\n초코베리믹스", "price": 3900},
  "p237": {"name": "메가베리 아사이볼", "price": 3900},
  "p238": {"name": "엠지씨네 메가칩", "price": 1900},
  "p239": {"name": "초코스모어쿠키", "price": 2900},
  "p240": {"name": "딥치즈 불고기 베이크", "price": 3900},
  "p241": {"name": "멕시칸 미트칠리 핫도그", "price": 3800},
  "p242": {"name": "치즈 품은 감자빵", "price": 3900},
  "p243": {"name": "햄앤치즈샌드위치", "price": 2400, "sold": true},
  "p244": {"name": "바질 치폴레 치킨\\n치아바타", "price": 4400, "sold": true},
  "p245": {"name": "치즈케이크", "price": 3500},
  "p246": {"name": "초코무스케이크", "price": 3500},
  "p247": {"name": "티라미수케이크", "price": 3500},
  "p248": {"name": "붕괴: 스타레일\\n변온 텀블러 (은랑)", "price": 19500, "sold": true},
  "p249": {"name": "[공식] 하츄핑 고래보석의\\n전설 랜덤인형키링", "price": 16900, "sold": true},
  "p250": {"name": "(할인) 랜덤 티니핑\\n파츠 3종", "price": 3800},
  "p251": {"name": "나랑 같이 마셔 츄!\\n콜드컵 키링 텀블러", "price": 16900, "sold": true},
  "p252": {"name": "나랑 같이 냠냠 츄!\\n로켓 멀티통", "price": 9900},
  "p253": {"name": "나랑 같이 날아 츄!\\n우주선 빨대 텀블러", "price": 21900},
};

// 상품 설명 — Figma 에 적힌 것만
export const PRODUCT_DESC = {
  '(ICE) 할메가미숫커피': '곡물의 향이 고소한 미숫가루와 달달한 믹스커피의 황금비율 조합',
};

// 음료 옵션 (Figma 음료 옵션 팝업). one: true 면 그 묶음 안에서 하나만 고른다(샷 추가 / 2샷 추가)
export const DRINK_OPTIONS = [
  { title: '텀블러 선택', items: [{ id: 'tumbler', name: '텀블러(개인컵)\n사용', price: 0, icon: 'cup' }] },
  {
    title: '샷 선택',
    one: true,
    items: [
      { id: 'shot1', name: '샷 추가', price: 600, icon: 'shot' },
      { id: 'shot2', name: '2샷 추가', price: 1200, icon: 'shot2' },
    ],
  },
  {
    title: '당도 선택',
    items: [
      { id: 'vanilla', name: '바닐라시럽 추가', price: 500, icon: 'syrup' },
      { id: 'caramel', name: '카라멜시럽 추가', price: 500, icon: 'syrup' },
      { id: 'hazelnut', name: '헤이즐넛시럽\n추가', price: 500, icon: 'syrup' },
      { id: 'lightvanilla', name: '라이트바닐라\n시럽 추가', price: 800, icon: 'syrup' },
      { id: 'condensed', name: '연유 추가', price: 700, icon: 'syrup' },
    ],
  },
  {
    title: '토핑 선택',
    items: [
      { id: 'whip', name: '휘핑 추가', price: 500, icon: 'whip' },
      { id: 'pearl', name: '타피오카 펄 추가', price: 700, icon: 'pearl' },
    ],
  },
  {
    title: '토핑 선택',
    items: [
      { id: 'redbean', name: '팥젤라또 추가', price: 700, icon: 'whip', sold: true },
      { id: 'chocogelato', name: '초코젤라또 추가', price: 700, icon: 'whip', sold: true },
    ],
  },
];

// 대분류 8 → 소분류 → 상품 id (Figma 쪽 순서 그대로). items 가 빈 소분류는 원본에 화면이 없던 곳
export const MENU = [
  {
    "name": "신메뉴",
    "subs": [
      {
        "name": "신메뉴",
        "items": [
          "p001",
          "p002",
          "p003",
          "p004",
          "p005",
          "p006",
          "p007",
          "p008",
          "p009",
          "p010",
          "p011",
          "p012",
          "p013",
          "p014",
          "p015",
          "p016",
          "p017",
          "p018"
        ]
      },
      {
        "name": "붕괴: 스타레일",
        "items": [
          "p019",
          "p020",
          "p021",
          "p022",
          "p023",
          "p024",
          "p025",
          "p026"
        ]
      },
      {
        "name": "샌드위치",
        "items": [
          "p027",
          "p028",
          "p029",
          "p030",
          "p031",
          "p032",
          "p001"
        ]
      },
      {
        "name": "콜라보 굿즈",
        "items": [
          "p033",
          "p034",
          "p035",
          "p036"
        ]
      },
      {
        "name": "ARIH",
        "items": [
          "p037",
          "p038",
          "p039",
          "p040",
          "p041",
          "p042",
          "p043"
        ]
      }
    ]
  },
  {
    "name": "추천메뉴",
    "subs": [
      {
        "name": "추천",
        "items": [
          "p044",
          "p045",
          "p046",
          "p047",
          "p048",
          "p049",
          "p050",
          "p051"
        ]
      },
      {
        "name": "인기",
        "items": [
          "p052",
          "p053",
          "p054",
          "p055",
          "p056",
          "p057",
          "p058",
          "p059",
          "p060",
          "p061",
          "p062",
          "p063"
        ]
      },
      {
        "name": "메가메뉴",
        "items": [
          "p064",
          "p065",
          "p066",
          "p067",
          "p068",
          "p069",
          "p070",
          "p071",
          "p072",
          "p073",
          "p074",
          "p075"
        ]
      },
      {
        "name": "세트",
        "items": [
          "p013",
          "p014",
          "p015",
          "p016",
          "p018",
          "p076",
          "p077",
          "p078",
          "p079",
          "p080",
          "p081",
          "p082",
          "p083",
          "p084",
          "p085",
          "p086",
          "p087",
          "p088",
          "p089",
          "p090",
          "p091",
          "p092",
          "p093",
          "p094",
          "p095",
          "p096",
          "p097",
          "p098",
          "p099",
          "p100",
          "p101",
          "p102",
          "p103",
          "p104",
          "p105",
          "p106",
          "p107"
        ]
      },
      {
        "name": "오늘의할인",
        "items": [
          "p108",
          "p109",
          "p110",
          "p111",
          "p112",
          "p113",
          "p114",
          "p115",
          "p116",
          "p117",
          "p118"
        ]
      }
    ]
  },
  {
    "name": "커피",
    "subs": [
      {
        "name": "에스프레소",
        "items": [
          "p020",
          "p064",
          "p119",
          "p065",
          "p120",
          "p071",
          "p070",
          "p053",
          "p121",
          "p122",
          "p123",
          "p124",
          "p125",
          "p126",
          "p127",
          "p128",
          "p129",
          "p130"
        ]
      },
      {
        "name": "라떼",
        "items": [
          "p010",
          "p066",
          "p131",
          "p055",
          "p132",
          "p133",
          "p134",
          "p054",
          "p135",
          "p136",
          "p137",
          "p138",
          "p139",
          "p140",
          "p141",
          "p142",
          "p143",
          "p144",
          "p145"
        ]
      },
      {
        "name": "콜드브루",
        "items": []
      }
    ]
  },
  {
    "name": "디카페인",
    "subs": [
      {
        "name": "에스프레소",
        "items": [
          "p146",
          "p147",
          "p148",
          "p149",
          "p150",
          "p151",
          "p152",
          "p153",
          "p154",
          "p155",
          "p156",
          "p157",
          "p158"
        ]
      },
      {
        "name": "라떼",
        "items": [
          "p159",
          "p160",
          "p161",
          "p162",
          "p163",
          "p164",
          "p165",
          "p166",
          "p167",
          "p168",
          "p169",
          "p170",
          "p171",
          "p172",
          "p173",
          "p174"
        ]
      },
      {
        "name": "콜드브루",
        "items": [
          "p175",
          "p176",
          "p177",
          "p178",
          "p179"
        ]
      }
    ]
  },
  {
    "name": "음료",
    "subs": [
      {
        "name": "에이드",
        "items": [
          "p019",
          "p056",
          "p072",
          "p180",
          "p181",
          "p182",
          "p183",
          "p184",
          "p185"
        ]
      },
      {
        "name": "프라페",
        "items": [
          "p003",
          "p051",
          "p186",
          "p187",
          "p188",
          "p189",
          "p059",
          "p190",
          "p191",
          "p192"
        ]
      },
      {
        "name": "스무디&주스",
        "items": [
          "p052",
          "p193",
          "p194",
          "p057",
          "p058",
          "p195",
          "p196",
          "p197",
          "p198",
          "p199",
          "p200"
        ]
      },
      {
        "name": "논-커피 라떼",
        "items": [
          "p004",
          "p011",
          "p012",
          "p201",
          "p068",
          "p202",
          "p203",
          "p204",
          "p050",
          "p049",
          "p205",
          "p206",
          "p207",
          "p208",
          "p209",
          "p210",
          "p211",
          "p212",
          "p213",
          "p048",
          "p214",
          "p215"
        ]
      }
    ]
  },
  {
    "name": "티",
    "subs": [
      {
        "name": "티플레저",
        "items": [
          "p005",
          "p006",
          "p047",
          "p069",
          "p216",
          "p217",
          "p067",
          "p218",
          "p219",
          "p220",
          "p221",
          "p222",
          "p223",
          "p044",
          "p045",
          "p224",
          "p046",
          "p225",
          "p226",
          "p227"
        ]
      },
      {
        "name": "클래식",
        "items": [
          "p228",
          "p229",
          "p230",
          "p231",
          "p232",
          "p233",
          "p234",
          "p235"
        ]
      }
    ]
  },
  {
    "name": "푸드",
    "subs": [
      {
        "name": "샌드위치",
        "items": [
          "p001",
          "p027",
          "p028",
          "p029",
          "p030",
          "p031",
          "p032"
        ]
      },
      {
        "name": "디저트",
        "items": [
          "p007",
          "p008",
          "p236",
          "p060",
          "p237",
          "p238",
          "p239",
          "p073"
        ]
      },
      {
        "name": "베이커리",
        "items": [
          "p017",
          "p061",
          "p076",
          "p240",
          "p241",
          "p242",
          "p243",
          "p244"
        ]
      },
      {
        "name": "케이크",
        "items": [
          "p245",
          "p246",
          "p247"
        ]
      }
    ]
  },
  {
    "name": "상품",
    "subs": [
      {
        "name": "콜라보 굿즈",
        "items": [
          "p021",
          "p022",
          "p023",
          "p024",
          "p248",
          "p026",
          "p033",
          "p034",
          "p249",
          "p250",
          "p251",
          "p252",
          "p253"
        ]
      },
      {
        "name": "MGC 굿즈",
        "items": []
      },
      {
        "name": "홈카페 & 병음료",
        "items": []
      }
    ]
  }
];

// 주문 세부내역 팝업 아래 「함께 드시면 좋아요」 줄 (Figma 그림 그대로 샌드위치 5개)
export const RECOMMEND = MENU[6].subs[0].items.slice(1, 6);
