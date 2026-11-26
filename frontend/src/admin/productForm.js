// src/admin/productForm.js
// ─────────────────────────────────────────────────────────────────────────────
// 마트 상품 등록·고치기·숨기기 — 화면과 떼어 낸 계산 (테스트하기 쉽게)
//   Figma 관리자 대시보드 [G4화면] ③줄 MP-01 목록 · MP-01c 숨기기 확인 · MP-02 등록 · MP-03 고치기 (11/25 시안)
//   서버 app/api/market_admin.py (BE 2badd32 · 11/25) — market_visit_manage(마트 담당자·제작자)
//     GET   /api/admin/market/products?include_inactive=true   → { products[] }
//     POST  /api/admin/market/products                          { mart_id?, product_name, category?, spec_*, price_hint? }
//     PATCH /api/admin/market/products/{id}                     보낸 칸만 바뀜 · is_active:false = 숨기기
//
// ★ 서버 글자 수: 상품명 1~200 · 규격 3칸 각 60 · 더 적을 말(spec_note) 200 · 참고 가격 0 이상 정수
// ★ PATCH 에서 규격·메모·가격은 null 을 보내면 지워진다. 상품명·분류는 null 을 보내면 「안 바꿈」 → 비울 수 없다.
// ★ 분류는 키오스크 분류 6개(kiosk/market/marketCategories.js) 중에서만 고른다.
//   서버는 아무 글자나 받지만, 다른 글자면 키오스크가 이름으로 다시 나누고 마트 게시판 동선 순서도 엉킨다.
// ★ 키오스크는 가격(expected_unit_price = price_hint)이 없는 상품을 고르기 목록에 안 보여 준다(marketCart.isPricedProduct).
//   → 가격 칸은 막지 않지만 비우면 노란 안내, 목록 상태도 「가격 없음」으로 보여 준다.
// ─────────────────────────────────────────────────────────────────────────────
import { MARKET_CATEGORIES } from '../kiosk/market/marketCategories';

/** 서버 글자 수 제한 (ProductCreateIn · ProductUpdateIn 과 같게) */
export const NAME_MAX = 200;
export const SPEC_MAX = 60;
export const NOTE_MAX = 200;

/** 분류 6개 — 키오스크 분류 탭과 같은 이름·순서 */
export const CATEGORIES = MARKET_CATEGORIES.map((c) => c.label);
/** 분류를 안 고르면 서버가 넣는 값 (DEFAULT_PRODUCT_CATEGORY) */
export const DEFAULT_CATEGORY = '그 밖에';

/** 규격 세 칸 — 서버 필드 이름 · 화면 이름 · 예시 */
export const SPEC_FIELDS = [
  { key: 'cap', field: 'spec_capacity', label: '용량', ph: '예: 300g' },
  { key: 'pkg', field: 'spec_package', label: '포장', ph: '예: 모' },
  { key: 'cnt', field: 'spec_count', label: '개수', ph: '예: 1모' },
];

/** 글자 수 (한글·이모지 모두 한 글자로) */
export const charCount = (s) => [...String(s ?? '')].length;

/** 서버 값 → 화면 칸 글자 (null·숫자도 글자로) */
const str = (v) => (v == null ? '' : String(v));

/** 빈 등록 칸 */
export function emptyForm() {
  return { name: '', category: DEFAULT_CATEGORY, cap: '', pkg: '', cnt: '', note: '', price: '' };
}

/** 서버 상품 한 건 → 고치기 칸 처음 값 */
export function formFrom(product) {
  return {
    name: str(product?.product_name),
    category: str(product?.category) || DEFAULT_CATEGORY,
    cap: str(product?.spec_capacity),
    pkg: str(product?.spec_package),
    cnt: str(product?.spec_count),
    note: str(product?.spec_note),
    price: product?.price_hint == null ? '' : Number(product.price_hint).toLocaleString('ko-KR'),
  };
}

/**
 * 가격 칸 글자 → 숫자. 「2,500」「2500원」「 2 500 」 모두 2500.
 * @returns {{ value: number|null, error: string|null }}  빈칸이면 value null
 */
export function parsePrice(text) {
  const raw = String(text ?? '').replace(/[,\s원]/g, '');
  if (!raw) return { value: null, error: null };
  if (!/^\d+$/.test(raw)) return { value: null, error: '숫자만 적어 주세요 · 예: 2500' };
  return { value: Number(raw), error: null };
}

/** 숫자 → 「2,500원」 · 없으면 「—」 */
export const priceText = (n) => (n == null ? '—' : `${Number(n).toLocaleString('ko-KR')}원`);

/** 서버 규격 세 칸 → 목록에 보일 한 줄 「300g · 모 · 1모」 (사장님이 적은 그대로 잇기만 함) */
export function specLine(p) {
  return [p?.spec_capacity, p?.spec_package, p?.spec_count].map(str).map((s) => s.trim()).filter(Boolean).join(' · ');
}

/** 가격 기준일(KST ISO) → 「11/25」 · 없으면 「—」 */
export function asOfText(iso) {
  const t = new Date(iso ?? '');
  if (!iso || Number.isNaN(t.getTime())) return '—';
  const k = new Date(t.getTime() + 9 * 3600e3);   // 서울 기준 날짜
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
}

/**
 * 목록 상태 — 키오스크 고르기 목록에 실제로 보이는지
 *   숨김(is_active false) · 가격 없음(키오스크가 안 보여 줌) · 키오스크에 보임
 */
export function productState(p) {
  if (!p?.is_active) return { code: 'hidden', label: '숨김', tone: 'gray' };
  if (p.price_hint == null) return { code: 'noPrice', label: '가격 없음 · 키오스크에 안 보임', tone: 'cream' };
  return { code: 'shown', label: '키오스크에 보임', tone: 'green' };
}

/** 목록 칩 숫자 — 전체 · 보임(숨기지 않은 것) · 숨김 */
export function countProducts(products = []) {
  const hidden = products.filter((p) => !p.is_active).length;
  return { all: products.length, active: products.length - hidden, hidden };
}

/** 칩으로 거르기 — 'all' | 'active' | 'hidden' */
export function filterProducts(products = [], view = 'all') {
  if (view === 'active') return products.filter((p) => p.is_active);
  if (view === 'hidden') return products.filter((p) => !p.is_active);
  return products;
}

/**
 * 목록 순서 — 보이는 상품 먼저, 그 안은 분류 6개 순서(매장 동선) → 이름 가나다
 *   서버는 sort_order 로 주지만 새로 올린 상품은 sort_order 가 없어 맨 뒤로 몰린다.
 */
export function sortProducts(products = []) {
  const rank = (c) => { const i = CATEGORIES.indexOf(c); return i < 0 ? CATEGORIES.length : i; };
  return [...products].sort((a, b) => (Number(!a.is_active) - Number(!b.is_active))
    || (rank(a.category) - rank(b.category))
    || String(a.product_name).localeCompare(String(b.product_name), 'ko'));
}

/**
 * 칸 검사
 * @param {object} form  화면 칸
 * @param {object[]} [others] 같은 마트의 다른 상품(이름 겹침 안내용 — 고치기면 자기 자신은 뺀 목록)
 * @returns {{ errors: object, warns: object, count: number, price: number|null }}
 *   errors = 저장을 막는 빨간 글 · warns = 막지 않는 노란 글
 */
export function checkProduct(form, others = []) {
  const errors = {};
  const warns = {};
  const name = form.name.trim();
  if (!name) errors.name = '상품명을 적어 주세요';
  else if (charCount(name) > NAME_MAX) errors.name = `${NAME_MAX}자까지 쓸 수 있어요`;
  else if (others.some((p) => String(p.product_name).trim() === name)) {
    warns.name = '같은 이름의 상품이 이미 있어요 · 규격이 다르면 그대로 올려도 돼요';
  }
  for (const s of SPEC_FIELDS) {
    if (charCount(form[s.key].trim()) > SPEC_MAX) errors[s.key] = `${SPEC_MAX}자까지`;
  }
  if (charCount(form.note.trim()) > NOTE_MAX) errors.note = `${NOTE_MAX}자까지 쓸 수 있어요`;
  const price = parsePrice(form.price);
  if (price.error) errors.price = price.error;
  else if (price.value == null) warns.price = '가격을 비우면 키오스크 공동구매에 이 상품이 안 보여요';
  return { errors, warns, count: Object.keys(errors).length, price: price.value };
}

/** 빈 글자는 null 로 (서버에서 「없음」) */
const orNull = (s) => (s.trim() ? s.trim() : null);

/**
 * 등록 body — 빈 칸은 보내지 않는다. mart_id 는 안 보낸다(서버가 로그인한 마트로 채움).
 *   제작자처럼 마트가 없는 계정은 martId 를 넘겨야 한다(서버 규칙: DEVELOPER 는 mart_id 필수).
 */
export function buildCreateBody(form, martId = null) {
  const body = { product_name: form.name.trim(), category: form.category || DEFAULT_CATEGORY };
  if (martId) body.mart_id = martId;
  for (const s of SPEC_FIELDS) { const v = orNull(form[s.key]); if (v) body[s.field] = v; }
  const note = orNull(form.note); if (note) body.spec_note = note;
  const { value } = parsePrice(form.price); if (value != null) body.price_hint = value;
  return body;
}

/**
 * 고치기 body — 바뀐 칸만. 규격·메모·가격을 지우면 null 을 보낸다.
 * @returns {{ body: object, changed: string[] }}  changed = 「바뀐 칸」에 보일 이름
 */
export function buildEditBody(form, product) {
  const before = formFrom(product);
  const body = {};
  const changed = [];
  if (form.name.trim() !== before.name.trim()) { body.product_name = form.name.trim(); changed.push('상품명'); }
  if (form.category !== before.category) { body.category = form.category; changed.push('분류'); }
  for (const s of SPEC_FIELDS) {
    if (form[s.key].trim() !== before[s.key].trim()) { body[s.field] = orNull(form[s.key]); changed.push(s.label); }
  }
  if (form.note.trim() !== before.note.trim()) { body.spec_note = orNull(form.note); changed.push('더 적을 말'); }
  const now = parsePrice(form.price).value;
  const old = product?.price_hint ?? null;
  if (now !== old) { body.price_hint = now; changed.push('참고 가격'); }
  return { body, changed };
}

/**
 * 키오스크 미리보기용 상품 모양 — 키오스크 함수(catalogTitle·isPricedProduct)에 그대로 넣는다.
 *   expected_unit_price = 키오스크 상품 목록 API 가 price_hint 를 담아 주는 이름
 */
export function previewProduct(form) {
  return {
    product_name: form.name.trim(),
    category: form.category,
    spec_capacity: orNull(form.cap),
    spec_package: orNull(form.pkg),
    spec_count: orNull(form.cnt),
    spec_note: orNull(form.note),
    expected_unit_price: parsePrice(form.price).value,
  };
}
