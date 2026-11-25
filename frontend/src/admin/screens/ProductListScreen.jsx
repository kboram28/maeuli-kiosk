// src/admin/screens/ProductListScreen.jsx
// ─────────────────────────────────────────────────────────────────────────────
// MP-01 마트 상품 관리 목록 · MP-01c 숨기기 확인 — Figma 관리자 대시보드 [G4화면] ③줄 (11/25 시안)
//   주소 /admin/market/products · 권한 market_visit_manage (마트 담당자·제작자)
//   API  GET   /api/admin/market/products?include_inactive=true   (숨긴 상품도 — 되살리기 때문)
//        PATCH /api/admin/market/products/{id}  { is_active }      (숨기기·되살리기 · 삭제 API 없음)
//
//   · 칩: 전체 n · 키오스크에 보임 n · 숨김 n
//   · 표: 상품명 · 분류 · 규격(적은 그대로 「300g · 모 · 1모」 + 더 적을 말) · 참고 가격 · 가격 기준일 · 상태 · [고치기][숨기기/되살리기]
//   · 상태는 키오스크에 실제로 보이는지 — 가격이 없으면 키오스크가 안 보여 줘서 「가격 없음 · 키오스크에 안 보임」
//   · 제작자 계정(마트 없음)은 모든 마트 상품이 와서 상품명 아래 마트 번호를 작게 붙이고, 등록 버튼은 없다
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import { listMartProducts, updateMartProduct } from '../adminApi';
import { can, useAdmin } from '../adminContext';
import { navigate } from '../adminRoutes';
import { Badge, Button, Modal, useAsync } from '../AdminUi';
import {
  asOfText, countProducts, filterProducts, priceText, productState, sortProducts, specLine,
} from '../productForm';
import { Choice } from './marketParts';

export default function ProductListScreen() {
  const { perms, notify } = useAdmin();
  const list = useAsync(() => listMartProducts({ includeInactive: true }), []);
  const [view, setView] = useState('all');          // 칩: all · active · hidden
  const [hideTarget, setHideTarget] = useState(null); // 숨기기 확인 팝업(MP-01c)에 띄울 상품
  const [busyId, setBusyId] = useState(null);         // 되살리는 중인 줄 (버튼 두 번 누름 막기)

  const martId = perms?.scope?.mart_id ?? null;
  const canCreate = can(perms, 'market_visit_manage') && Boolean(martId);  // 제작자는 mart_id 가 없어 등록 못 함(서버 422)
  const showMart = !martId;                                                // 제작자 = 여러 마트가 섞여 옴

  if (!can(perms, 'market_visit_manage')) {
    return <p className="adm-state">이 계정으로는 상품을 관리할 수 없어요. 마트 담당 계정으로 로그인해 주세요.</p>;
  }

  const all = sortProducts(list.data?.products ?? []);
  const counts = countProducts(all);
  const rows = filterProducts(all, view);

  /** 되살리기 — 확인 없이 바로 (되돌리기 쉬운 쪽이라) */
  async function restore(p) {
    setBusyId(p.product_id);
    try {
      await updateMartProduct(p.product_id, { is_active: true });
      notify(`「${p.product_name}」을(를) 되살렸어요 · 키오스크에 다시 보여요`);
      list.reload();
    } catch (err) {
      notify(err.text || '되살리지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="adm-stack adm-pf">
      <div className="adm-title-row">
        <h1 className="adm-page-title">상품 관리</h1>
        <span className="adm-grow" />
        <Button tone="ghost" onClick={() => navigate('/admin/market')}>‹ 게시판으로</Button>
        {canCreate && (
          <Button data-log="MP-01_상품등록_버튼" onClick={() => navigate('/admin/market/products/new')}>+ 상품 등록</Button>
        )}
      </div>
      <p className="adm-muted adm-small">
        주민이 키오스크 공동구매에서 고르는 상품이에요. 숨긴 상품은 키오스크에 안 보이고, 지난 주문에는 이름이 그대로 남아요.
      </p>
      {showMart && <p className="adm-muted adm-small">제작자 계정이라 모든 마트 상품이 보여요. 새 상품 등록은 마트 담당 계정으로 해 주세요.</p>}

      {list.loading && !list.data && <p className="adm-state">상품을 불러오는 중…</p>}
      {list.error && (
        <div className="adm-state adm-state--error">
          <p>{list.error.status === 403 ? '이 계정으로는 상품을 볼 수 없어요.' : '상품을 불러오지 못했어요.'}</p>
          {list.error.status !== 403 && <Button tone="ghost" small onClick={list.reload}>다시 시도</Button>}
        </div>
      )}

      {list.data && (
        <>
          <div className="adm-mb-row" role="group" aria-label="상품 보기">
            <Choice on={view === 'all'} onClick={() => setView('all')}>{`전체 ${counts.all}`}</Choice>
            <Choice on={view === 'active'} onClick={() => setView('active')}>{`키오스크에 보임 ${counts.active}`}</Choice>
            <Choice on={view === 'hidden'} onClick={() => setView('hidden')}>{`숨김 ${counts.hidden}`}</Choice>
          </div>

          {!all.length && (
            <div className="adm-state adm-mb-empty">
              <p>아직 올린 상품이 없어요. 주민이 고를 상품을 먼저 등록해 주세요.</p>
              {canCreate && <Button onClick={() => navigate('/admin/market/products/new')}>+ 상품 등록</Button>}
            </div>
          )}
          {all.length > 0 && !rows.length && <p className="adm-state">이 보기에 맞는 상품이 없어요.</p>}

          {rows.length > 0 && (
            <table className="adm-table adm-table--box adm-pf__table">
              <thead>
                <tr>
                  <th>상품명</th><th>분류</th><th>규격</th><th className="adm-right">참고 가격</th>
                  <th>가격 기준일</th><th>상태</th><th aria-label="고치기·숨기기" />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const st = productState(p);
                  const spec = specLine(p);
                  return (
                    <tr key={p.product_id} className={p.is_active ? '' : 'is-muted'}>
                      <td>
                        <strong className="adm-pf__name">{p.product_name}</strong>
                        {showMart && <small className="adm-pf__mart">{p.mart_id ?? '마트 없음'}</small>}
                      </td>
                      <td>{p.category || '그 밖에'}</td>
                      <td>
                        {spec || '—'}
                        {p.spec_note && <span className="adm-mb-spec">{p.spec_note}</span>}
                      </td>
                      <td className="adm-right">{priceText(p.price_hint)}</td>
                      <td>{asOfText(p.expected_price_as_of)}</td>
                      <td><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="adm-right adm-pf__acts">
                        <Button tone="soft" small data-log="MP-01_고치기_버튼"
                          onClick={() => navigate(`/admin/market/products/${p.product_id}/edit`)}>고치기</Button>
                        {p.is_active
                          ? <Button tone="ghost" small data-log="MP-01_숨기기_버튼" onClick={() => setHideTarget(p)}>숨기기</Button>
                          : <Button tone="secondary" small data-log="MP-01_되살리기_버튼" disabled={busyId === p.product_id}
                            onClick={() => restore(p)}>{busyId === p.product_id ? '되살리는 중…' : '되살리기'}</Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="adm-muted adm-small">
            참고 가격은 결제 금액이 아니에요 · 주민 화면에 「예상 ○○원」으로 보여요 · 가격 기준일 = 참고 가격을 마지막으로 바꾼 날
          </p>
        </>
      )}

      {hideTarget && (
        <HideProductModal product={hideTarget} notify={notify}
          onClose={() => setHideTarget(null)} onDone={() => { setHideTarget(null); list.reload(); }} />
      )}
    </div>
  );
}

/**
 * MP-01c 숨기기 확인 팝업 — 목록·고치기 화면이 같이 쓴다
 *   숨기면 키오스크 고르기 목록에서 바로 빠지고 새 주문이 막힌다(서버 market.py 상품 is_active 검사).
 *   이미 들어온 주문·지난 주문은 주문 줄에 이름이 따로 저장돼 그대로 남는다.
 */
export function HideProductModal({ product, notify, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function confirm() {
    setBusy(true); setError(null);
    try {
      await updateMartProduct(product.product_id, { is_active: false });
      notify(`「${product.product_name}」을(를) 숨겼어요 · 키오스크에 안 보여요`);
      onDone();
    } catch (err) {
      setError(err.status === 403 ? '이 계정으로는 이 상품을 숨길 수 없어요.'
        : err.status === 404 ? '이 상품을 찾을 수 없어요. 목록을 새로 불러와 주세요.'
          : err.text || '숨기지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      setBusy(false);
    }
  }

  return (
    <Modal title={`「${product.product_name}」를 숨길까요?`} onClose={busy ? undefined : onClose} width={520}>
      <ul className="adm-vf__modal-list">
        <li>키오스크 공동구매에서 바로 안 보이고, 새로 주문할 수 없어요.</li>
        <li>이미 들어온 주문과 지난 주문에는 이름이 그대로 남아요.</li>
        <li>언제든 상품 관리에서 [되살리기]로 다시 보이게 할 수 있어요.</li>
      </ul>
      {error && <p className="adm-error-line" role="alert">{error}</p>}
      <div className="adm-modal__buttons">
        <Button tone="soft" block onClick={onClose} disabled={busy}>그만두기</Button>
        <Button tone="danger" block onClick={confirm} disabled={busy} data-log="MP-01c_숨기기확정_버튼">{busy ? '숨기는 중…' : '숨기기'}</Button>
      </div>
    </Modal>
  );
}
