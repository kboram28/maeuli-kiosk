// src/admin/screens/MarketBoardScreen.jsx
// ─────────────────────────────────────────────────────────────────────────────
// 마트 준비 게시판 (보기 전용) — Figma 관리자 대시보드 [G4화면] MB-01·02·03 · PM 11/03 「마트 화면 단순화 v3」
//   마트 메뉴 첫 화면. 사장님은 목록만 보고 물건을 사 온다. 누르거나 입력해서 서버를 바꾸는 것은 없다.
//   · MB-01 품목별 가져올 물건(마감) · MB-02 주민별 꾸러미 · MB-03 다음 방문(요청 받는 중, 회색 숫자)
//   · [인쇄하기] → MB-04 A4 한 장 (MarketPrintSheet, 인쇄할 때만 보임)
//   · 11/04: 주민 카드 높이 220 고정 · 물건 최대 4줄(넘치면 「외 n가지 · 모두 보기 ›」) · 카드를 누르면 모든 물건 팝업(MB-02a)
//   · 11/07: 받는 곳(pickup_place)이 오면 받는 곳·시간을 나눠 보이고, 품목은 매장 동선 순서, 주민마다 봉지 번호
//   API: MKT-08 방문 목록 1번 + MKT-10 pickup-list (이번 방문 · 다음 방문) — 새 API 없음
//   회신·수령 화면(MarketVisitScreen · MarketReceiptsScreen)은 지우지 않고 라우트만 끊었다(PM: 코드는 그대로, 안 보이게).
//   [수령 기록으로] · [지난 방문 기록 →](MB-05 보류)은 만들지 않는다.
//   · 11/10: 제목 줄 [인쇄하기] 왼쪽에 [이 방문 고치기] · [방문 일정 만들기] (마트 담당자만 · Figma MB-01 손질안)
//            방문이 하나도 없을 때도 [방문 일정 만들기] — 처음 쓰는 사장님이 여기서 시작한다
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useMemo, useState } from 'react';
import { getPickupList, listMarketVisits } from '../adminApi';
import { can, useAdmin } from '../adminContext';
import { canEditVisit } from '../visitForm';
import { martDisplayName, textMatch, todaySeoul } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Button, Modal, useAsync } from '../AdminUi';
import {
  bagText, boardCounts, boardProductRows, boardResidentCards, cardPreview, formatDeadline, lateOrders, pageOf,
  perMemberText, pickBoardVisits, POPUP_LINES_PER_PAGE, qtyText, shortDate, unitSpec, visitChipText, visitPlace, orderTimesSummary } from '../marketBoard';
import { Choice, VisitStatusBadge } from './marketParts';
import MarketPrintSheet from './MarketPrintSheet';

/** 보기 이름 → 제목 뒷부분 */
const VIEW_TITLE = { item: '가져올 물건', resident: '주민별 꾸러미' };

export default function MarketBoardScreen({ visitId = null, view: viewParam }) {
  const view = viewParam === 'resident' ? 'resident' : 'item';   // 주소 ?view=resident 로 새로고침해도 유지
  const { perms } = useAdmin();
  // 방문 일정 만들기·고치기 = market_visit_manage(마트 담당자·제작자). 만들기는 마트가 정해진 계정만(제작자는 mart_id 없음)
  const canManage = can(perms, 'market_visit_manage');
  const canCreate = canManage && Boolean(perms?.scope?.mart_id);

  // 방문 목록 → 칩 두 개(이번 방문 · 같은 마트 다음 방문)는 오늘 기준으로 고정하고, 보고 있는 방문만 주소로 바꾼다
  //   (Figma MB-03: 다음 방문을 보고 있어도 「이번 방문」 칩은 그대로, 「다음 방문」 칩이 선택됨)
  const data = useAsync(async () => {
    const { visits = [] } = await listMarketVisits();
    const today = todaySeoul();
    const base = pickBoardVisits(visits, today);                       // 칩 기준
    const current = visitId ? visits.find((v) => v.visit_id === visitId) ?? null : base.current;
    if (!current) return { current: null };
    const inChips = [base.current, base.next].some((v) => v?.visit_id === current.visit_id);
    // 목록에서 칩 밖의 방문(지난 방문 등)을 열었으면 그 방문 칩 하나만 보인다
    const chips = inChips
      ? [{ visit: base.current, which: 'current' }, base.next && { visit: base.next, which: 'next' }].filter(Boolean)
      : [{ visit: current, which: 'only' }];
    const next = pickBoardVisits(visits, today, current.visit_id).next;   // 이 방문 다음(마감 뒤 주문이 넘어간 곳)
    const prev = [...visits]                                              // 이 방문 바로 앞(마감 뒤 주문이 넘어온 곳)
      .filter((v) => v.status?.code !== 'CANCELLED' && v.mart_name === current.mart_name && v.visit_date < current.visit_date)
      .sort((a, b) => b.visit_date.localeCompare(a.visit_date))[0] ?? null;
    // 필요한 pickup-list 만 한 번씩 (보고 있는 방문 · 칩 숫자용 · 다음 방문). 보고 있는 방문 말고는 실패해도 화면은 보인다
    const ids = [...new Set([current.visit_id, ...chips.map((c) => c.visit.visit_id), next?.visit_id].filter(Boolean))];
    const lists = await Promise.all(ids.map((id) => (id === current.visit_id
      ? getPickupList(id)
      : getPickupList(id).catch(() => null))));
    const byId = Object.fromEntries(ids.map((id, i) => [id, lists[i]?.residents ?? []]));
    return { current, next, prev, chips, byId };
  }, [visitId]);

  const [itemQ, setItemQ] = useState('');         // 찾기 글자는 보기마다 따로, 화면에만 둔다
  const [residentQ, setResidentQ] = useState('');
  const [page, setPage] = useState(0);
  const [openCardKey, setOpenCardKey] = useState(null);   // 모든 물건 팝업(MB-02a)을 연 주민 카드

  const current = data.data?.current ?? null;
  const next = data.data?.next ?? null;
  const prevVisit = data.data?.prev ?? null;
  const chips = data.data?.chips ?? [];
  const byId = data.data?.byId ?? {};
  const residents = useMemo(() => (current ? byId[current.visit_id] ?? [] : []), [byId, current]);
  const nextResidents = useMemo(() => (next ? byId[next.visit_id] ?? [] : []), [byId, next]);

  const isOpen = current?.status?.code === 'OPEN';           // 요청 받는 중 → MB-03 모양(회색 숫자·인쇄 꺼짐)

  const rows = useMemo(() => boardProductRows(residents), [residents]);
  const cards = useMemo(() => boardResidentCards(residents), [residents]);
  const counts = useMemo(() => boardCounts(residents), [residents]);
  // 마감 뒤 주문: 이번 방문 화면 = 다음 방문으로 넘어간 주문 / 다음 방문 화면 = 이전 방문 마감 뒤 들어온 주문
  //  (11/04 BE가 MKT-08 에 order_deadline_at 을 넣어 계산이 켜짐)
  const movedOut = useMemo(() => lateOrders(current, nextResidents), [current, nextResidents]);
  const movedIn = useMemo(() => lateOrders(prevVisit, residents), [prevVisit, residents]);
  const lateKeys = useMemo(() => new Map(movedIn.map((o) => [o.memberKey, o.time])), [movedIn]);

  const shownRows = rows.filter((r) => textMatch(r.name, itemQ));
  // 주민 찾기는 이름 또는 봉지 번호(「3번」·「3」)로
  const shownCards = cards.filter((c) => textMatch(c.label, residentQ) || textMatch(bagText(c.bag), residentQ)
    || String(c.bag) === residentQ.trim());
  const cardPage = pageOf(shownCards, page);

  // 찾기·보기·방문이 바뀌면 주민 카드는 1쪽부터
  useEffect(() => { setPage(0); }, [residentQ, view, visitId]);

  const go = (id, v = view) => navigate(`/admin/market/visits/${id}${v === 'resident' ? '?view=resident' : ''}`);
  const setView = (v) => {
    if (!current) return;
    // 보기 바꾸기는 기록을 남기지 않고 주소만 바꾼다(뒤로 가기가 보기 전환으로 채워지지 않게)
    // [로그] 11/23 사람이 [품목별]/[주민별]을 누른 것이라 method 는 button (replace 라도 redirect 아님)
    navigate(`/admin/market/visits/${current.visit_id}${v === 'resident' ? '?view=resident' : ''}`, { replace: true, method: 'button' });
  };

  // ── 불러오기 상태 ──
  if (data.loading && !data.data) return <p className="adm-state">가져올 물건을 불러오는 중…</p>;
  if (data.error) {
    return (
      <div className="adm-state adm-state--error">
        <p>{data.error.status === 403 ? '이 계정으로는 이 방문을 볼 수 없어요.' : '불러오지 못했어요.'}</p>
        {data.error.status !== 403 && <Button tone="ghost" small onClick={data.reload}>다시 시도</Button>}
      </div>
    );
  }
  if (!current) {
    return (
      <div className="adm-stack">
        <div className="adm-state adm-mb-empty">
          <p>{canCreate ? '예정된 방문이 없어요. 방문 일정을 만들면 키오스크 공동구매가 열려요.' : '예정된 방문이 없어요.'}</p>
          {canCreate && <Button data-log="MB-01_방문일정만들기_버튼" onClick={() => navigate('/admin/market/visits/new')}>방문 일정 만들기</Button>}
          {canManage && <Button tone="soft" data-log="MB-01_상품관리_버튼" onClick={() => navigate('/admin/market/products')}>상품 관리</Button>}
        </div>
        <div><Button tone="ghost" onClick={() => navigate('/admin/market/list')}>목록으로</Button></div>
      </div>
    );
  }

  const deadlineText = formatDeadline(current.order_deadline_at);   // 11/04 BE 추가 — 옛 응답이면 ''
  const where = visitPlace(current);                                // 받는 곳·시간 (pickup_place 오기 전엔 한 줄 그대로)
  const doneLike = !isOpen;                                         // 마감·방문 완료는 MB-01 모양

  return (
    <>
      <div className="adm-mb adm-mb-screen">
        {/* (1) 제목 줄 — Jua 26 + 서버 상태 배지 + [목록으로] [인쇄하기] */}
        <div className="adm-title-row">
          <h1 className="adm-page-title">
            {`${shortDate(current.visit_date)} ${martDisplayName(current.mart_name)} 방문 · ${VIEW_TITLE[view]}`}
          </h1>
          <VisitStatusBadge status={current.status} />
          <span className="adm-grow" />
          <Button tone="ghost" onClick={() => navigate('/admin/market/list')}>목록으로</Button>
          {canManage && canEditVisit(current) && (
            <Button tone="soft" data-log="MB-01_이방문고치기_버튼" onClick={() => navigate(`/admin/market/visits/${current.visit_id}/edit`)}>이 방문 고치기</Button>
          )}
          {canCreate && <Button data-log="MB-01_방문일정만들기_버튼" onClick={() => navigate('/admin/market/visits/new')}>방문 일정 만들기</Button>}
          {/* 11/25 MP-00: 상품 관리 — 방문 일정 만들기 바로 오른쪽 (BE 2badd32 · 같은 권한) */}
          {canManage && <Button tone="soft" data-log="MB-01_상품관리_버튼" onClick={() => navigate('/admin/market/products')}>상품 관리</Button>}
          <Button tone="secondary" disabled={isOpen} title={isOpen ? '인쇄는 마감 뒤에 할 수 있어요' : undefined}
            data-log="MB-01_인쇄하기_버튼" /* [로그] 11/21 MB-04 인쇄 */
            onClick={() => window.print()}>인쇄하기</Button>
        </div>

        {/* (2) 방문 고르기 — 이번 방문 · 다음 방문(같은 마트) 두 칩만. 지난 방문 칩 없음(MB-05 보류) */}
        <div className="adm-mb-row">
          {chips.map(({ visit, which }) => (
            <Choice key={visit.visit_id} on={visit.visit_id === current.visit_id} onClick={() => go(visit.visit_id)}>
              {which === 'only'
                ? visitChipText(visit, byId[visit.visit_id], 'current').replace(/^이번 방문/, '방문')
                : visitChipText(visit, byId[visit.visit_id], which)}
            </Choice>
          ))}
        </div>

        {/* (3) 방문 정보 3칸 — 받는 곳·시간 · 요청 마감 · 없는 물건은 */}
        <div className="adm-mb-info">
          <div className="adm-mb-info__cell">
            <span className="adm-mb-info__label">받는 곳·시간</span>
            {/* pickup_place 가 오면: 큰 글씨 = 받는 곳, 작은 글씨 = 시간 / 안 오면: arrival_time_text 한 줄(없으면 방문 날짜) */}
            <strong className="adm-mb-info__value is-green">{where.place ?? where.text}</strong>
            {where.place && where.time && <span className="adm-mb-info__sub">{where.time}</span>}
          </div>
          <div className="adm-mb-info__cell">
            <span className="adm-mb-info__label">요청 마감</span>
            {/* 서버 order_deadline_at(11/04 BE 추가, 항상 값 있음). 옛 응답이면 상태 글자로 대신 */}
            <strong className="adm-mb-info__value">{deadlineText || current.status?.label || '—'}</strong>
            <span className="adm-mb-info__sub">마감 뒤 주문은 다음 방문으로 담겨요</span>
          </div>
          <div className="adm-mb-info__cell">
            <span className="adm-mb-info__label">없는 물건은</span>
            <strong className="adm-mb-info__value is-orange">받는 날 주민께 말씀해 주세요</strong>
          </div>
        </div>

        {/* (4) 안내 띠 — 마감: 파랑 / 요청 받는 중: 노랑(MB-03) */}
        {doneLike ? (
          <div className="adm-mb-guide">
            {view === 'item'
              ? '보기 전용이에요. 주민이 주문한 물건을 준비해서 방문일에 가져오시면 돼요. 돈은 물건을 건넬 때 받아요.'
              : '봉지에 번호를 적고 주민마다 한 봉지로 담아 오시면 돼요. 같은 주민이 여러 번 주문했으면 한 꾸러미로 모아 보여 줘요.'}
          </div>
        ) : (
          <div className="adm-mb-guide is-open">
            {`아직 주문을 받고 있어요${deadlineText ? ` · ${deadlineText} 마감` : ''} · 수량이 바뀔 수 있으니 마감 뒤에 다시 확인해 주세요. 인쇄는 마감 뒤에 할 수 있어요.`}
          </div>
        )}

        {/* (5) 주황 띠 — 마감 뒤 주문 (order_deadline_at 으로 계산) */}
        {doneLike && movedOut.length > 0 && next && (
          <div className="adm-mb-late">
            <span className="adm-grow">
              {`마감(${deadlineText}) 뒤 들어온 주문 ${movedOut.length}건(${[...new Set(movedOut.map((o) => o.label))].join(' · ')})은 이 방문이 아니라 다음 방문 ${shortDate(next.visit_date)}에 담겼어요. 이번에 가져올 물건에는 들어 있지 않아요.`}
            </span>
            <Button tone="ghost" onClick={() => go(next.visit_id)}>다음 방문 보기</Button>
          </div>
        )}
        {isOpen && movedIn.length > 0 && prevVisit && (
          <div className="adm-mb-late">
            {`이번 방문(${shortDate(prevVisit.visit_date).slice(0, 5)}) 마감 뒤에 들어온 주문 ${movedIn.length}건이 여기에 담겼어요 — ${movedIn.map((o) => `${o.label} ${o.time}`).join(' · ')} (표에서 주황 글자)`}
          </div>
        )}

        {/* (6) 숫자 배지 */}
        <div className="adm-mb-row adm-mb-row--tight">
          {view === 'item' ? (
            <>
              <Badge tone="blue">{isOpen ? `지금까지 주문 ${counts.orders}건` : `주문 ${counts.orders}건`}</Badge>
              <Badge tone="blue">{`주민 ${counts.members}명`}</Badge>
              <Badge tone="blue">{`물건 ${counts.products}가지`}</Badge>
            </>
          ) : (
            <>
              <Badge tone="blue">{`주민 ${cards.length}명`}</Badge>
              <Badge tone="blue">{`꾸러미 ${cards.length}개`}</Badge>
            </>
          )}
          {isOpen && movedIn.length > 0 && <Badge tone="cream">{`마감 뒤 넘어온 주문 ${movedIn.length}건`}</Badge>}
          {(counts.cancelled > 0 || counts.soldOut > 0) && (
            <Badge>
              {[counts.cancelled > 0 && `주민 취소 ${counts.cancelled}개`, counts.soldOut > 0 && `품절 ${counts.soldOut}개`]
                .filter(Boolean).join(' · ')} 빼고 셈
            </Badge>
          )}
        </div>

        {/* (7) 보기 · 찾기 */}
        <div className="adm-mb-row">
          <Choice on={view === 'item'} dataLog="MB-01_품목별보기_버튼" onClick={() => setView('item')}>품목별 가져올 물건</Choice>{/* [로그] 11/23 */}
          <Choice on={view === 'resident'} dataLog="MB-01_주민별꾸러미_버튼" onClick={() => setView('resident')}>주민별 꾸러미</Choice>
          <span className="adm-grow" />
          <label className="adm-mb-search">
            <span aria-hidden="true">⌕</span>
            {view === 'item' ? (
              <input value={itemQ} onChange={(e) => setItemQ(e.target.value)} placeholder="품목 이름으로 찾기" aria-label="품목 이름으로 찾기" />
            ) : (
              <input value={residentQ} onChange={(e) => setResidentQ(e.target.value)} placeholder="주민 이름·봉지 번호로 찾기" aria-label="주민 이름이나 봉지 번호로 찾기" />
            )}
          </label>
        </div>

        {/* (8) 본문 — 품목별 표 / 주민별 카드 */}
        {!residents.length ? (
          <p className="adm-state">이 방문에 들어온 주문이 없어요.</p>
        ) : view === 'item' ? (
          <ProductTable rows={shownRows} open={isOpen} lateKeys={lateKeys}
            empty={rows.length > 0 && !shownRows.length} onClear={() => setItemQ('')} />
        ) : (
          <ResidentCards pageData={cardPage} open={isOpen} setPage={setPage} pickedKey={openCardKey} onPick={setOpenCardKey}
            empty={cards.length > 0 && !shownCards.length} onClear={() => setResidentQ('')} />
        )}

        {view === 'item' && doneLike && rows.length > 0 && (
          <p className="adm-mb-note">가져올 수량 = 주민이 취소한 물건과 품절된 물건을 뺀 합계 · 마감 뒤로 더 바뀌지 않아요</p>
        )}
      </div>

      {/* (8c) 모든 물건 팝업 — 주민 카드를 누르면 (MB-02a) */}
      {view === 'resident' && openCardKey && cards.some((c) => c.key === openCardKey) && (
        <ResidentPopup card={cards.find((c) => c.key === openCardKey)} open={isOpen} onClose={() => setOpenCardKey(null)} />
      )}

      {/* (9) 인쇄용 A4 — 화면에서는 숨기고 window.print() 때만 보인다 */}
      <MarketPrintSheet visit={current} rows={rows} cards={cards} counts={counts}
        movedOut={movedOut} next={next} deadlineText={deadlineText} />
    </>
  );
}

/**
 * MB-01·03 품목별 표 — 분류 110 · 품목 260 · 수량 140 · 주문한 주민 120 · 봉지별 수량 나머지
 *   11/07: 줄 순서 = 매장 동선(분류 순 → 가나다) · 수량은 오른쪽 정렬 · 주민 앞에 봉지 번호(「1번 김영수 2」)
 */
function ProductTable({ rows, open, lateKeys, empty, onClear }) {
  if (empty) {
    return (
      <div className="adm-state">
        <p>조건에 맞는 품목이 없어요.</p>
        <Button tone="ghost" small onClick={onClear}>찾기 지우기</Button>
      </div>
    );
  }
  return (
    <table className="adm-table adm-table--box adm-mb-table">
      <colgroup><col style={{ width: 110 }} /><col style={{ width: 260 }} /><col style={{ width: 140 }} /><col style={{ width: 120 }} /><col /></colgroup>
      <thead>
        <tr><th>분류</th><th>품목</th><th className="adm-right">{open ? '지금까지 수량' : '가져올 수량'}</th><th>주문한 주민</th><th>봉지별 수량</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={r.allSoldOut ? 'is-soldout' : undefined}>
            <td>{r.category}</td>
            <td><strong>{r.name}</strong><Spec unit={r.unit} /></td>
            <td className="adm-right">
              {r.allSoldOut
                ? <span className="adm-mb-qty is-soldout">품절</span>
                : <span className={`adm-mb-qty${open ? ' is-open' : ''}`}>{qtyText(r.quantity, r.unit)}</span>}
            </td>
            <td>{`${r.memberCount}명`}</td>
            <td>
              {r.perMember.map((m, i) => {
                const late = lateKeys.get(m.key);
                return (
                  <span key={m.key} className={late ? 'adm-mb-late-text' : undefined}>
                    {i > 0 && ' · '}{perMemberText(m)}{late && ` (마감 뒤 ${late})`}
                  </span>
                );
              })}
              {r.allSoldOut && ' — 가져오지 않아요'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * MB-02 주민별 꾸러미 — 3열 카드, 한 쪽 6명, 넘치면 쪽 넘김(스크롤 없음)
 *   카드 높이는 220 으로 모두 같게. 물건은 최대 4줄 — 넘치면 3줄 + 「외 n가지 · 모두 보기 ›」.
 *   카드 어디를 눌러도 그 주민의 모든 물건 팝업(MB-02a)이 열린다.
 */
function ResidentCards({ pageData, open, setPage, pickedKey, onPick, empty, onClear }) {
  if (empty) {
    return (
      <div className="adm-state">
        <p>조건에 맞는 주민이 없어요.</p>
        <Button tone="ghost" small onClick={onClear}>찾기 지우기</Button>
      </div>
    );
  }
  const { items, page, pageCount } = pageData;
  return (
    <>
      <div className="adm-mb-cards">
        {items.map((c) => {
          const { shown, more } = cardPreview(c);
          return (
            <button key={c.key} type="button" className={`adm-mb-card${pickedKey === c.key ? ' is-picked' : ''}`}
              onClick={() => onPick(c.key)} aria-label={`${bagText(c.bag)} ${c.label} 꾸러미 모든 물건 보기`}>
              <div className="adm-mb-card__head">
                {/* 봉지 번호 — 봉지에 이 번호만 적으면 된다(인쇄본 ②와 같은 번호) */}
                <span className="adm-mb-card__bag">{bagText(c.bag)}</span>
                <span className="adm-mb-card__name">{c.label}</span>
                <span className="adm-grow" />
                {c.goodCount > 0
                  ? <Badge tone="green">{`물건 ${c.goodCount}가지`}</Badge>
                  : <Badge>모두 품절</Badge>}
              </div>
              {/* 주문 시각은 한 줄만(3건부터 처음~마지막) — 전체 시각은 마우스를 올리거나 팝업에서 */}
              <span className="adm-mb-card__sub" title={[`주문 ${c.orderCount}건`, ...c.orderTimes].join(' · ')}>
                {[`주문 ${c.orderCount}건`, orderTimesSummary(c.orderTimes)].filter(Boolean).join(' · ')}
              </span>
              <hr className="adm-mb-card__line" />
              {shown.map((l) => (
                <div key={l.key} className={`adm-mb-card__item${l.allSoldOut ? ' is-soldout' : ''}`}>
                  <span className="adm-mb-card__item-name">{l.name}<Spec unit={l.unit} /></span>
                  <span className="adm-grow" />
                  {l.allSoldOut ? <strong>품절</strong> : (
                    <>
                      <strong className={open ? 'is-open' : undefined}>{qtyText(l.quantity, l.unit)}</strong>
                      {l.soldOut > 0 && <span className="adm-mb-soldout-note">{`(품절 ${l.soldOut})`}</span>}
                    </>
                  )}
                </div>
              ))}
              {more > 0 && <span className="adm-mb-card__more">{`외 ${more}가지 · 모두 보기 ›`}</span>}
            </button>
          );
        })}
      </div>
      {pageCount > 1 && (
        <div className="adm-mb-pager">
          <Button tone="ghost" small disabled={page === 0} onClick={() => setPage(page - 1)}>이전</Button>
          <span>{`${page + 1} / ${pageCount}쪽`}</span>
          <Button tone="ghost" small disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)}>다음</Button>
        </div>
      )}
    </>
  );
}

/**
 * MB-02a 모든 물건 팝업 — 관리자 공통 팝업(Modal, 폭 640).
 *   카드와 같은 데이터(같은 품목 합산 · 취소 제외). 한 쪽 10가지, 넘치면 쪽 넘김.
 *   [닫기] · Esc · 가림판 누르면 닫힘.
 */
function ResidentPopup({ card, open, onClose }) {
  const [page, setPage] = useState(0);
  const { items, page: cur, pageCount } = pageOf(card.lines, page, POPUP_LINES_PER_PAGE);
  return (
    <Modal onClose={onClose} width={640}>
      <div className="adm-mb-pop__head">
        <h2 className="adm-modal__title">{`${bagText(card.bag)} ${card.label} 꾸러미`}</h2>
        <span className="adm-grow" />
        {card.goodCount > 0
          ? <Badge tone="green">{`물건 ${card.goodCount}가지`}</Badge>
          : <Badge>모두 품절</Badge>}
      </div>
      <span className="adm-mb-pop__sub">{[`주문 ${card.orderCount}건`, ...card.orderTimes].join(' · ')}</span>
      <table className="adm-table adm-table--box adm-mb-pop__table">
        <thead><tr><th>품목</th><th className="adm-right">수량</th></tr></thead>
        <tbody>
          {items.map((l) => (
            <tr key={l.key} className={l.allSoldOut ? 'is-soldout' : undefined}>
              <td>{l.name}<Spec unit={l.unit} /></td>
              <td className="adm-right">
                {l.allSoldOut ? <strong>품절</strong> : (
                  <>
                    <strong className={open ? 'is-open' : undefined}>{qtyText(l.quantity, l.unit)}</strong>
                    {l.soldOut > 0 && <span className="adm-mb-soldout-note">{`(품절 ${l.soldOut})`}</span>}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pageCount > 1 && (
        <div className="adm-mb-pager">
          <Button tone="ghost" small disabled={cur === 0} onClick={() => setPage(cur - 1)}>이전</Button>
          <span>{`${cur + 1} / ${pageCount}쪽`}</span>
          <Button tone="ghost" small disabled={cur >= pageCount - 1} onClick={() => setPage(cur + 1)}>다음</Button>
        </div>
      )}
      <p className="adm-mb-pop__note">같은 주민의 여러 주문을 품목별로 합쳤어요 · 주민이 취소한 물건은 빼고, 품절은 따로 적어요</p>
      <div className="adm-modal__buttons adm-mb-pop__buttons">
        <Button tone="ghost" onClick={onClose}>닫기</Button>
      </div>
    </Modal>
  );
}

/** 품목 이름 옆 작은 규격 글자 (11/21 · 「우유 1000mL 1팩」 → 수량 칸은 「6팩」만). 규격이 없으면 그리지 않는다 */
function Spec({ unit }) {
  const spec = unitSpec(unit);
  return spec ? <span className="adm-mb-spec">{spec}</span> : null;
}
