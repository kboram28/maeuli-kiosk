// 키오스크 화면의 분류 6개. 서버 category 값이 맞으면 그걸 쓰고, 없거나 다르면 상품 이름으로 나눈다.
export const MARKET_CATEGORIES = [
  { key: 'veg', label: '채소', sample: '배추·대파·무', words: ['배추', '대파', '쪽파', '무', '양파', '감자', '고구마', '당근', '오이', '호박', '상추', '시금치', '고추', '마늘', '버섯', '콩나물'] },
  { key: 'fruit', label: '과일', sample: '사과·귤', words: ['사과', '귤', '배 ', '감 ', '포도', '바나나', '딸기', '수박', '참외', '복숭아'] },
  { key: 'meat', label: '고기', sample: '돼지고기·닭', words: ['돼지', '소고기', '한우', '닭', '삼겹', '목살', '오리'] },
  { key: 'dairy', label: '유제품', sample: '계란·우유', words: ['계란', '달걀', '우유', '요구르트', '요거트', '치즈'] },
  { key: 'fish', label: '생선', sample: '고등어·멸치', words: ['고등어', '멸치', '갈치', '조기', '오징어', '새우', '꽁치', '명태', '동태'] },
  { key: 'etc', label: '그 밖에', sample: '쌀·라면·\n생활용품', words: [] },
];

// 2026-10-27 실서버는 "그 밖에" 4개와 빈 값 16개다. "그 밖에"는 분류 이름과 같아 표가 필요 없다.
export const SERVER_CATEGORY_MAP = {};

export function categoryOf(product) {
  const raw = String(product?.category || '').trim();
  // 서버가 이미 화면 분류 이름(또는 키)을 주면 그 분류를 쓴다.
  const named = MARKET_CATEGORIES.find((item) => item.label === raw || item.key === raw);
  if (named) return named.key;
  // 서버 값이 다른 말이면 대응표가 있을 때만 그 분류로 보낸다.
  if (raw && SERVER_CATEGORY_MAP[raw]) return SERVER_CATEGORY_MAP[raw];
  const name = String(product?.product_name || '');
  // 앞에서부터 첫 낱말이다. '배 '·'감 '은 띄어쓰기가 있어 배추·감자와 안 겹친다.
  for (const item of MARKET_CATEGORIES) {
    if (item.words.some((word) => word && name.includes(word))) return item.key;
  }
  return 'etc';
}
