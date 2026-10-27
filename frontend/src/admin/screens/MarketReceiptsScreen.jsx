// src/admin/screens/MarketReceiptsScreen.jsx
// MA-SC-09c 수령 기록 (PM 시안 UX-007 · Figma [G4화면] G4-06)
//   API-MKT-10 GET  …/visits/{visit_id}/pickup-list
//   API-MKT-12 POST …/visits/{visit_id}/receipts  (헤더 Idempotency-Key · MART_STAFF 전용, 이장님 대행 불가)
//
//   1. 주민은 서버 pickup_label 만 — 화면이 실명을 만들지 않는다
//   2. 기록할 품목 = 회신이 끝난 품목(준비 완료·품절). 이미 기록한 품목(수령 완료·미수령)은 보기만
//      (BE 10/27: 회신 안 한 품목을 보내면 서버가 409 ITEM_NOT_REPLIED 로 막는다)
//      저장하면 서버가 회신 메모 뒤에 「수령 N개 · 메모」를 덧붙인다(BE 10/27 — 회신 메모를 덮어쓰지 않음)
//      받은 수량 기본값 = 요청 수량(PM 제안 G4D-10). 품절은 「못 받음 · 0」으로 미리 둔다(팀 결정 전 임시)
//   3. [저장]을 처음 누를 때 Idempotency-Key 1개 생성 → 실패 뒤 다시 저장하면 같은 키 재사용
//      → 성공하거나 입력을 바꾸면 버린다 (같은 키·다른 내용이면 서버가 409 IDEMPOTENCY_KEY_REUSED)
//   reorder 는 G4 에서 숨기고 false
//   상태: 빈 「기록할 품목이 없어요. 먼저 회신을 보내 주세요.」 · 처리 중 「저장하는 중…」
//        완료 「{recorded_count}건을 기록했어요.」 → 09b(합계 갱신) · 실패 「기록하지 못했어요. 입력한 내용은 그대로 두었어요.」 [다시 저장]
import { useEffect, useRef, useState } from 'react';
import { useAdmin } from '../adminContext';
import { getPickupList, listMarketVisits, recordReceipts } from '../adminApi';
import { newIdempotencyKey } from '../adminClient';
import { buildReceiptRecords, flattenItems, isReceiptDone, isReceiptTarget, itemName, receiptDefaults } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Banner, Button, useAsync } from '../AdminUi';
import { Choice, ItemStatusBadge, VisitHeader } from './marketParts';

export default function MarketReceiptsScreen({ visitId }) {
  const { perms, notify } = useAdmin();
  const canReceipt = perms.actions?.includes('market_receipt');

  const data = useAsync(async () => {
    const [visits, pick] = await Promise.all([listMarketVisits(), getPickupList(visitId)]);
    return { visit: visits.visits.find((v) => v.visit_id === visitId) ?? null, pick };
  }, [visitId]);
  const residents = data.data?.pick.residents ?? [];

  const [inputs, setInputs] = useState(null);   // item_id → { result, quantity, note } (기록할 품목만)
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const keyRef = useRef(null);                   // Idempotency-Key — 실패 뒤 재시도 때만 재사용

  // 불러올 때마다(처음 · ITEM_NOT_REPLIED 뒤 다시 읽기) 기록할 품목의 입력칸을 만든다.
  // 이미 고친 입력은 같은 품목이면 그대로 둔다.
  useEffect(() => {
    if (!data.data) return;
    setInputs((prev) => {
      const next = {};
      for (const it of flattenItems(data.data.pick.residents)) {
        if (isReceiptTarget(it)) next[it.item_id] = prev?.[it.item_id] ?? receiptDefaults(it);
      }
      return next;
    });
  }, [data.data]);

  /** 입력을 바꾸면 이전 키는 버린다(내용이 달라졌으므로) */
  function change(itemId, patch) {
    keyRef.current = null; setError(null);
    setInputs((s) => ({ ...s, [itemId]: { ...s[itemId], ...patch } }));
  }

  async function save() {
    const records = buildReceiptRecords(inputs ?? {});
    if (!records.length || saving) return;
    if (!keyRef.current) keyRef.current = newIdempotencyKey();   // 처음 저장할 때 1개
    setSaving(true); setError(null);
    try {
      const out = await recordReceipts(visitId, records, keyRef.current);
      keyRef.current = null;                                      // 성공 → 키 버림
      notify(`${out.recorded_count}건을 기록했어요.`);
      navigate(`/admin/market/visits/${visitId}`);                // 09b 로 (합계 다시 읽음)
    } catch (err) {
      if (err.code === 'IDEMPOTENCY_KEY_REUSED') keyRef.current = null;   // 다음 저장은 새 키
      if (err.status === 403) setError({ text: '이 계정은 수령 기록 권한이 없어요(마트 담당 전용).' });
      // BE 10/27 회신: 회신하지 않은 품목을 기록하면 409 ITEM_NOT_REPLIED. 화면을 다시 읽어 회신된 품목만 남긴다
      else if (err.code === 'ITEM_NOT_REPLIED') {
        setError({ text: err.sentences?.join(' ') || '회신하지 않은 품목이 있어 기록하지 못했어요. 먼저 회신을 보내 주세요.' });
        data.reload();
      }
      else if (err.status === 409 || err.status === 400) setError({ text: err.text, retry: err.code === 'IDEMPOTENCY_KEY_REUSED' });
      else setError({ text: '기록하지 못했어요. 입력한 내용은 그대로 두었어요.', retry: true });
    } finally {
      setSaving(false);
    }
  }

  const all = flattenItems(residents);
  const targets = all.filter(isReceiptTarget);
  const visit = data.data?.visit;

  return (
    <div className="adm-stack">
      <VisitHeader visit={visit} suffix="수령 기록">
        <Button tone="ghost" onClick={() => navigate(`/admin/market/visits/${visitId}`)}>회신 화면으로</Button>
      </VisitHeader>
      {data.loading && !data.data && <p className="adm-state">불러오는 중…</p>}
      {data.error && (
        <div className="adm-state adm-state--error"><p>수령 기록 화면을 불러오지 못했어요.</p><Button tone="ghost" small onClick={data.reload}>다시 시도</Button></div>
      )}
      {!canReceipt && data.data && <Banner tone="info">수령 기록은 마트 담당 계정만 저장할 수 있어요(이장님 대행 불가).</Banner>}

      {data.data && inputs && (!targets.length ? <p className="adm-state">기록할 품목이 없어요. 먼저 회신을 보내 주세요.</p> : (
        <>
          <p className="adm-muted adm-small">회신이 끝난 품목(준비 완료 · 품절)만 기록해요. 받은 수량은 요청 수량이 먼저 들어가 있어요.</p>
          <table className="adm-table adm-table--box">
            <thead><tr><th>품목</th><th>요청</th><th>회신 상태</th><th>결과</th><th>받은 수량</th><th>메모</th></tr></thead>
            <tbody>
              {residents.map((r, ri) => {
                const rows = all.filter((i) => i.residentIndex === ri && (isReceiptTarget(i) || isReceiptDone(i)));
                if (!rows.length) return null;
                return (
                  <ResidentBlock key={`${r.pickup_label}-${ri}`} label={r.pickup_label} rows={rows}
                    inputs={inputs} change={change} locked={saving || !canReceipt} />
                );
              })}
            </tbody>
          </table>
          {error && (
            <div className="adm-error-box" role="alert">
              <span>{error.text}</span>
              {error.retry && <Button tone="ghost" small onClick={save}>다시 저장</Button>}
            </div>
          )}
          {canReceipt && (
            <div className="adm-actions">
              <Button onClick={save} disabled={saving || !Object.keys(inputs).length}>{saving ? '저장하는 중…' : '수령 기록 저장'}</Button>
            </div>
          )}
        </>
      ))}
    </div>
  );
}

/** 주민 한 명(pickup_label) 묶음 */
function ResidentBlock({ label, rows, inputs, change, locked }) {
  return (
    <>
      <tr className="adm-group-row"><td colSpan={6}>{label}</td></tr>
      {rows.map((it) => {
        const v = inputs[it.item_id];
        if (!v) {   // 이미 기록된 품목 — 보기만
          return (
            <tr key={it.item_id} className="is-muted">
              <td><strong>{itemName(it)}</strong></td><td>{it.quantity}</td>
              <td><ItemStatusBadge status={it.status} /></td>
              <td colSpan={2} className="adm-muted">기록됨</td>
              <td className="adm-muted">{it.receipt_note ?? '—'}</td>
            </tr>
          );
        }
        return (
          <tr key={it.item_id}>
            <td><strong>{itemName(it)}</strong>{!it.product_name && <span className="adm-muted adm-small"> 주민 요청 품목</span>}</td>
            <td>{it.quantity}</td>
            <td><ItemStatusBadge status={it.status} /></td>
            <td>
              <div className="adm-pair">
                <Choice on={v.result === 'received'} disabled={locked}
                  onClick={() => change(it.item_id, { result: 'received', quantity: v.quantity || Number(it.quantity) || 0 })}>받음</Choice>
                <Choice on={v.result === 'not_received'} red disabled={locked}
                  onClick={() => change(it.item_id, { result: 'not_received', quantity: 0 })}>못 받음</Choice>
              </div>
            </td>
            <td>
              <input className="adm-input adm-input--qty" type="number" min={0} max={999} inputMode="numeric"
                aria-label={`${itemName(it)} 받은 수량`} disabled={locked || v.result === 'not_received'}
                value={v.quantity} onChange={(e) => change(it.item_id, { quantity: Math.max(0, Number(e.target.value) || 0) })} />
            </td>
            <td>
              <input className="adm-input adm-input--sm" placeholder={it.status?.code === 'OUT_OF_STOCK' ? '품절' : '메모(선택)'} maxLength={100}
                disabled={locked} value={v.note} onChange={(e) => change(it.item_id, { note: e.target.value })} />
            </td>
          </tr>
        );
      })}
    </>
  );
}
