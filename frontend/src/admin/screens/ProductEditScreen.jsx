// src/admin/screens/ProductEditScreen.jsx
// ─────────────────────────────────────────────────────────────────────────────
// MP-02 상품 등록 · MP-03 상품 고치기 — Figma 관리자 대시보드 [G4화면] ③줄 (11/25 시안)
//   /admin/market/products/new         등록 (POST — mart_id 는 서버가 로그인한 마트로 채움)
//   /admin/market/products/<id>/edit   고치기 (PATCH 바뀐 칸만) · 왼쪽 아래 [이 상품 숨기기 / 되살리기]
//
//   칸: 상품명(꼭) · 분류 6개 중 고르기 · 규격 3칸(용량·포장·개수) · 더 적을 말 · 참고 가격
//   오른쪽: 키오스크 공동구매에 실제로 보일 모양 — 키오스크 함수(catalogTitle · formatWon)를 그대로 불러 그린다.
//          → 미리보기가 어색하면 키오스크 화면도 똑같이 어색하다는 뜻(규격 칸 쓰는 법 확인용)
//
//   단건 조회 API 가 없어 고치기는 목록(include_inactive)을 불러 그 상품을 찾는다. 같은 이름 안내에도 이 목록을 쓴다.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from 'react';
import { createMartProduct, listMartProducts, updateMartProduct } from '../adminApi';
import { can, useAdmin } from '../adminContext';
import { navigate } from '../adminRoutes';
import { Badge, Button, useAsync } from '../AdminUi';
import { catalogTitle, formatWon, isPricedProduct } from '../../marketCart';
import {
  buildCreateBody, buildEditBody, CATEGORIES, charCount, checkProduct, emptyForm, formFrom, NAME_MAX, NOTE_MAX,
  parsePrice, previewProduct, productState, SPEC_FIELDS, SPEC_MAX,
} from '../productForm';
import { Choice } from './marketParts';
import { HideProductModal } from './ProductListScreen';

const toList = () => navigate('/admin/market/products');

export default function ProductEditScreen({ productId = null }) {
  const { perms, notify } = useAdmin();
  const isNew = !productId;
  const list = useAsync(() => listMartProducts({ includeInactive: true }), [productId]);

  if (!can(perms, 'market_visit_manage')) {
    return <p className="adm-state">이 계정으로는 상품을 관리할 수 없어요. 마트 담당 계정으로 로그인해 주세요.</p>;
  }
  if (list.loading && !list.data) return <p className="adm-state">상품을 불러오는 중…</p>;
  if (list.error) {
    return (
      <div className="adm-state adm-state--error">
        <p>상품을 불러오지 못했어요.</p>
        <Button tone="ghost" small onClick={list.reload}>다시 시도</Button>
      </div>
    );
  }
  const products = list.data?.products ?? [];
  if (isNew) {
    // 제작자(mart_id 없음)는 서버가 mart_id 를 꼭 받아야 해서 이 화면에서는 등록하지 않는다
    if (!perms?.scope?.mart_id) {
      return (
        <div className="adm-stack">
          <p className="adm-state">상품 등록은 마트 담당 계정으로 해 주세요. 제작자 계정은 어느 마트 상품인지 정할 수 없어요.</p>
          <div><Button tone="ghost" onClick={toList}>상품 목록</Button></div>
        </div>
      );
    }
    return <ProductForm product={null} others={products} notify={notify} />;
  }
  const product = products.find((p) => p.product_id === productId);
  if (!product) {
    return (
      <div className="adm-stack">
        <p className="adm-state">이 상품을 찾을 수 없어요.</p>
        <div><Button tone="ghost" onClick={toList}>상품 목록</Button></div>
      </div>
    );
  }
  return (
    <ProductForm key={product.product_id} product={product} onReload={list.reload}
      others={products.filter((p) => p.product_id !== product.product_id && p.mart_id === product.mart_id)} notify={notify} />
  );
}

/** 칸 이름표 — 굵은 이름 + 작은 회색(또는 빨강) 설명 · VisitEditScreen 과 같은 모양 */
function Label({ children, sub, must = false }) {
  return (
    <span className="adm-vf__label">
      {children}
      {sub && <span className={`adm-vf__label-sub${must ? ' adm-pf__must' : ''}`}>{sub}</span>}
    </span>
  );
}

/** 칸 아래 한 줄 — 왼쪽 도움말/오류/안내, 오른쪽 글자 수 */
function Below({ error, warn, help, count, changed }) {
  const cls = error ? ' is-error' : warn ? ' is-warn' : changed ? ' adm-pf__changed-help' : '';
  return (
    <span className={`adm-vf__below${cls}`}>
      <span>{error ?? warn ?? help ?? ''}</span>
      {count && <span className="adm-vf__count">{count}</span>}
    </span>
  );
}

/** 등록·고치기 같은 칸 — product 가 null 이면 등록 */
function ProductForm({ product, others, notify, onReload }) {
  const isNew = !product;
  const [form, setForm] = useState(() => (isNew ? emptyForm() : formFrom(product)));
  const [tried, setTried] = useState(false);       // 저장을 한 번 눌러야 빨간 글을 보인다(처음부터 빨갛지 않게)
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [hideOpen, setHideOpen] = useState(false);

  const check = checkProduct(form, others);
  const edit = isNew ? null : buildEditBody(form, product);
  const changedSet = new Set(edit?.changed ?? []);
  const before = isNew ? null : formFrom(product);
  const pv = useMemo(() => previewProduct(form), [form]);
  // 지금 분류가 6개 밖의 옛 글자면(서버에 다른 말로 들어 있던 상품) 그 글자도 칩으로 보여 줘서 모르게 바뀌지 않게 한다
  const catChoices = CATEGORIES.includes(form.category) || !form.category ? CATEGORIES : [...CATEGORIES, form.category];

  const set = (k) => (e) => { setFormError(null); setForm((f) => ({ ...f, [k]: e.target.value })); };
  const err = (k) => (tried || form[k] ? check.errors[k] : undefined);   // 칸에 뭔가 적었거나 저장을 눌렀을 때만 빨강

  async function save() {
    setTried(true);
    if (check.count) return;
    if (!isNew && !edit.changed.length) return;
    setBusy(true); setFormError(null);
    try {
      if (isNew) {
        const saved = await createMartProduct(buildCreateBody(form));
        notify(`「${saved?.product_name ?? form.name.trim()}」을(를) 올렸어요 · 키오스크에 바로 보여요`);
      } else {
        await updateMartProduct(product.product_id, edit.body);
        notify(`「${form.name.trim()}」을(를) 고쳤어요 · 키오스크에 바로 보여요`);
      }
      toList();
    } catch (e) {
      setFormError(e.code === 'VALIDATION_FAILED' ? '적은 내용을 다시 확인해 주세요. 글자 수나 가격이 맞지 않아요.'
        : e.status === 403 ? '이 계정으로는 이 상품을 고칠 수 없어요.'
          : e.status === 404 ? '이 상품을 찾을 수 없어요. 상품 목록을 새로 불러와 주세요.'
            : e.text || '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const st = isNew ? null : productState(product);
  const saveOff = busy || (tried && check.count > 0) || (!isNew && !edit.changed.length);

  return (
    <div className="adm-stack adm-vf adm-pf">
      <div className="adm-title-row">
        <h1 className="adm-page-title">{isNew ? '상품 등록' : `${product.product_name} · 상품 고치기`}</h1>
        {st && <Badge tone={st.tone}>{st.label}</Badge>}
        <span className="adm-grow" />
        <Button tone="soft" onClick={toList}>‹ 상품 목록</Button>
      </div>
      {isNew
        ? <div className="adm-mb-guide">등록하면 키오스크 공동구매에 바로 보여요. 상품명만 꼭 쓰고, 나머지는 비워도 돼요.</div>
        : product.is_active
          ? <div className="adm-mb-late">고친 내용은 키오스크에 바로 보여요. 이미 들어온 주문의 이름·가격은 그대로예요.</div>
          : <div className="adm-mb-guide">숨긴 상품이에요. 고쳐도 키오스크에는 안 보여요 · 아래 [이 상품 되살리기]로 다시 보이게 해요.</div>}

      <div className="adm-vf__grid">
        <section className="adm-card adm-vf__card">
          {/* 상품명 */}
          <div className="adm-vf__field">
            <Label sub="꼭 써 주세요" must>상품명</Label>
            <input className={`adm-input${err('name') ? ' is-error' : ''}${changedSet.has('상품명') ? ' adm-pf__changed' : ''}`}
              value={form.name} placeholder="예: 두부" aria-label="상품명" onChange={set('name')} />
            <Below error={err('name')} warn={check.warns.name}
              help={!isNew && changedSet.has('상품명') ? `전에는 「${before.name}」 이었어요` : '주민 화면에 큰 글씨로 보여요 · 예: 두부, 대파, 돼지고기 앞다리'}
              changed={changedSet.has('상품명')} count={`${charCount(form.name.trim())} / ${NAME_MAX}자`} />
          </div>

          {/* 분류 — 6개 중 하나 (비울 수 없음: 서버가 null 이면 안 바꾸고, 등록 때 안 보내면 「그 밖에」) */}
          <div className="adm-vf__field">
            <Label sub={isNew ? '안 고르면 「그 밖에」' : null}>분류</Label>
            <div className="adm-mb-row adm-pf__cats" role="radiogroup" aria-label="분류">
              {catChoices.map((c) => (
                <Choice key={c} on={form.category === c} onClick={() => { setFormError(null); setForm((f) => ({ ...f, category: c })); }}>{c}</Choice>
              ))}
            </div>
            <Below help={!isNew && changedSet.has('분류') ? `전에는 「${before.category}」 이었어요` : '마트 준비 게시판·주문서도 이 분류 순서(매장 동선)로 줄을 세워요'}
              changed={changedSet.has('분류')} />
          </div>

          {/* 규격 3칸 */}
          <div className="adm-vf__field">
            <Label sub="비워도 돼요">규격</Label>
            <div className="adm-pf__spec">
              {SPEC_FIELDS.map((s) => (
                <label key={s.key} className="adm-pf__spec-col">
                  <span className="adm-pf__spec-label">{s.label}</span>
                  <input className={`adm-input${err(s.key) ? ' is-error' : ''}${changedSet.has(s.label) ? ' adm-pf__changed' : ''}`}
                    value={form[s.key]} placeholder={s.ph} aria-label={`규격 ${s.label}`} onChange={set(s.key)} />
                  {err(s.key) && <span className="adm-vf__below is-error"><span>{err(s.key)}</span></span>}
                </label>
              ))}
            </div>
            <Below help={`세 칸을 이어서 「300g · 모 · 1모」처럼 적어 두면 돼요 · 칸마다 ${SPEC_MAX}자까지`} />
          </div>

          {/* 더 적을 말 (spec_note) */}
          <div className="adm-vf__field">
            <Label sub="비워도 돼요">더 적을 말</Label>
            <input className={`adm-input${err('note') ? ' is-error' : ''}${changedSet.has('더 적을 말') ? ' adm-pf__changed' : ''}`}
              value={form.note} placeholder="예: 국산콩, 손질함" aria-label="더 적을 말" onChange={set('note')} />
            <Below error={err('note')} help="규격 옆에 작은 글씨로 보여요" count={`${charCount(form.note.trim())} / ${NOTE_MAX}자`} />
          </div>

          {/* 참고 가격 — 비우면 키오스크에 안 보임(노란 안내 · 막지는 않음) */}
          <div className="adm-vf__field">
            <Label sub="결제 금액 아님">참고 가격</Label>
            <span className="adm-pf__price">
              <input className={`adm-input${err('price') ? ' is-error' : ''}${changedSet.has('참고 가격') ? ' adm-pf__changed' : ''}`}
                value={form.price} inputMode="numeric" placeholder="숫자만" aria-label="참고 가격" onChange={set('price')} />
              <span className="adm-pf__won">원</span>
            </span>
            <Below error={err('price')} warn={check.warns.price}
              help={!isNew && changedSet.has('참고 가격')
                ? `전에는 「${product.price_hint == null ? '가격 없음' : formatWon(product.price_hint)}」 이었어요 · 저장하면 가격 기준일이 오늘로 바뀌어요`
                : `주민 화면에 「예상 ${formatWon(parsePrice(form.price).value ?? 0)}」으로 보여요`}
              changed={changedSet.has('참고 가격')} />
          </div>
        </section>

        {/* 오른쪽 — 키오스크 공동구매 고르기(D-01) 한 줄 모양 */}
        <section className="adm-card adm-vf__side">
          <h2 className="adm-vf__side-title">키오스크 공동구매에 이렇게 보여요</h2>
          {pv.product_name && isPricedProduct(pv) && (isNew || product.is_active) ? (
            <div className="adm-pf__pv">
              <strong>{catalogTitle(pv)}</strong>
              <span>{`예상 ${formatWon(pv.expected_unit_price)}`}</span>
            </div>
          ) : (
            <div className="adm-pf__pv is-off">
              <span>{!pv.product_name ? '상품명을 적으면 여기에 보여요'
                : !isNew && !product.is_active ? '숨긴 상품이라 키오스크에 안 보여요'
                  : '가격이 없어서 키오스크에 안 보여요'}</span>
            </div>
          )}
          <p className="adm-vf__side-note">{`분류 「${form.category || '그 밖에'}」 탭에 들어가요 · 돈은 받을 때 내요`}</p>
        </section>
      </div>

      {formError && <p className="adm-error-line" role="alert">{formError}</p>}
      <div className="adm-vf__foot">
        {!isNew && (product.is_active
          ? <button type="button" className="adm-vf__cancel" data-log="MP-03_숨기기열기_버튼" onClick={() => setHideOpen(true)}>이 상품 숨기기</button>
          : <RestoreLink product={product} notify={notify} onDone={onReload} />)}
        <span className="adm-vf__foot-note">
          {isNew ? '' : edit.changed.length ? `바뀐 칸: ${edit.changed.join(' · ')}` : '바뀐 칸이 없어요'}
        </span>
        <Button tone="soft" onClick={toList}>그만두기</Button>
        <Button onClick={save} disabled={saveOff} data-log={isNew ? 'MP-02_등록_버튼' : 'MP-03_저장_버튼'}>
          {busy ? '저장하는 중…' : isNew ? '상품 등록하기' : '고친 내용 저장'}
        </Button>
      </div>

      {hideOpen && (
        <HideProductModal product={product} notify={notify} onClose={() => setHideOpen(false)} onDone={toList} />
      )}
    </div>
  );
}

/** 숨긴 상품 고치기 화면 왼쪽 아래 — [이 상품 되살리기] (초록 글자) */
function RestoreLink({ product, notify, onDone }) {
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    try {
      await updateMartProduct(product.product_id, { is_active: true });
      notify(`「${product.product_name}」을(를) 되살렸어요 · 키오스크에 다시 보여요`);
      onDone?.();
    } catch (e) {
      notify(e.text || '되살리지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      setBusy(false);
    }
  }
  return (
    <button type="button" className="adm-vf__cancel adm-pf__restore" disabled={busy} data-log="MP-03_되살리기_버튼" onClick={restore}>
      {busy ? '되살리는 중…' : '이 상품 되살리기'}
    </button>
  );
}
