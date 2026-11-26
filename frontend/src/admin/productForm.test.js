// src/admin/productForm.test.js — 마트 상품 등록·고치기 계산 (11/25 · BE 2badd32)
import { describe, expect, it } from 'vitest';
import {
  buildCreateBody, buildEditBody, CATEGORIES, checkProduct, countProducts, emptyForm, filterProducts, formFrom,
  parsePrice, previewProduct, productState, sortProducts, specLine,
} from './productForm';

// 서버 응답 한 건 (BE 커밋 메시지 예시와 같은 모양)
const tofu = {
  product_id: 'mkp_1', mart_id: 'MART-001', product_name: '두부', category: '그 밖에',
  spec_capacity: '300g', spec_package: '모', spec_count: '1모', spec_note: '국산콩',
  price_hint: 2500, is_active: true, expected_price_as_of: '2026-11-25T19:00:00+09:00',
};

describe('분류', () => {
  it('키오스크 분류 6개와 같은 순서', () => {
    expect(CATEGORIES).toEqual(['채소', '과일', '고기', '유제품', '생선', '그 밖에']);
  });
});

describe('parsePrice — 가격 칸 글자 → 숫자', () => {
  it('쉼표·원·띄어쓰기를 빼고 읽는다', () => {
    expect(parsePrice('2,500').value).toBe(2500);
    expect(parsePrice('2500원').value).toBe(2500);
    expect(parsePrice(' 2 500 ').value).toBe(2500);
  });
  it('빈칸은 null · 오류 없음', () => {
    expect(parsePrice('')).toEqual({ value: null, error: null });
  });
  it('숫자가 아니면 오류 (음수·소수 포함)', () => {
    expect(parsePrice('이천원').error).toBeTruthy();
    expect(parsePrice('-100').error).toBeTruthy();
    expect(parsePrice('2.5').error).toBeTruthy();
  });
});

describe('checkProduct — 칸 검사', () => {
  it('상품명이 비면 막는다', () => {
    expect(checkProduct(emptyForm()).errors.name).toBeTruthy();
  });
  it('상품명 200자 넘으면 막는다 · 규격 60자 넘으면 막는다', () => {
    const f = { ...emptyForm(), name: '가'.repeat(201), cap: '나'.repeat(61), price: '1000' };
    const c = checkProduct(f);
    expect(c.errors.name).toBeTruthy();
    expect(c.errors.cap).toBeTruthy();
    expect(c.count).toBe(2);
  });
  it('가격을 비우면 막지 않고 노란 안내 (키오스크에 안 보임)', () => {
    const c = checkProduct({ ...emptyForm(), name: '두부' });
    expect(c.count).toBe(0);
    expect(c.warns.price).toMatch(/안 보여요/);
  });
  it('같은 이름이 있으면 막지 않고 노란 안내', () => {
    const c = checkProduct({ ...emptyForm(), name: '두부', price: '2500' }, [tofu]);
    expect(c.count).toBe(0);
    expect(c.warns.name).toBeTruthy();
  });
});

describe('buildCreateBody — 등록', () => {
  it('빈 칸은 안 보내고 가격은 숫자로', () => {
    const f = { ...emptyForm(), name: ' 대파 ', category: '채소', cnt: '1단', price: '2,000' };
    expect(buildCreateBody(f)).toEqual({ product_name: '대파', category: '채소', spec_count: '1단', price_hint: 2000 });
  });
  it('분류를 안 고르면 「그 밖에」 · 마트가 있으면 mart_id 를 붙인다', () => {
    const f = { ...emptyForm(), name: '화장지', category: '' };
    expect(buildCreateBody(f, 'MART-001')).toEqual({ product_name: '화장지', category: '그 밖에', mart_id: 'MART-001' });
  });
});

describe('buildEditBody — 고치기 (바뀐 칸만)', () => {
  it('아무것도 안 바꾸면 빈 body', () => {
    expect(buildEditBody(formFrom(tofu), tofu)).toEqual({ body: {}, changed: [] });
  });
  it('가격만 바꾸면 price_hint 만', () => {
    const r = buildEditBody({ ...formFrom(tofu), price: '2,800' }, tofu);
    expect(r.body).toEqual({ price_hint: 2800 });
    expect(r.changed).toEqual(['참고 가격']);
  });
  it('규격·메모·가격을 지우면 null 을 보낸다 (서버가 지움)', () => {
    const r = buildEditBody({ ...formFrom(tofu), cap: '', note: ' ', price: '' }, tofu);
    expect(r.body).toEqual({ spec_capacity: null, spec_note: null, price_hint: null });
  });
  it('서버 spec_count 가 숫자여도(옛 자료) 그대로 두면 안 바뀐 것으로 본다', () => {
    const old = { ...tofu, spec_count: 1 };
    expect(buildEditBody(formFrom(old), old).changed).toEqual([]);
  });
});

describe('목록', () => {
  const hidden = { ...tofu, product_id: 'mkp_2', product_name: '화장지', is_active: false };
  const noPrice = { ...tofu, product_id: 'mkp_3', product_name: '파스', price_hint: null };
  const veg = { ...tofu, product_id: 'mkp_4', product_name: '대파', category: '채소' };
  it('상태: 숨김 · 가격 없음 · 키오스크에 보임', () => {
    expect(productState(hidden).code).toBe('hidden');
    expect(productState(noPrice).code).toBe('noPrice');
    expect(productState(tofu).code).toBe('shown');
  });
  it('칩 숫자와 거르기', () => {
    const all = [tofu, hidden, noPrice];
    expect(countProducts(all)).toEqual({ all: 3, active: 2, hidden: 1 });
    expect(filterProducts(all, 'hidden').map((p) => p.product_id)).toEqual(['mkp_2']);
  });
  it('순서: 보이는 것 먼저 → 분류 동선 순서 → 이름', () => {
    expect(sortProducts([hidden, tofu, veg]).map((p) => p.product_name)).toEqual(['대파', '두부', '화장지']);
  });
  it('규격 한 줄은 적은 그대로 잇기', () => {
    expect(specLine(tofu)).toBe('300g · 모 · 1모');
    expect(specLine({ spec_package: '판' })).toBe('판');
  });
});

describe('previewProduct — 키오스크 미리보기 모양', () => {
  it('가격은 expected_unit_price 로 (키오스크 목록 API 이름)', () => {
    expect(previewProduct(formFrom(tofu)).expected_unit_price).toBe(2500);
  });
});

// ── 주소·권한·로그 화면 코드 (11/25 상품 관리 3화면) ─────────────────────────────
import { canOpenRoute, parseRoute } from './adminRoutes';
import { adminScreenFromUrl } from './adminScreenCode';

describe('상품 관리 주소', () => {
  it('목록 · 등록 · 고치기 주소를 읽는다', () => {
    expect(parseRoute('/admin/market/products', '').name).toBe('marketProducts');
    expect(parseRoute('/admin/market/products/new', '').name).toBe('marketProductNew');
    expect(parseRoute('/admin/market/products/mkp_1/edit', '')).toMatchObject({ name: 'marketProductEdit', params: { productId: 'mkp_1' } });
  });
  it('market_visit_manage 가 있어야 열린다 (이장님은 마트 메뉴가 있어도 못 엶)', () => {
    const mart = { menus: ['market_dashboard'], actions: ['market_visit_manage'] };
    const head = { menus: ['market_dashboard'], actions: [] };
    expect(canOpenRoute('marketProducts', mart)).toBe(true);
    expect(canOpenRoute('marketProductEdit', head)).toBe(false);
  });
  it('로그 화면 코드 MP-01 · MP-02 · MP-03', () => {
    expect(adminScreenFromUrl('/admin/market/products', '')).toBe('MP-01');
    expect(adminScreenFromUrl('/admin/market/products/new', '')).toBe('MP-02');
    expect(adminScreenFromUrl('/admin/market/products/x/edit', '')).toBe('MP-03');
  });
});
