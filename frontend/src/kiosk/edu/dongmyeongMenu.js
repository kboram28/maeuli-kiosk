// 동명카츠 키오스크 연습(K-02) — 메뉴 데이터.  11/27 보람 수정 (프론트 담당 허가: 편의기능 한정)
// 왜: 예전엔 Figma 그림 15장 위에 누름 칸만 올려서, 어떤 메뉴를 눌러도 상세 그림 한 장(등심도시락)만 떴다.
//     보람님이 Figma로 동작하게 만든 동명카츠 키오스크(menu.js)를 그대로 옮겨, 메뉴마다 제 이름·값·옵션이 나오게 한다.
// - img: public/kiosk-edu/dongmyeong/menu/<img>.webp
// - originalPrice: 할인 전 가격(취소선)
// - options: 'sauce' 면 소스 추가, 'side' 면 사이드 추가 (없으면 옵션 없이 담기)

export const STORE_NAME = '동명카츠(영암점)';

export function dmImage(name) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}kiosk-edu/dongmyeong/menu/${name}.webp`;
}

// 상세 화면 '소스 추가' 옵션 (Figma '주문상세페이지')
const SAUCE_OPTIONS = [
  { id: 'opt_sauce40', name: '돈까스소스(40g)', price: 800 },
  { id: 'opt_sauce80', name: '돈까스소스(80g)', price: 1300 },
  { id: 'opt_spicy', name: '불매콤소스', price: 1300 },
  { id: 'opt_wasabi', name: '와사비 마요 소스', price: 800 },
  { id: 'opt_tartar', name: '타르타르소스', price: 800 },
];

// 상세 화면 '사이드 추가' 옵션 (사이드 메뉴와 같은 가격)
const SIDE_OPTIONS = [
  { id: 'opt_cheeseball', name: '치즈볼(4ea)', price: 3000 },
  { id: 'opt_shrimp', name: '왕새우튀김(3ea)', price: 5500 },
  { id: 'opt_sotteok', name: '소떡소떡(1ea)', price: 3500 },
  { id: 'opt_menbosha', name: '멘보샤(3ea)', price: 5500 },
  { id: 'opt_cheesestick', name: '롱치즈스틱(1ea)', price: 2500 },
  { id: 'opt_gogimari', name: '고추송송고기말이(4ea)', price: 3000 },
  { id: 'opt_croquette', name: '감자고로케(4ea)', price: 3000 },
  { id: 'opt_rice', name: '공기밥', price: 1300 },
];

export const OPTION_GROUPS = {
  sauce: { title: '소스 추가', list: SAUCE_OPTIONS },
  side: { title: '사이드 추가', list: SIDE_OPTIONS },
};

// 메뉴 설명 (img 이름 기준)
export const MENU_DESC = {
  // 돈카츠 정식(도시락)
  deungsim_dosirak: '국내산 100% 신선냉장육을 20여가지의 생과일로 염지를 한 건강한 수제등심돈까스',
  ansim_dosirak: '기름기 적은 안심만 골라 두툼하게 튀겨낸 부드럽고 촉촉한 안심돈카츠 도시락',
  cheese_dosirak: '바삭한 돈카츠 속에 고소한 치즈를 가득 채워 한입 베어 물면 치즈가 쭉 늘어나는 도시락',
  goguma_cheese_dosirak: '달콤한 고구마 무스와 쫄깃한 치즈를 함께 넣어 남녀노소 모두 좋아하는 도시락',
  cream_onion_dosirak: '바삭한 등심돈카츠 위에 부드러운 크림어니언 소스를 듬뿍 올린 도시락',
  fish_dosirak: '담백한 흰살생선을 통째로 튀겨낸 피쉬커틀렛 2조각을 타르타르소스와 함께 즐기는 도시락',
  tender_dosirak: '부드러운 닭안심을 바삭하게 튀겨낸 치킨텐더커틀렛 4조각 도시락',
  spicy_dosirak: '바삭한 등심돈카츠에 화끈한 매운 소스를 더해 매콤한 맛을 좋아하는 분께 추천하는 도시락',
  // 돈카츠 단품
  deungsim_katsu: '생과일로 염지한 수제 등심돈카츠 단품 (소스는 별도 추가)',
  curry_katsu: '바삭한 돈카츠에 은은한 카레 향을 입힌 카레돈카츠 단품 (소스는 별도 추가)',
  cheese_katsu: '고소한 치즈가 가득 들어간 치즈돈카츠 단품 (소스는 별도 추가)',
  goguma_katsu: '달콤한 고구마와 치즈를 채운 고구마치즈돈카츠 단품 (소스는 별도 추가)',
  fish_cutlet: '담백한 흰살생선을 바삭하게 튀긴 생선커틀렛 단품 (소스는 별도 추가)',
  ansim_katsu: '부드러운 안심돈카츠 2조각 단품 (소스는 별도 추가)',
  tender_cutlet: '촉촉한 닭안심 치킨텐더커틀렛 4조각 단품 (소스는 별도 추가)',
  // 덮밥
  katsu_curry_don: '진하게 끓인 카레 위에 갓 튀긴 돈카츠를 올린 든든한 한 그릇',
  shrimp_curry_don: '진한 카레 위에 통통한 새우튀김을 올린 바삭하고 고소한 카레 덮밥',
  chicken_wasabi_don: '바삭한 치킨에 알싸한 와사비마요 소스를 더한 감칠맛 나는 덮밥',
  // 별미
  yubu_udon: '따끈하고 깔끔한 국물에 달콤한 유부를 올린 우동 (1인분)',
  naeng_momil: '시원한 쯔유 육수에 메밀면을 말아 먹는 냉모밀 (1인분)',
  jjolmyeon: '쫄깃한 면발에 새콤달콤 매콤한 양념을 비벼 먹는 여름 계절메뉴',
  noodle_tteokbokki: '쫄깃한 떡과 면을 매콤달콤한 양념에 끓여낸 누들떡볶이',
  rose_tteokbokki: '매콤한 고추장에 부드러운 크림을 더한 누들로제떡볶이',
  // 사이드
  cheese_ball: '겉은 바삭하고 속은 쫄깃한 치즈가 쭉 늘어나는 치즈볼 4개',
  shrimp_tempura: '큼직한 왕새우를 바삭한 튀김옷으로 감싸 튀겨낸 왕새우튀김 3개',
  sotteok: '쫄깃한 떡과 짭조름한 소시지를 번갈아 꽂아 달콤한 양념을 바른 소떡소떡 1개',
  menbosha: '식빵 사이에 탱글한 새우살을 채워 바삭하게 튀겨낸 멘보샤 3개',
  cheese_stick: '길게 늘어나는 고소한 치즈를 바삭하게 튀겨낸 롱치즈스틱 1개',
  gogi_mari: '송송 썬 고추와 고기를 말아 튀겨 매콤하고 고소한 고기말이 4개',
  croquette: '부드러운 감자 속을 바삭한 빵가루 옷으로 감싼 감자고로케 4개',
  rice: '갓 지은 따끈한 공기밥',
};

const BASE_CATEGORIES = [
  {
    id: 'sale',
    name: '오늘의\n할인 상품',
    items: [
      { id: 'sale_deungsim', name: '등심 도시락', price: 9000, originalPrice: 10900, img: 'deungsim_dosirak', options: 'side' },
      { id: 'sale_goguma', name: '고구마치즈도시락', price: 10000, originalPrice: 11900, img: 'goguma_cheese_dosirak', options: 'side' },
      { id: 'sale_udon', name: '유부우동(1인분)', price: 6500, originalPrice: 7500, img: 'yubu_udon', options: 'side' },
    ],
  },
  {
    id: 'best',
    name: '대표 메뉴',
    items: [
      { id: 'best_fish', name: '피쉬커틀렛도시락(2p)', price: 12900, img: 'fish_dosirak', options: 'side' },
      { id: 'best_tender', name: '치킨텐더커틀렛도시락(4p)', price: 12900, img: 'tender_dosirak', options: 'side' },
      { id: 'best_ansim', name: '안심도시락', price: 12900, img: 'ansim_dosirak', options: 'side' },
      { id: 'best_curry', name: '돈카츠 카레 덮밥', price: 11500, img: 'katsu_curry_don', options: 'side' },
      { id: 'best_onion', name: '크림어니언등심도시락', price: 12900, img: 'cream_onion_dosirak', options: 'side' },
      { id: 'best_spicy', name: '매운등심도시락', price: 12900, img: 'spicy_dosirak', options: 'side' },
    ],
  },
  {
    id: 'set',
    name: '돈카츠 정식',
    items: [
      { id: 'set_deungsim', name: '등심도시락', price: 10900, img: 'deungsim_dosirak', options: 'side' },
      { id: 'set_ansim', name: '안심도시락', price: 12900, img: 'ansim_dosirak', options: 'side' },
      { id: 'set_cheese', name: '치즈도시락', price: 11900, img: 'cheese_dosirak', options: 'side' },
      { id: 'set_goguma', name: '고구마치즈도시락', price: 11900, img: 'goguma_cheese_dosirak', options: 'side' },
      { id: 'set_onion', name: '크림어니언등심도시락', price: 12900, img: 'cream_onion_dosirak', options: 'side' },
      { id: 'set_fish', name: '피쉬커틀렛도시락', price: 12900, img: 'fish_dosirak', options: 'side' },
      { id: 'set_tender', name: '치킨텐더커틀렛도시락', price: 12900, img: 'tender_dosirak', options: 'side' },
      { id: 'set_spicy', name: '매운등심도시락', price: 12900, img: 'spicy_dosirak', options: 'side' },
    ],
  },
  {
    id: 'katsu',
    name: '돈카츠',
    items: [
      { id: 'k_deungsim', name: '등심돈카츠\n(소스 미포함)', price: 4900, img: 'deungsim_katsu', options: 'sauce' },
      { id: 'k_curry', name: '카레돈카츠\n(소스 미포함)', price: 5300, img: 'curry_katsu', options: 'sauce' },
      { id: 'k_cheese', name: '치즈돈카츠\n(소스 미포함)', price: 5900, img: 'cheese_katsu', options: 'sauce' },
      { id: 'k_goguma', name: '고구마치즈돈카츠\n(소스 미포함)', price: 5900, img: 'goguma_katsu', options: 'sauce' },
      { id: 'k_fish', name: '생선커틀렛\n(소스 미포함)', price: 3500, img: 'fish_cutlet', options: 'sauce' },
      { id: 'k_ansim', name: '안심돈카츠(2ps)\n(소스 미포함)', price: 6900, img: 'ansim_katsu', options: 'sauce' },
      { id: 'k_tender', name: '치킨텐더커틀렛(4ps)\n(소스 미포함)', price: 5000, img: 'tender_cutlet', options: 'sauce' },
    ],
  },
  {
    id: 'don',
    name: '동명 덮밥',
    items: [
      { id: 'don_curry', name: '돈카츠 카레 덮밥', price: 11500, img: 'katsu_curry_don', options: 'side' },
      { id: 'don_shrimp', name: '새우 카레 덮밥', price: 11500, img: 'shrimp_curry_don', options: 'side' },
      { id: 'don_wasabi', name: '치킨와사비마요\n덮밥', price: 10500, img: 'chicken_wasabi_don', options: 'side' },
    ],
  },
  {
    id: 'special',
    name: '별미 메뉴',
    items: [
      { id: 'sp_udon', name: '유부우동(1인분)', price: 7500, img: 'yubu_udon', options: 'side' },
      { id: 'sp_momil', name: '냉모밀(1인분)', price: 7500, img: 'naeng_momil', options: 'side' },
      { id: 'sp_jjolmyeon', name: '쫄면(계절메뉴)', price: 9500, img: 'jjolmyeon', options: 'side' },
      { id: 'sp_tteok', name: '누들떡볶이', price: 7500, img: 'noodle_tteokbokki', options: 'side' },
      { id: 'sp_rose', name: '누들로제떡볶이', price: 8500, img: 'rose_tteokbokki', options: 'side' },
    ],
  },
  {
    id: 'side',
    name: '사이드',
    items: [
      { id: 'sd_cheeseball', name: '치즈볼(4ea)', price: 3000, img: 'cheese_ball' },
      { id: 'sd_shrimp', name: '왕새우튀김(3ea)', price: 5500, img: 'shrimp_tempura' },
      { id: 'sd_sotteok', name: '소떡소떡(1ea)', price: 3500, img: 'sotteok' },
      { id: 'sd_menbosha', name: '멘보샤(3ea)', price: 5500, img: 'menbosha' },
      { id: 'sd_cheesestick', name: '롱치즈스틱(1ea)', price: 2500, img: 'cheese_stick' },
      { id: 'sd_gogimari', name: '고추송송고기말이\n(4ea)', price: 3000, img: 'gogi_mari' },
      { id: 'sd_croquette', name: '감자고로케(4ea)', price: 3000, img: 'croquette' },
      { id: 'sd_rice', name: '공기밥', price: 1300, img: 'rice' },
    ],
  },
  {
    id: 'sauce',
    name: '소스',
    items: [
      { id: 'sc_katsu40', name: '돈카츠소스(40g)', price: 800, img: 'sauce_katsu40' },
      { id: 'sc_katsu80', name: '돈카츠소스(80g)', price: 1300, img: 'sauce_katsu80' },
      { id: 'sc_spicy', name: '불매콤소스', price: 1300, img: 'sauce_spicy' },
      { id: 'sc_tartar', name: '타르타르소스', price: 800, img: 'sauce_tartar' },
      { id: 'sc_wasabi', name: '와사비마요소스', price: 800, img: 'sauce_wasabi' },
      { id: 'sc_chili', name: '스위트칠리소스', price: 800, img: 'sauce_chili' },
    ],
  },
  {
    id: 'drink',
    name: '음료',
    items: [
      { id: 'dr_coke', name: '코카콜라', price: 2000, img: 'coke' },
      { id: 'dr_cokezero', name: '코카콜라 제로', price: 2000, img: 'coke_zero' },
      { id: 'dr_pepsi', name: '펩시콜라', price: 2000, img: 'pepsi' },
      { id: 'dr_pepsizero', name: '펩시콜라 제로', price: 2000, img: 'pepsi_zero' },
      { id: 'dr_cider', name: '사이다', price: 2000, img: 'cider' },
      { id: 'dr_milkis', name: '밀키스', price: 2000, img: 'milkis' },
    ],
  },
];

// '전체 메뉴' 탭: 맨 앞에 두고 각 분류의 메뉴를 모은다.
// '오늘의 할인 상품'·'대표 메뉴'는 다른 분류 메뉴를 다시 묶은 것이라 겹치지 않게 뺀다.
const ALL_EXCLUDE = ['sale', 'best'];
export const CATEGORIES = [
  {
    id: 'all',
    name: '전체 메뉴',
    items: BASE_CATEGORIES.filter((c) => !ALL_EXCLUDE.includes(c.id)).flatMap((c) => c.items),
  },
  ...BASE_CATEGORIES,
];

/** 상단에 쓸 이미지 이름 전부 (미리 받아 두기용) */
export const DM_IMAGES = [
  'home_poster', 'card_reader', 'barcode_reader', 'receipt_printer', 'logo_kakaopay', 'logo_naverpay', 'logo_payco',
  ...new Set(CATEGORIES.flatMap((c) => c.items.map((i) => i.img))),
];
