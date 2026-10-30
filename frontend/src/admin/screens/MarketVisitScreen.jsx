// src/admin/screens/MarketVisitScreen.jsx
// MA-SC-09b 방문 상세 · 품목 회신 (PM 시안 UX-007 · Figma [G4화면] G4-04 품목별 · G4-05 주민별)
//   API-MKT-10 GET  /api/admin/market/visits/{visit_id}/pickup-list
//   API-MKT-11 POST /api/admin/market/visits/{visit_id}/replies   (MART_STAFF 전용, Idempotency-Key 없음)
//
//   1. 완료 띠: 「품목 N개 회신을 저장했어요. 주민 알림 기록 M건(시험 서버: …)」 (updated_item_count · notified_count)
//   2. summary 4칸 + [품목별]/[주민별] 보기 전환
//      · 품목별 = 화면이 product_name 으로 묶음(서버 집계 API 없음). 묶인 item_id 는 숨겨서 함께 보낸다
//      · requested_name 만 있는 줄(주민이 말로 요청한 품목)이 섞이면 [주민별]이 기본 보기
//      · 주민은 서버 pickup_label / member_name 그대로 — 화면이 실명을 만들지 않는다
//   3. 줄마다 [준비됨]/[품절] 하나 고름(다시 누르면 해제). 안 고른 줄은 보내지 않는다. reorder 는 숨기고 false
//   4. 1줄 이상 고르면 [회신 보내기] 켜짐. 보내는 동안 「보내는 중…」 + 선택 잠금(중복 전송 방지)
//   이미 수령 기록이 끝난 품목(수령 완료·미수령)은 서버가 409 ALREADY_PROCESSED 를 주므로 버튼을 끈다
// 10/30 변경: 주민→주문 시각 묶기 · 이름·분류·상태 필터 · [주민 취소] 칩 · 마감 전(OPEN) 잠금 · 새 필드 없으면 대비 화면(G4-05d)
//            · 상태 글자는 code→관리자 문구 · 취소 품목은 칩에서만 · 주문 줄 「(주민 취소 n개 뺌)」
import { useEffect, useMemo, useState } from 'react';
import { useAdmin } from '../adminContext';
import { getPickupList, listMarketVisits, replyItems } from '../adminApi';
import {
  buildReplies, categoriesOf, countCancelled, filterMemberOrders, filterProductRows, flattenItems,
  groupItemsByProduct, groupOrdersByMember, hasLooseItems, isCancelled, isReceiptDone, itemName,
  STATUS_FILTERS,
} from '../adminFormat';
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
  // 상태 칩은 두 보기가 같이 씀. 검색 글자는 보기마다 따로
  const [filter, setFilter] = useState({ status: 'ALL', itemQ: '', residentQ: '', category: 'ALL' });

  // 처음 불러왔을 때 기본 보기: 주민이 말로 요청한 품목이 섞이면 주민별
  useEffect(() => {
    if (data.data && view === null) setView(hasLooseItems(residents) ? 'resident' : 'item');
  }, [data.data, view, residents]);

  // 마감 전(OPEN)이면 회신·수령 불가 — 서버 409 VISIT_NOT_CLOSED
  const isOpen = data.data?.visit?.status?.code === 'OPEN';
  const locked = sending || !canReply || isOpen;

  // 새 칸(member_id)이 하나라도 없으면 대비 화면(G4-05d)
  const isLegacy = residents.length > 0 && residents.every((r) => !r.member_id);
  const cancelledTotal = countCancelled(residents);
  const showingCancelled = filter.status === 'CANCELLED';

  const productRows = useMemo(() => groupItemsByProduct(residents), [residents]);
  const filteredProductRows = useMemo(
    () => filterProductRows(productRows, { q: filter.itemQ, category: filter.category, status: filter.status }),
    [productRows, filter.itemQ, filter.category, filter.status],
  );
  const categoryOptions = useMemo(() => categoriesOf(productRows), [productRows]);

  const memberGroups = useMemo(() => groupOrdersByMember(residents), [residents]);
  const filteredMemberGroups = useMemo(
    () => filterMemberOrders(memberGroups, { q: filter.residentQ, status: filter.status }),
    [memberGroups, filter.residentQ, filter.status],
  );

  // 회신 보낼 때 취소 품목을 거르기 위한 item_id → 품목 표
  const itemsById = useMemo(() => {
    const map = {};
    for (const it of flattenItems(residents)) map[it.item_id] = it;
    return map;
  }, [residents]);

  const pickedIds = Object.entries(choice).filter(([, v]) => v).map(([id]) => id);
  const pickedCount = pickedIds.filter((id) => !isCancelled(itemsById[id])).length;

  // 필터로 숨은 줄에 고른 것이 있는지(보내기는 숨은 것도 포함)
  const visibleIds = useMemo(() => {
    if (showingCancelled) return new Set();
    if (view === 'item') {
      return new Set(filteredProductRows.flatMap((r) => r.itemIds));
    }
    return new Set(filteredMemberGroups.flatMap((g) => g.orders.flatMap((o) => o.items.filter((i) => !isCancelled(i)).map((i) => i.item_id))));
  }, [view, filteredProductRows, filteredMemberGroups, showingCancelled]);
  const hiddenPicked = pickedIds.filter((id) => !isCancelled(itemsById[id]) && !visibleIds.has(id)).length;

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

  function clearFilter() {
    setFilter((f) => ({ ...f, status: 'ALL', itemQ: '', residentQ: '', category: 'ALL' }));
  }

  async function send() {
    const replies = buildReplies(choice, notes, itemsById);
    if (!replies.length || sending || isOpen) return;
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
  const emptyMsg = view === 'item' ? '조건에 맞는 품목이 없어요.' : '조건에 맞는 주민이 없어요.';
  const listEmpty = view === 'item' ? !filteredProductRows.length : !filteredMemberGroups.length;

  return (
    <div className="adm-stack">
      <VisitHeader visit={visit}>
        <Button tone="ghost" onClick={() => navigate('/admin/market')}>목록으로</Button>
        {canReceipt && (
          <Button tone="secondary" disabled={isOpen}
            onClick={() => navigate(`/admin/market/visits/${visitId}/receipts`)}>수령 기록으로</Button>
        )}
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
      {/* 마감 전: 회신·수령 버튼은 끄고 주문 현황·필터만 본다 */}
      {isOpen && data.data && (
        <Banner tone="info">요청 마감 전이에요. 마감 뒤에 회신할 수 있어요 — 지금은 주문 현황만 볼 수 있어요.</Banner>
      )}

      {data.data && (
        <>
          <SummaryChips summary={data.data.pick.summary} />
          {!residents.length ? <p className="adm-state">이 방문에 들어온 요청이 없어요.</p> : (
            <>
              <div className="adm-chips" role="tablist" aria-label="보기">
                <Choice on={view === 'item'} onClick={() => setView('item')}>품목별</Choice>
                <Choice on={view === 'resident'} onClick={() => setView('resident')}>주민별</Choice>
                {/* 필터 줄: 검색 · 분류(품목별) · 상태 칩 */}
                <div className={`adm-filter${view === 'resident' ? ' adm-filter--resident' : ''}`}>
                  <input
                    className="adm-input"
                    placeholder={view === 'item' ? '품목 이름 검색' : '주민 이름 검색'}
                    value={view === 'item' ? filter.itemQ : filter.residentQ}
                    onChange={(e) => setFilter((f) => (
                      view === 'item' ? { ...f, itemQ: e.target.value } : { ...f, residentQ: e.target.value }
                    ))}
                    onKeyDown={(e) => {
                      // Esc → 검색칸 비우기
                      if (e.key === 'Escape') {
                        setFilter((f) => (view === 'item' ? { ...f, itemQ: '' } : { ...f, residentQ: '' }));
                      }
                    }}
                  />
                  {view === 'item' && categoryOptions.length > 0 && (
                    <select
                      className="adm-input"
                      value={filter.category}
                      onChange={(e) => setFilter((f) => ({ ...f, category: e.target.value }))}
                      aria-label="분류"
                    >
                      <option value="ALL">분류 전체</option>
                      {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                  {STATUS_FILTERS.map((s) => {
                    const label = s.key === 'CANCELLED' ? `주민 취소 ${cancelledTotal}` : s.label;
                    return (
                      <Choice
                        key={s.key}
                        warn={s.warn}
                        on={filter.status === s.key}
                        // n=0 이어도 누를 수 있게 두고, 흐리게만 한다
                        disabled={false}
                        onClick={() => setFilter((f) => ({ ...f, status: s.key }))}
                      >
                        <span style={s.key === 'CANCELLED' && cancelledTotal === 0 ? { opacity: 0.45 } : undefined}>{label}</span>
                      </Choice>
                    );
                  })}
                </div>
              </div>

              {showingCancelled ? (
                <Banner tone="info">[주민 취소]를 고른 상태 — 주민이 취소한 품목만 보여요. 마트는 챙기지 않아도 돼요. 합계·주민 수·「품목 N개」「주문 N건」에는 들어가지 않아요.</Banner>
              ) : view === 'resident' ? (
                isLegacy ? (
                  <Banner tone="info">주문 시각과 회원 정보를 아직 받지 못해 주문마다 따로 보여요. 이름 옆 (3fa)는 주문 번호 끝 3자리예요.</Banner>
                ) : (
                  <Banner tone="info">주민이 장바구니를 한 번 보낼 때마다 주문 1건이에요. 주민 → 주문 시각 → 품목 순서로 보여 주고, 같은 물건을 다른 주문에서 또 담으면 따로 보여요. 주민이 취소한 품목은 [주민 취소] 칩에서만 보여요.</Banner>
                )
              ) : null}

              {listEmpty ? (
                <div className="adm-state">
                  <p>{emptyMsg}</p>
                  <Button tone="ghost" small onClick={clearFilter}>필터 지우기</Button>
                </div>
              ) : view === 'item' ? (
                <ByItem rows={filteredProductRows} cancelledMode={showingCancelled}
                  choice={choice} notes={notes} pick={pick} setNote={setNote} locked={locked} />
              ) : (
                <ByResident groups={filteredMemberGroups} cancelledMode={showingCancelled} legacy={isLegacy}
                  choice={choice} notes={notes} pick={pick} setNote={setNote} locked={locked} />
              )}

              {error && (
                <div className="adm-error-box" role="alert">
                  <span>{error.text}</span>
                  {error.fields?.length > 0 && <span className="adm-small"> ({error.fields.map((f) => `${f.field}: ${f.reason}`).join(', ')})</span>}
                  {error.retry && <Button tone="ghost" small onClick={send}>다시 보내기</Button>}
                </div>
              )}
              {canReply && (
                <div className="adm-actions">
                  <span className="adm-muted adm-small">
                    {isOpen
                      ? '요청 마감 뒤에 회신할 수 있어요'
                      : showingCancelled
                        ? '취소 품목은 회신하지 않아요'
                        : pickedCount
                          ? (hiddenPicked
                            ? `품목 ${pickedCount}개 고름(필터로 숨은 ${hiddenPicked}개 포함) · 안 고른 줄은 보내지 않아요`
                            : `품목 ${pickedCount}개 고름 · 안 고른 줄은 보내지 않아요`)
                          : '고른 품목이 없어요'}
                  </span>
                  <Button onClick={send} disabled={!pickedCount || sending || isOpen || showingCancelled}>
                    {sending ? '보내는 중…' : '회신 보내기'}
                  </Button>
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
  // 수령 기록이 끝났거나 취소 품목이면 회신 불가
  const allDone = items.every((it) => isReceiptDone(it) || isCancelled(it));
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

/** 품목별 표 — CANCELLED 칩이면 cancelledItems 만, 회신 칸은 「챙기지 않아요」 */
function ByItem({ rows, cancelledMode, choice, notes, pick, setNote, locked }) {
  return (
    <table className="adm-table adm-table--box">
      <thead><tr><th>품목</th><th>합계</th><th>주민 수</th><th>현재 상태</th><th>회신</th><th>마트 메모</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          if (cancelledMode) {
            // 취소 품목만: 합계·주민 수는 비우고 챙기지 않음
            return r.cancelledItems.map((it) => (
              <tr key={it.item_id} className="adm-row-cancelled">
                <td><strong>{itemName(it)}</strong>{!it.product_name && <span className="adm-muted adm-small"> 주민 요청 품목</span>}</td>
                <td>{it.quantity}</td>
                <td>1</td>
                <td><ItemStatusBadge status={it.status} /></td>
                <td><span className="adm-muted">챙기지 않아요</span></td>
                <td><span className="adm-muted">—</span></td>
              </tr>
            ));
          }
          // 일반 행: 취소 제외 합계·주민 수
          if (!r.items.length) return null;
          return (
            <tr key={r.key} className={r.itemIds.some((id) => choice[id]) ? 'is-hl' : ''}>
              <td><strong>{r.name}</strong>{r.loose && <span className="adm-muted adm-small"> 주민 요청 품목</span>}</td>
              <td>{r.totalQuantity}</td>
              <td>{r.residentCount}</td>
              <td><div className="adm-badges">{[...new Map(r.items.map((i) => [i.status?.code, i.status])).values()].map((s) => <ItemStatusBadge key={s?.code} status={s} />)}</div></td>
              <td><ReplyPair itemIds={r.itemIds} items={r.items} choice={choice} pick={pick} locked={locked} /></td>
              <td><NoteCell itemIds={r.itemIds} savedNotes={r.notes} choice={choice} notes={notes} setNote={setNote} locked={locked} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 주민별 표 — 주민 줄 → 주문 줄 → 품목 줄 (Figma G4-05) */
function ByResident({ groups, cancelledMode, legacy, choice, notes, pick, setNote, locked }) {
  return (
    <table className="adm-table adm-table--box">
      <thead><tr><th>품목</th><th>수량</th><th>현재 상태</th><th>회신</th><th>마트 메모</th></tr></thead>
      <tbody>
        {groups.map((g) => (
          <MemberBlock key={g.key} group={g} cancelledMode={cancelledMode} legacy={legacy || g.legacy}
            choice={choice} notes={notes} pick={pick} setNote={setNote} locked={locked} />
        ))}
      </tbody>
    </table>
  );
}

function MemberBlock({ group, cancelledMode, legacy, choice, notes, pick, setNote, locked }) {
  // 취소 칩: 취소 품목이 있는 주문만
  const orders = cancelledMode
    ? group.orders.filter((o) => o.cancelledCount > 0 || o.items.some(isCancelled))
    : group.orders;
  if (!orders.length) return null;
  return (
    <>
      <tr className="adm-group-row">
        <td colSpan={5}>{`${group.label} · 주문 ${orders.length}건`}</td>
      </tr>
      {orders.map((o) => (
        <OrderBlock key={o.key} order={o} cancelledMode={cancelledMode} legacy={legacy}
          choice={choice} notes={notes} pick={pick} setNote={setNote} locked={locked} />
      ))}
    </>
  );
}

function OrderBlock({ order, cancelledMode, legacy, choice, notes, pick, setNote, locked }) {
  // 주문 줄 글자: 대비 화면은 「주문」 글자 빼기 · 취소 칩은 품목 수 안 붙임
  let orderLabel;
  if (cancelledMode) {
    orderLabel = legacy ? order.timeText : `${order.timeText} 주문`;
  } else if (legacy) {
    orderLabel = `${order.timeText} · 품목 ${order.itemCount}개`;
  } else {
    orderLabel = `${order.timeText} 주문 · 품목 ${order.itemCount}개`;
  }
  const items = cancelledMode ? order.items.filter(isCancelled) : order.items.filter((i) => !isCancelled(i));

  return (
    <>
      <tr className="adm-order-row">
        <td colSpan={5}>
          {orderLabel}
          {!cancelledMode && order.cancelledCount > 0 && (
            <span className="adm-warn-text">{` (주민 취소 ${order.cancelledCount}개 뺌)`}</span>
          )}
        </td>
      </tr>
      {items.map((it) => (
        <tr key={it.item_id} className={`${choice[it.item_id] ? 'is-hl' : ''}${cancelledMode ? ' adm-row-cancelled' : ''}`}>
          <td>
            <strong>{itemName(it)}</strong>
            {!it.product_name && <span className="adm-muted adm-small"> 주민 요청 품목</span>}
          </td>
          <td>{it.quantity}{it.package_unit ? ` ${it.package_unit}` : ''}</td>
          <td><ItemStatusBadge status={it.status} /></td>
          <td>
            {cancelledMode
              ? <span className="adm-muted">챙기지 않아요</span>
              : <ReplyPair itemIds={[it.item_id]} items={[it]} choice={choice} pick={pick} locked={locked} />}
          </td>
          <td>
            {cancelledMode
              ? <span className="adm-muted">—</span>
              : <NoteCell itemIds={[it.item_id]} savedNotes={it.receipt_note ? [it.receipt_note] : []} choice={choice} notes={notes} setNote={setNote} locked={locked} />}
          </td>
        </tr>
      ))}
    </>
  );
}
