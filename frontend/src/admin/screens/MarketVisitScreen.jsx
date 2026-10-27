// src/admin/screens/MarketVisitScreen.jsx
// MA-SC-09b 방문 상세 · 품목 회신 (PM 시안 UX-007 · Figma [G4화면] G4-04 품목별 · G4-05 주민별)
//   API-MKT-10 GET  /api/admin/market/visits/{visit_id}/pickup-list
//   API-MKT-11 POST /api/admin/market/visits/{visit_id}/replies   (MART_STAFF 전용, Idempotency-Key 없음)
//
//   1. 완료 띠: 「품목 N개 회신을 저장했어요. 주민 알림 기록 M건(시험 서버: …)」 (updated_item_count · notified_count)
//   2. summary 4칸 + [품목별]/[주민별] 보기 전환
//      · 품목별 = 화면이 product_name 으로 묶음(서버 집계 API 없음). 묶인 item_id 는 숨겨서 함께 보낸다
//      · requested_name 만 있는 줄(주민이 말로 요청한 품목)이 섞이면 [주민별]이 기본 보기
//      · 주민은 서버 pickup_label 그대로 — 화면이 실명을 만들지 않는다
//   3. 줄마다 [준비됨]/[품절] 하나 고름(다시 누르면 해제). 안 고른 줄은 보내지 않는다. reorder 는 숨기고 false
//   4. 1줄 이상 고르면 [회신 보내기] 켜짐. 보내는 동안 「보내는 중…」 + 선택 잠금(중복 전송 방지)
//   이미 수령 기록이 끝난 품목(수령 완료·미수령)은 서버가 409 ALREADY_PROCESSED 를 주므로 버튼을 끈다
import { useEffect, useMemo, useState } from 'react';
import { useAdmin } from '../adminContext';
import { getPickupList, listMarketVisits, replyItems } from '../adminApi';
import { buildReplies, flattenItems, groupItemsByProduct, hasLooseItems, isReceiptDone, itemName } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Banner, Button, useAsync } from '../AdminUi';
import { Choice, ItemStatusBadge, SummaryChips, VisitHeader } from './marketParts';

export default function MarketVisitScreen({ visitId }) {
  const { perms } = useAdmin();
  const canReply = perms.actions?.includes('market_reply');       // 서버: MART_STAFF 만
  const canReceipt = perms.actions?.includes('market_receipt');   // 서버: MART_STAFF 만

  // 방문 정보(날짜·마트·상태)는 단건 API 가 없어 목록에서 찾는다
  const data = useAsync(async () => {
    const [visits, pick] = await Promise.all([listMarketVisits(), getPickupList(visitId)]);
    return { visit: visits.visits.find((v) => v.visit_id === visitId) ?? null, pick };
  }, [visitId]);
  const residents = data.data?.pick.residents ?? [];

  const [view, setView] = useState(null);          // 'item' | 'resident' (처음 불러오면 정함)
  const [choice, setChoice] = useState({});         // item_id → 'READY' | 'OUT_OF_STOCK'
  const [notes, setNotes] = useState({});           // item_id → 마트 메모
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);           // 완료 띠 { updated, notified }
  const [error, setError] = useState(null);         // { text, retry }

  // 처음 불러왔을 때 기본 보기: 주민이 말로 요청한 품목이 섞이면 주민별
  useEffect(() => {
    if (data.data && view === null) setView(hasLooseItems(residents) ? 'resident' : 'item');
  }, [data.data, view, residents]);

  const rows = useMemo(() => groupItemsByProduct(residents), [residents]);
  const pickedCount = Object.values(choice).filter(Boolean).length;

  /** 여러 item_id 의 선택을 한꺼번에 바꾼다. 이미 같은 값이면 해제 */
  function pick(itemIds, status) {
    setError(null);
    setChoice((c) => {
      const same = itemIds.every((id) => c[id] === status);
      const next = { ...c };
      for (const id of itemIds) { if (same) delete next[id]; else next[id] = status; }
      return next;
    });
  }
  const setNote = (itemIds, text) => setNotes((n) => { const x = { ...n }; for (const id of itemIds) x[id] = text; return x; });

  async function send() {
    const replies = buildReplies(choice, notes);
    if (!replies.length || sending) return;
    setSending(true); setError(null);
    try {
      const out = await replyItems(visitId, replies);
      setDone({ updated: out.updated_item_count, notified: out.notified_count });
      setChoice({}); setNotes({});
      data.reload();                                 // 상태·summary 를 서버 값으로 다시 읽는다
    } catch (err) {
      // 고른 내용은 그대로 둔다
      if (err.status === 403) setError({ text: '이 계정은 회신 권한이 없어요(마트 담당 전용).' });
      else if (err.status === 409 || err.status === 400) setError({ text: err.text, fields: err.fieldErrors });
      else setError({ text: '회신을 저장하지 못했어요. 고른 내용은 그대로 두었어요.', retry: true });
    } finally {
      setSending(false);
    }
  }

  const visit = data.data?.visit;
  return (
    <div className="adm-stack">
      <VisitHeader visit={visit}>
        <Button tone="ghost" onClick={() => navigate('/admin/market')}>목록으로</Button>
        {canReceipt && <Button tone="secondary" onClick={() => navigate(`/admin/market/visits/${visitId}/receipts`)}>수령 기록으로</Button>}
      </VisitHeader>

      {data.loading && !data.data && <p className="adm-state">불러오는 중…</p>}
      {data.error && (
        <div className="adm-state adm-state--error">
          <p>{data.error.status === 403 ? '이 계정으로는 이 방문을 볼 수 없어요.' : '방문 상세를 불러오지 못했어요.'}</p>
          <Button tone="ghost" small onClick={data.reload}>다시 시도</Button>
        </div>
      )}

      {done && (
        <div className="adm-done-band" role="status">
          ✓ 품목 {done.updated}개 회신을 저장했어요. 주민 알림 기록 {done.notified}건(시험 서버: 문자는 실제로 보내지 않아요).
        </div>
      )}
      {!canReply && data.data && <Banner tone="info">이 계정은 주문 현황을 보기만 할 수 있어요. 회신은 마트 담당 계정만 해요.</Banner>}

      {data.data && (
        <>
          <SummaryChips summary={data.data.pick.summary} />
          {!residents.length ? <p className="adm-state">이 방문에 들어온 요청이 없어요.</p> : (
            <>
              <div className="adm-chips" role="tablist" aria-label="보기">
                <Choice on={view === 'item'} onClick={() => setView('item')}>품목별</Choice>
                <Choice on={view === 'resident'} onClick={() => setView('resident')}>주민별</Choice>
              </div>
              {view === 'resident' && hasLooseItems(residents) && (
                <Banner tone="info">주민이 말로 요청한 품목이 섞여 있어 [주민별]로 먼저 보여요. 주민 이름은 서버가 준 표시 이름(pickup_label) 그대로예요.</Banner>
              )}
              {view === 'item'
                ? <ByItem rows={rows} choice={choice} notes={notes} pick={pick} setNote={setNote} locked={sending || !canReply} />
                : <ByResident residents={residents} choice={choice} notes={notes} pick={pick} setNote={setNote} locked={sending || !canReply} />}

              {error && (
                <div className="adm-error-box" role="alert">
                  <span>{error.text}</span>
                  {error.fields?.length > 0 && <span className="adm-small"> ({error.fields.map((f) => `${f.field}: ${f.reason}`).join(', ')})</span>}
                  {error.retry && <Button tone="ghost" small onClick={send}>다시 보내기</Button>}
                </div>
              )}
              {canReply && (
                <div className="adm-actions">
                  <span className="adm-muted adm-small">{pickedCount ? `품목 ${pickedCount}개 고름 · 안 고른 줄은 보내지 않아요` : '고른 품목이 없어요'}</span>
                  <Button onClick={send} disabled={!pickedCount || sending}>{sending ? '보내는 중…' : '회신 보내기'}</Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

/** 회신 버튼 한 쌍. itemIds 전체가 같은 값을 골랐을 때만 켜진 것으로 보인다 */
function ReplyPair({ itemIds, items, choice, pick, locked }) {
  const allDone = items.every(isReceiptDone);                 // 수령 기록이 끝나면 회신 불가
  const cur = itemIds.every((id) => choice[id] === 'READY') ? 'READY'
    : itemIds.every((id) => choice[id] === 'OUT_OF_STOCK') ? 'OUT_OF_STOCK' : null;
  return (
    <div className="adm-pair" title={allDone ? '수령 기록이 끝난 품목은 회신할 수 없어요' : undefined}>
      <Choice on={cur === 'READY'} disabled={locked || allDone} onClick={() => pick(itemIds, 'READY')}>준비됨</Choice>
      <Choice on={cur === 'OUT_OF_STOCK'} red disabled={locked || allDone} onClick={() => pick(itemIds, 'OUT_OF_STOCK')}>품절</Choice>
    </div>
  );
}

/** 마트 메모: 고른 줄에만 입력칸, 아니면 서버에 저장된 메모(receipt_note)를 보여 줌 */
function NoteCell({ itemIds, savedNotes, choice, notes, setNote, locked }) {
  const picked = itemIds.some((id) => choice[id]);
  if (!picked) return <span className="adm-muted">{savedNotes.length ? savedNotes.join(' · ') : '—'}</span>;
  return (
    <input className="adm-input adm-input--sm" placeholder="메모(선택)" disabled={locked} maxLength={100}
      value={notes[itemIds[0]] ?? ''} onChange={(e) => setNote(itemIds, e.target.value)} />
  );
}

/** 품목별 표 */
function ByItem({ rows, choice, notes, pick, setNote, locked }) {
  return (
    <table className="adm-table adm-table--box">
      <thead><tr><th>품목</th><th>합계</th><th>주민 수</th><th>현재 상태</th><th>회신</th><th>마트 메모</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={r.itemIds.some((id) => choice[id]) ? 'is-hl' : ''}>
            <td><strong>{r.name}</strong>{r.loose && <span className="adm-muted adm-small"> 주민 요청 품목</span>}</td>
            <td>{r.totalQuantity}</td>
            <td>{r.residentCount}</td>
            <td><div className="adm-badges">{[...new Map(r.items.map((i) => [i.status?.code, i.status])).values()].map((s) => <ItemStatusBadge key={s?.code} status={s} />)}</div></td>
            <td><ReplyPair itemIds={r.itemIds} items={r.items} choice={choice} pick={pick} locked={locked} /></td>
            <td><NoteCell itemIds={r.itemIds} savedNotes={r.notes} choice={choice} notes={notes} setNote={setNote} locked={locked} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 주민별 표 — pickup_label 로 묶고 품목마다 한 줄 */
function ByResident({ residents, choice, notes, pick, setNote, locked }) {
  const items = flattenItems(residents);
  return (
    <table className="adm-table adm-table--box">
      <thead><tr><th>품목</th><th>수량</th><th>현재 상태</th><th>회신</th><th>마트 메모</th></tr></thead>
      <tbody>
        {residents.map((r, ri) => (
          <ResidentRows key={`${r.pickup_label}-${ri}`} label={r.pickup_label}
            items={items.filter((i) => i.residentIndex === ri)} choice={choice} notes={notes} pick={pick} setNote={setNote} locked={locked} />
        ))}
      </tbody>
    </table>
  );
}

function ResidentRows({ label, items, choice, notes, pick, setNote, locked }) {
  return (
    <>
      <tr className="adm-group-row"><td colSpan={5}>{label}</td></tr>
      {items.map((it) => (
        <tr key={it.item_id} className={choice[it.item_id] ? 'is-hl' : ''}>
          <td><strong>{itemName(it)}</strong>{!it.product_name && <span className="adm-muted adm-small"> 주민 요청 품목</span>}</td>
          <td>{it.quantity}{it.package_unit ? ` ${it.package_unit}` : ''}</td>
          <td><ItemStatusBadge status={it.status} /></td>
          <td><ReplyPair itemIds={[it.item_id]} items={[it]} choice={choice} pick={pick} locked={locked} /></td>
          <td><NoteCell itemIds={[it.item_id]} savedNotes={it.receipt_note ? [it.receipt_note] : []} choice={choice} notes={notes} setNote={setNote} locked={locked} /></td>
        </tr>
      ))}
    </>
  );
}
