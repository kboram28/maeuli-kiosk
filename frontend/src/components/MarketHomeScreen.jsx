import { useCallback, useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import doneMark from '../assets/photo/market-done-check.svg';
import {
  addMarketCartItem,
  deleteMarketCartItem,
  clearMarketCart,
  getMarketCart,
  getMarketProducts,
  getMarketVisits,
  getMyMarketRequests,
  patchMarketCartItem,
  submitMarketRequest,
} from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { goIfMember, isMember, isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, toKoreanDate } from '../helpFormat';
import {
  applyServerCart,
  cartAfterOrder,
  cartLines,
  cartTotals,
  formatWon,
  hiddenCartItemIds,
  isCatalogEmpty,
  isPricedProduct,
  catalogTitle,
  catalogUnitPrice,
  historyProductName,
  historyUnitLabel,
  readMarketCart,
  saveMarketCart,
  withVisit,
} from '../marketCart';
import { formatDeadlineCountdown } from '../marketSummary';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { MARKET_EXTRA_ON } from '../kiosk/market/marketConfig';
import { MARKET_CATEGORIES, categoryOf } from '../kiosk/market/marketCategories';
import { failedQtyMessage, nextQtyAfterFailure, qtyFailureKind, serverQtyOf } from '../kiosk/market/cartQtyFailure';
import { applyHistoryQuantity, deadlineClosed, isHistoryLineLocked, isHistoryVisitLocked, syncHistoryQuantity } from '../kiosk/market/historyQty';
import {
  isCancelledHistoryItem,
  isExtraHistoryItem,
  isSoldOutHistoryItem,
  lastOrderLines,
  splitVisitParts,
  splitVisitRows,
  visitSummary,
} from '../kiosk/market/marketHistory';
import {
  canSendCancelYes,
  resolveMarketCancelTarget,
} from '../kiosk/market/marketCancelTarget';
import {
  CART_PAGE_SIZE,
  HISTORY_CARD_LINES,
  HISTORY_LIST_GAP,
  HISTORY_PAGE_SIZE,
  HISTORY_PAGER_RESERVE,
  RECORD_DETAIL_PAGE_SIZE,
  pageWindow,
} from '../kiosk/market/marketLine';
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { AI_REPLY, BUSY, MARKET_CANCEL, MARKET_CANCEL_CLOSE, MARKET_CANCEL_PICK, MARKET_CANCEL_PICK_CLOSE, emit, on } from '../kiosk/events';
import { goToScreen } from '../screenFlow';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import usePressFeedback from '../usePressFeedback';
import HelpPress from './HelpPress';
import MarketLineCard from './MarketLineCard';
import PackedRows from './PackedRows';
import MarketRemoveConfirm from './MarketRemoveConfirm';
import MarketStateCard from './MarketStateCard';
import PhotoShell from './PhotoShell';
import { PhotoSteps } from './PhotoSteps';
import MarketQtyNotice from './MarketQtyNotice';
import SaveFailedPopup from './SaveFailedPopup';

const SCREENS = {
  catalog: 'D-01',
  cart: 'D-02',
  memo: 'D-03',
  confirm: 'D-04',
  done: 'D-05',
  history: 'D-06',
};

function ProductGlyph({ imageKey }) {
  if (imageKey === 'rice') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M28 22h32l6 38H22L28 22Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M34 22c2-8 6-12 10-12s8 4 10 12" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M36 40c4 3 8 3 12 0M34 48c6 4 12 4 18 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'ramen') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M22 30h44l-4 28H26L22 30Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M30 30c2-10 8-16 14-16s12 6 14 16" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M32 42c6 4 16 4 22 0M32 50c6 4 16 4 22 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'oil') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M36 16h16v8H36z" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M32 24h24l4 36H28L32 24Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M40 36c4 6 4 12 0 16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'detergent') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M34 14h12v8H34z" fill="none" stroke="currentColor" strokeWidth="4" />
        <rect x="26" y="22" width="36" height="36" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle cx="44" cy="40" r="8" fill="none" stroke="currentColor" strokeWidth="3" />
      </svg>
    );
  }
  if (imageKey === 'egg') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M18 34h52l-6 22H24L18 34Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="32" cy="30" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
        <ellipse cx="44" cy="26" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
        <ellipse cx="56" cy="30" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
      </svg>
    );
  }
  if (imageKey === 'tissue') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <rect x="22" y="20" width="44" height="34" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M36 20c2 10 14 10 16 0" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M44 30v16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
      <path d="M24 28h40l-4 28H28L24 28Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M32 28c0-8 6-14 12-14s12 6 12 14" fill="none" stroke="currentColor" strokeWidth="4" />
    </svg>
  );
}

async function dropHiddenCartLines(data) {
  const ids = hiddenCartItemIds(data);
  for (const id of ids) {
    await deleteMarketCartItem(id);
  }
}

function kstDate(iso) {
  if (!iso) return '';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(when);
}

const SHORT_WEEK = ['일', '월', '화', '수', '목', '금', '토'];

// 신청 확인 날짜. 시안은 「10월 24일 (토)」처럼 요일을 한 글자로 적는다.
function shortVisitDate(isoDate) {
  const label = toKoreanDate(isoDate);
  const day = new Date(`${String(isoDate).slice(0, 10)}T00:00:00+09:00`).getDay();
  if (!label || Number.isNaN(day)) return label;
  return `${label} (${SHORT_WEEK[day]})`;
}

function historyItemName(row) {
  const name = historyProductName(row) || '이름 미상';
  // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 「(별도 물품)」 꼬리표를 붙이지 않는다.
  return MARKET_EXTRA_ON && isExtraHistoryItem(row) ? `${name} (별도 물품)` : name;
}

function visitWithLocalExtra(groups, item) {
  // 이 기기에만 적어 둔 별도 물품도 같은 방문 줄에 함께 센다.
  const items = [...(item.items ?? [])];
  const saved = readMarketCart();
  const name = String(saved.memoName || saved.memo || '').trim();
  const active = items.filter((row) => !isCancelledHistoryItem(row));
  if (name && !active.some(isExtraHistoryItem)) {
    const sameVisit = saved.visitId && item.visit_id ? saved.visitId === item.visit_id : groups.length === 1;
    if (sameVisit) {
      const match = String(saved.memo || '').match(/(\d+)\s*개/);
      items.push({
        item_id: 'local-extra',
        requested_name: saved.memoName || name,
        quantity: match ? Math.min(20, Math.max(1, Number(match[1]))) : 1,
        expected_unit_price: null,
        status: { label: '요청 접수' },
      });
    }
  }
  return { ...item, items };
}

// 아직 신청할 수 있는 방문이 위, 마감이 지났거나 방문일이 지난 내역이 아래다.
function orderedHistory(groups, today, visitList) {
  const dayOf = (item) => String(item.visit_date || '').slice(0, 10);
  const closedOf = (item) => (dayOf(item) && dayOf(item) < today) || deadlineClosed(item, visitList);
  const upcoming = groups.filter((item) => !closedOf(item));
  const past = groups.filter((item) => closedOf(item));
  upcoming.sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  past.sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
  return [...upcoming, ...past];
}

function historyRows(groups, item) {
  const { active } = splitVisitRows(visitWithLocalExtra(groups, item));
  // 별도 물품은 카탈로그 물건 아래에 둔다.
  return [...active].sort(
    (a, b) => Number(isExtraHistoryItem(a)) - Number(isExtraHistoryItem(b)),
  );
}

// 저장 실패 뒤 내 주문에서 찾을 줄. 보내기 직전 장바구니로 만든다.
// 실서버 내 주문 품목에는 product_id 가 없어 상품 이름(product_name)으로도 맞춘다.
function orderKeys(lines, extraName) {
  return [
    ...lines.map((line) => ({ productId: line.product.product_id, name: line.product.product_name })),
    ...(extraName ? [{ productId: null, name: extraName }] : []),
  ];
}

// 같은 방문에 보낸 줄이 모두 있으면 저장된 것으로 본다. 취소된 줄은 세지 않는다.
function findSavedOrder(data, visitId, keys) {
  const group = (data?.visits ?? data?.requests ?? []).find((item) => item.visit_id === visitId);
  if (!group || !keys.length) return null;
  const rows = (group.items || []).filter((row) => !isCancelledHistoryItem(row));
  const has = (key) => rows.some((row) => (
    (key.productId && row.product_id === key.productId)
    || (key.name && (row.product_name === key.name || row.requested_name === key.name))
  ));
  return keys.every(has) ? group : null;
}

function historyBadgeKind(row, past) {
  if (row?.soldOut || isSoldOutHistoryItem(row)) return 'soldout';
  if (row?.cancelled || isCancelledHistoryItem(row)) return 'cancel';
  if (past) return 'past';
  return 'open';
}

function visitCardData(requests, item) {
  const source = visitWithLocalExtra(requests, item);
  const { soldOut } = splitVisitRows(source);
  const summary = visitSummary(source);
  return {
    rows: [...historyRows(requests, item), ...soldOut],
    summary,
    totalAmount: item?.expected_total?.amount ?? summary.total,
  };
}

function historyCards(requests, visits) {
  return visits.flatMap((item) => {
    const data = visitCardData(requests, item);
    return splitVisitParts(data.rows, HISTORY_CARD_LINES).map((part) => ({
      item,
      summary: data.summary,
      totalAmount: data.totalAmount,
      rows: part.rows,
      part: part.part,
      parts: part.parts,
    }));
  });
}

function historyDeadlineLine(item, visitList) {
  const known = (visitList || []).find((visit) => visit.visit_id && visit.visit_id === item?.visit_id) || item;
  const raw = known?.order_deadline_at ? String(known.order_deadline_at).slice(0, 10) : '';
  const label = raw ? dateWithWeekday(raw) : '';
  return label ? `${label} 신청 마감 · 받는 날 마트에서 결제` : '받는 날 마트에서 결제';
}

// 왜: 가운데 칸이 규격만 있어 신라면처럼 규격 없는 물건이 빈칸이었다. 규격 · 수량을 함께 보여 준다(PM-017 11/02)
function historyQtyLabel(row) {
  const spec = row.unit || historyUnitLabel(row);
  const qty = `${Number(row.quantity) || 0}개`;
  return spec ? `${spec} · ${qty}` : qty;
}

function HistoryVisitCard({ card, today, visitList, onFocus }) {
  const item = card.item;
  const day = String(item.visit_date || '').slice(0, 10);
  const past = (Boolean(day) && day < today) || deadlineClosed(item, visitList);
  const key = item.visit_id || day;
  const rows = card.rows;
  const last = card.part === card.parts;
  // 왜: 품절 = 그 물건 요청 취소(기존 기준)
  const soldNote = card.summary.soldOutKinds ? ` · 품절 ${card.summary.soldOutKinds}가지 요청 취소` : '';
  const title = `${dateWithWeekday(item.visit_date)} 방문`;
  // 왜: 외 n·상세 안내 문구 대신 쪽 넘김(PackedRows)으로 방문 카드를 나눈다
  return (
    <button type="button" className="market-record-visit" onClick={() => onFocus(key)}>
      <AccessibleText as="span" className="market-record-when">
        {card.parts > 1 ? `${title} (${card.part}/${card.parts})` : title}
      </AccessibleText>
      <AccessibleText as="span" className="market-record-sub">
        {past ? '지난 방문' : historyDeadlineLine(item, visitList)}
      </AccessibleText>
      <span className="market-record-rule" aria-hidden="true" />
      {rows.length === 0 ? (
        <AccessibleText as="span" className="market-record-empty">모두 취소됨</AccessibleText>
      ) : (
        rows.map((row) => (
          <span className="market-record-line" key={row.key || row.item_id}>
            <AccessibleText as="span" className="market-record-name">{historyItemName(row)}</AccessibleText>
            <AccessibleText as="span" className="market-record-unit">{historyQtyLabel(row)}</AccessibleText>
            <AccessibleText as="span" className={`market-record-badge is-${historyBadgeKind(row, past)}`}>
              {row.soldOut ? '품절' : (row.status?.label || '요청 접수')}
            </AccessibleText>
          </span>
        ))
      )}
      <AccessibleText as="span" className="market-record-total">
        {last ? `총 예상금액  ${formatWon(card.totalAmount)}${soldNote}` : '다음 쪽에 이어져요'}
      </AccessibleText>
    </button>
  );
}

function HistoryPanel({
  requests, today, visitList, failed, error, busyKeys, locked,
  focus, listPage, detailPage, onFocus, onBack, onListPage, onDetailPage, onChange, onRemove, onClose,
}) {
  const visits = orderedHistory(requests, today, visitList);
  const cards = historyCards(requests, visits);
  const focused = visits.find((item) => (item.visit_id || String(item.visit_date || '').slice(0, 10)) === focus) || null;
  const [listPages, setListPages] = useState(1);
  const onListLayout = useCallback((layout) => {
    const pages = Math.max(1, layout.pages || 1);
    setListPages(pages);
    if (listPage >= pages) onListPage(pages - 1);
  }, [listPage, onListPage]);
  const safeListPage = Math.min(Math.max(0, listPage), listPages - 1);
  return (
    <div className="market-order-layer">
      {/* D-06 신청내역. Figma 2347:38345. 방문마다 물건과 상태를 펼쳐 보여 준다. */}
      {/* 왜: 26-ai-keyword-bar 3번(11/03) — D-06은 듣고, 말하면 칩만 펼친다 */}
      <div
        className="market-record-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-record-title"
        data-voice-allowed
        inert={locked ? '' : undefined}
      >
        <AccessibleText id="market-record-title" className="market-record-title">내 공동구매 신청내역</AccessibleText>
        {focused ? (
          <div className="market-record-detail">
            <HistoryDetail
              item={focused}
              requests={requests}
              today={today}
              visitList={visitList}
              page={detailPage}
              busyKeys={busyKeys}
              error={error}
              onPage={onDetailPage}
              onBack={onBack}
              onChange={onChange}
              onRemove={onRemove}
            />
          </div>
        ) : (
          <>
            {visits.length ? (
              <PackedRows
                items={cards}
                maxPerPage={HISTORY_PAGE_SIZE}
                gap={HISTORY_LIST_GAP}
                reserveWhenPaged={HISTORY_PAGER_RESERVE}
                page={safeListPage}
                className="market-record-list"
                onLayout={onListLayout}
                renderRow={(card) => (
                  <HistoryVisitCard
                    card={card}
                    today={today}
                    visitList={visitList}
                    onFocus={onFocus}
                  />
                )}
              />
            ) : (
              <div className="market-record-list">
                {!failed && requests.length === 0 ? <AccessibleText className="market-record-empty">아직 신청한 공동구매가 없어요</AccessibleText> : null}
                {failed ? <AccessibleText className="market-record-error">{error || '신청 내역을 불러오지 못했어요.'}</AccessibleText> : null}
                {!failed && error ? <AccessibleText className="market-record-error">{error}</AccessibleText> : null}
              </div>
            )}
            {/* 왜: 공지 큰 버튼이 아니라 장바구니와 같은 쪽 넘김을 쓴다 */}
            <div className="market-record-list-pager">
              <CartPager page={safeListPage} count={listPages} onPage={onListPage} />
            </div>
            <HelpPress className="market-record-close" label="닫기" onActivate={onClose} />
          </>
        )}
      </div>
    </div>
  );
}

function HistoryDetail({ item, requests, today, visitList, page, busyKeys, error, onPage, onBack, onChange, onRemove }) {
  // 왜: 마감 전에도 준비 완료·마트 전달 줄은 서버가 거절하므로, 그 줄만 −/+·X 를 뺀다.
  const visitLocked = isHistoryVisitLocked(item, visitList, today);
  const source = visitWithLocalExtra(requests, item);
  const active = historyRows(requests, item);
  const { soldOut } = splitVisitRows(source);
  const shown = [...active, ...soldOut];
  const view = pageWindow(shown, page, RECORD_DETAIL_PAGE_SIZE);
  const summary = visitSummary(source);
  // 왜: 합계는 줄마다 더한 값이 아니라 서버가 준 expected_total 을 그대로 보여 준다.
  const totalAmount = item?.expected_total?.amount ?? summary.total;
  return (
    <>
      <AccessibleText className="market-cart-edit">
        {visitLocked ? '지난 방문은 고칠 수 없어요' : (editUntilText(item, visitList) || `${dateWithWeekday(item.visit_date)} 방문`)}
      </AccessibleText>
      {shown.length === 0 ? (
        <div className="market-cart-empty">
          <AccessibleText className="market-cart-empty-title">신청한 물건이 없어요</AccessibleText>
          <HelpPress className="market-cart-empty-go" label="목록으로" onActivate={onBack} />
        </div>
      ) : (
        <>
          <div className="market-cart-list">
            {view.items.map((row) => {
              // 왜(FE-F51 11/02): 마감이 지나도 서버가 준 품목 상태(준비 완료·마트 전달 등)를 그대로 보여 준다.
              //      예전에는 마감 뒤 모든 줄을 「마트 요청」으로 덮어서, 마트가 준비 완료로 바꿔도 주민 화면에 안 보였다.
              return (
              <MarketLineCard
                key={row.key}
                name={historyItemName(row)}
                unit={row.unit || ''}
                unitPrice={row.expected_unit_price}
                quantity={Number(row.quantity) || 0}
                statusLabel={row.soldOut ? '품절' : (row.status?.label || (visitLocked ? '마트 전달' : ''))}
                editable={!row.soldOut}
                locked={isHistoryLineLocked(row, visitLocked, source.items)}
                soldOut={Boolean(row.soldOut)}
                cancelled={Boolean(row.cancelled)}
                extra={MARKET_EXTRA_ON && isExtraHistoryItem(row)}
                busy={busyKeys.has(row.key)}
                onChange={(next) => onChange(row, next)}
                onRemove={() => onRemove(row)}
              />
              );
            })}
          </div>
          <div className="market-record-pager">
            <CartPager page={view.page} count={view.count} onPage={onPage} />
          </div>
          <AccessibleText className="market-cart-edit">{`물건 ${summary.kinds}가지 · 총 ${summary.count}개 / 총 예상금액 ${formatWon(totalAmount)}`}</AccessibleText>
          {summary.soldOutKinds ? (
            <AccessibleText className="market-cart-edit">{`품절 ${summary.soldOutKinds}가지는 요청이 취소돼 금액에서 뺐어요`}</AccessibleText>
          ) : null}
          <AccessibleText className="market-cart-edit">가격은 조금 달라질 수 있어요</AccessibleText>
          {/* 왜: 상세에는 오류 자리가 없어, 서버가 거절해도 숫자가 도로 올라온 이유만 안 보였다. */}
          {error ? <AccessibleText className="market-record-error">{error}</AccessibleText> : null}
          <div className="market-cart-actions">
            <HelpPress className="market-cart-back" label="목록으로" onActivate={onBack} />
          </div>
        </>
      )}
    </>
  );
}

function HistoryStepper({ value, disabled, onChange }) {
  const down = usePressFeedback(() => onChange(value - 1), { enabled: !disabled && value > 0 });
  const up = usePressFeedback(() => onChange(value + 1), { enabled: !disabled && value < 20 });
  return (
    <div className="market-history-stepper">
      <button
        type="button"
        className={`market-step market-step--mini${down.pressed ? ' is-pressed' : ''}`}
        aria-label="수량 줄이기"
        disabled={disabled || value <= 0}
        {...down.handlers}
      >
        <span>-</span>
      </button>
      <span className="market-history-count">{String(value)}</span>
      <button
        type="button"
        className={`market-step market-step--mini${up.pressed ? ' is-pressed' : ''}`}
        aria-label="수량 늘리기"
        disabled={disabled || value >= 20}
        {...up.handlers}
      >
        <span>+</span>
      </button>
    </div>
  );
}

function HistoryTrash({ disabled, onRemove }) {
  const press = usePressFeedback(onRemove, { enabled: !disabled });
  return (
    <button
      type="button"
      className={`market-step market-step--mini${press.pressed ? ' is-pressed' : ''}`}
      aria-label="품목 빼기"
      disabled={disabled}
      {...press.handlers}
    >
      <span>X</span>
    </button>
  );
}

function kstWeek(date) {
  // 요일만 남긴다. '목요일'이면 '목'.
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' }).format(date).replace('요일', '');
}

function dayPhrase(value) {
  const matched = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!matched) return '';
  // 날짜만 있는 값은 한국 정오로 잡아 하루가 밀리지 않게 한다.
  const date = new Date(`${matched[1]}-${matched[2]}-${matched[3]}T12:00:00+09:00`);
  return `${Number(matched[2])}월 ${Number(matched[3])}일 (${kstWeek(date)})`;
}

function hourPhrase(hour) {
  const n = hour % 12 === 0 ? 12 : hour % 12;
  if (hour < 12) return `오전 ${n}시`;
  if (hour < 18) return `오후 ${n}시`;
  return `저녁 ${n}시`;
}

function editUntilText(item, visitList) {
  // 고칠 수 있는 방문은 마감 시각만 머리 아래에 적는다.
  const known = (visitList || []).find((visit) => visit.visit_id && visit.visit_id === item?.visit_id) || item;
  if (!known?.order_deadline_at) return '';
  const due = new Date(known.order_deadline_at);
  if (Number.isNaN(due.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    hour: 'numeric',
    hourCycle: 'h23',
    day: 'numeric',
  }).formatToParts(due);
  const num = (type) => Number(parts.find((part) => part.type === type)?.value);
  return `${num('day')}일 (${kstWeek(due)}) ${hourPhrase(num('hour'))}까지 고칠 수 있어요`;
}

// 왜: 후보 팝업은 스크롤 없이 한 쪽에 4줄만 보여 준다.
const CANCEL_PICK_PAGE_SIZE = 4;

function CancelPickModal({ rows, page, busy, onPage, onPick, onClose }) {
  const view = pageWindow(rows, page, CANCEL_PICK_PAGE_SIZE);
  return (
    <div className="market-order-layer">
      {/* 왜: 번호를 말해야 하므로 이 팝업이 떠 있어도 마이크는 계속 듣는다.
          자리는 D-04 신청 확인 카드와 같다. 목록은 4줄이 안 되어도 높이를 유지해 쪽 이동·닫기가 움직이지 않는다. */}
      <div
        className="market-cancel-pick-card"
        data-voice-allowed
        data-geometry-lock
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-cancel-pick-title"
      >
        <AccessibleText id="market-cancel-pick-title" className="market-cancel-pick-title">어느 물건을 취소할까요?</AccessibleText>
        <AccessibleText className="market-cancel-pick-guide">번호를 말하거나 눌러 주세요</AccessibleText>
        <div className="market-cancel-pick-list">
          {view.items.map((row) => (
            <button
              key={`${row.no}-${row.visitId}-${row.itemIds.join(',')}`}
              type="button"
              className="market-cancel-pick-row"
              disabled={busy}
              onClick={() => onPick(row.no)}
            >
              <span className="market-cancel-pick-no">{row.no}</span>
              <span className="market-cancel-pick-copy">
                <AccessibleText as="span" className="market-cancel-pick-visit">{row.visitLabel}</AccessibleText>
                <AccessibleText as="span" className="market-cancel-pick-item">{row.itemLabel}</AccessibleText>
              </span>
              <AccessibleText as="span" className="market-cancel-pick-amount">{row.amountLabel}</AccessibleText>
            </button>
          ))}
        </div>
        {/* 왜: 한 쪽뿐이면 CartPager는 안 그린다. 56px 자리는 비워 두어 [닫기]가 여러 쪽일 때와 같은 자리에 있게 한다. */}
        <div className="market-cancel-pick-pager">
          <CartPager page={view.page} count={view.count} onPage={onPage} />
        </div>
        <div className="market-cancel-pick-actions">
          <HelpPress className="notice-ghost market-cancel-pick-close" label="닫기" disabled={busy} onActivate={onClose} />
        </div>
      </div>
    </div>
  );
}

function CartPager({ page, count, onPage }) {
  // 한 쪽에 다 들어가면 쪽 넘김을 그리지 않는다. 0쪽 표시를 막는다.
  if (count < 2) return null;
  return (
    <div className="market-cart-pager">
      <button type="button" className="market-cart-page" disabled={page <= 0} onClick={() => onPage(page - 1)}>이전</button>
      <span className="market-cart-page-now">{`${page + 1} / ${count}쪽`}</span>
      <button type="button" className="market-cart-page" disabled={page >= count - 1} onClick={() => onPage(page + 1)}>다음</button>
    </div>
  );
}

function visitGuideText(visit) {
  // 방문 일정이 없으면 안내 줄을 비운다. 마감이 없으면 마감 문구를 빼다.
  if (!visit?.visit_date) return '';
  const visitDay = dayPhrase(visit.visit_date);
  if (!visitDay) return '';
  if (!visit.order_deadline_at) return `${visitDay} 방문`;
  const due = new Date(visit.order_deadline_at);
  if (Number.isNaN(due.getTime())) return `${visitDay} 방문`;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    hour: 'numeric',
    hourCycle: 'h23',
    day: 'numeric',
  }).formatToParts(due);
  const num = (type) => Number(parts.find((part) => part.type === type)?.value);
  return `${visitDay} 방문 · 마감 ${num('day')}일 (${kstWeek(due)}) ${hourPhrase(num('hour'))}`;
}

function pickedSummary(lines) {
  if (!lines.length) return '고른 물건이 없어요.';
  // 이름은 카탈로그 제목(단위 포함)이고 뒤에는 수량만 붙인다.
  return lines.map((line) => `${catalogTitle(line.product)} ${line.quantity}`).join(' · ');
}

/** 노란 칸 글자. 담는 줄과 같은 목록에서 앞 두 개만 적는다. */
function reorderYellowText(plan) {
  const names = (plan?.lines || []).slice(0, 2).map((line) => line.name);
  if (!names.length) return '';
  const rest = plan.lines.length - names.length;
  // 왜: 글자에 보인 물건과 담기는 물건이 같은 목록이어야 한다(29번 2)
  return `지난번과 같아요 · ${names.join(' · ')}${rest > 0 ? ` 외 ${rest}가지` : ''}`;
}

/** 장바구니에 붙는 재주문 질문 한 줄. */
function reorderLine(note) {
  const missing = Number(note?.missing) || 0;
  if (missing > 0) return `지난번 물건 중 ${missing}가지는 이번에 없어요 · 이대로 신청할까요?`;
  return '지난번 물건을 담았어요 · 이대로 신청할까요?';
}

function CategoryTile({ item, onPick, empty }) {
  const { pressed, handlers } = usePressFeedback(() => onPick(item.key));
  return (
    <button type="button" className={`market-pick-cat${pressed ? ' is-pressed' : ''}`} {...handlers}>
      <span className="market-pick-cat-name">{item.label}</span>
      {/* 눌러 보기 전에 없음을 알린다. 칸은 남겨 음성으로 분류를 말해도 같은 안내가 나오게 한다. */}
      {empty ? <span className="market-pick-cat-empty">이번엔 없어요</span> : null}
      <span className="market-pick-cat-sample">{item.sample}</span>
    </button>
  );
}

function categoryPhrase(label) {
  // 「그 밖에」만 조사를 붙여 「그 밖의 물건」이 되게 한다.
  return label === '그 밖에' ? '그 밖의' : label;
}

function QtyStepper({ value, onChange, className = '' }) {
  return (
    <div className={`market-stepper${className ? ` ${className}` : ''}${className && value <= 0 ? ' is-zero' : ''}`} data-geometry-lock>
      <HelpPress className="market-step" label="-" onActivate={() => onChange(Math.max(0, value - 1))} />
      <AccessibleText as="span" className="market-qty">{String(value)}</AccessibleText>
      <HelpPress className="market-step" label="+" onActivate={() => onChange(Math.min(20, value + 1))} />
    </div>
  );
}

export default function MarketHomeScreen({ mode, extraOverlay = null, fontSizeMode, onToggleFontSize }) {
  const [products, setProducts] = useState([]);
  // 처음엔 상품이 빈 배열이라, 불러오는 중과 상품 없음을 가른다.
  const [loaded, setLoaded] = useState(false);
  const [visit, setVisit] = useState(null);
  // 신청내역의 마감 시각을 방문 번호로 찾기 위해 일정 목록을 같이 둔다.
  const [visitList, setVisitList] = useState([]);
  const [cart, setCart] = useState(readMarketCart);
  const [requests, setRequests] = useState([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // setState 는 비동기라 연타가 busy 보다 먼저 들어온다. 본인 확인과 같이 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  // 주문이 저장된 뒤 서버 장바구니를 비우는 동안에는 수량을 받지 않는다.
  const freshHoldRef = useRef(false);
  const reorderBusyRef = useRef(false);
  const [reorderBusy, setReorderBusy] = useState(false);
  const qtyChainRef = useRef({});
  // 왜: 같은 상품의 저장이 아직 안 끝났는지 세어, 기준 수량을 중간 값으로 바꾸지 않는다.
  const qtyInflightRef = useRef({});
  // 왜(ISSUE-017): 마지막으로 확실히 저장된 수량. 실패하면 누른 순간 값이 아니라 이 값으로 돌아간다.
  const savedQtyRef = useRef({});
  // 왜: 저장됐는지 모르는 상품은 다음 저장(POST)을 보내지 않는다. 같은 물건이 두 줄이 될 수 있다.
  const unsureRef = useRef(new Set());
  // 왜: 비동기 실패 처리에서는 state 가 아직 안 바뀌어 있어, 팝업이 열렸는지를 ref 로 본다.
  const cartSaveFailRef = useRef(null);
  const qtyNoticeRef = useRef(null);
  const alignFlightRef = useRef(null);
  // 수량 반영이 거절되면 장바구니·확인으로 넘어가지 않는다.
  const qtyErrorRef = useRef('');
  const [error, setError] = useState('');
  useSpokenError(error);
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다. 주문 확정용이라 수량 팝업과 섞지 않는다.
  const [saveFail, setSaveFail] = useState(null);
  // 왜: 수량 저장이 닿았는지 모를 때 쓰는 팝업. 주문 확정 팝업(saveFail)과 따로 둔다.
  const [cartSaveFail, setCartSaveFail] = useState(null);
  // 왜: 서버가 거절한 단순 실패 안내. 저장 여부 모름 팝업이 열려 있으면 열지 않는다.
  const [qtyNotice, setQtyNotice] = useState(null);
  // 다시 보낼 때 같은 cart_id 와 보내기 직전 줄을 그대로 쓴다.
  const pendingRef = useRef(null);
  const [memoDraft, setMemoDraft] = useState(() => {
    const saved = readMarketCart();
    return saved.memo || saved.memoName || '';
  });
  const [page, setPage] = useState(0);
  const [dropTarget, setDropTarget] = useState(null);
  // 왜: 수량 저장 잠금을 화면 전체에 걸면 다른 품목과 「뺄게요」까지 같이 눌리지 않는다.
  const [historyBusyKeys, setHistoryBusyKeys] = useState(() => new Set());
  const [dropBusy, setDropBusy] = useState(false);
  const dropBusyRef = useRef(false);
  const historyBusyRef = useRef(new Set());
  const historySaveChain = useRef(Promise.resolve());
  const [cartPage, setCartPage] = useState(0);
  const [confirmPage, setConfirmPage] = useState(0);
  const [cartRemove, setCartRemove] = useState(null);
  // 신청내역은 방문 목록과 그 방문의 상세를 같은 팝업에서 가른다.
  const [historyFocus, setHistoryFocus] = useState(null);
  const [historyPage, setHistoryPage] = useState(0);
  // 왜: 목록 쪽과 상세 쪽을 섞지 않는다. 상세에서 목록으로 돌아오면 보던 목록 쪽을 유지한다
  const [historyListPage, setHistoryListPage] = useState(0);
  // AI가 "이 주문을 정말 취소할까요?"라고 하면 검증된 방문·품목 ID로 연다.
  const [aiCancel, setAiCancel] = useState(null);
  const [aiCancelBusy, setAiCancelBusy] = useState(false);
  // 취소 후보가 여러 개일 때의 번호 목록. null 이면 팝업을 열지 않는다.
  const [cancelPick, setCancelPick] = useState(null);
  const [cancelPickPage, setCancelPickPage] = useState(0);
  const [cancelPickBusy, setCancelPickBusy] = useState(false);
  const cancelPickLockRef = useRef(false);
  // 왜: 후보 줄을 누른 차례가 목록·확인·닫기 없이 끝나면 잠금을 풀기 위해 그 차례만 표시해 둔다.
  const cancelPickWaitRef = useRef(null);
  // 왜: 터치·음성이 겹쳐도 「네, 취소할래요」가 한 번만 나가게 잠근다
  const aiCancelLockRef = useRef(false);
  // 왜: 목록을 아직 못 읽었을 때 AI 취소 detail을 잠깐 들고 있는다
  const pendingCancelRef = useRef(null);
  const [historyReady, setHistoryReady] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [serverReceipt, setServerReceipt] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  // 방문일이 지난 신청내역만 접어 둔다. 햄버거를 누르면 그 방문 품목이 아래에 나온다.
  const [openPastVisits, setOpenPastVisits] = useState({});

  const screen = SCREENS[mode] || 'D-01';
  const member = isMember();

  useEffect(() => {
    // 왜: 화면마다 MarketHomeScreen 이 새로 생기고, 개발 모드는 붙였다 떼었다를 한 번 더 한다.
    //     「장바구니가 아닌 공동구매 화면에 들어옴」 = 장바구니를 떠났다는 뜻이고, 두 번 해도 결과가 같다
    if (mode === 'cart') return;
    const saved = readMarketCart();
    if (!saved.reorderNote) return;
    const next = { ...saved, reorderNote: null };
    saveMarketCart(next);
    setCart((cur) => ({ ...cur, reorderNote: null }));
  }, [mode]);

  useEffect(() => {
    // 장바구니·신청 확인·신청내역만 취소 때 공동구매 비회원으로 돌아간다.
    if (!member && mode !== 'catalog') {
      const marketGate = mode === 'cart' || mode === 'confirm' || mode === 'history';
      goIfMember(screen, marketGate ? { entry: 'market' } : undefined);
    }
  }, [member, mode, screen]);

  useEffect(() => {
    // 이미 장바구니·신청내역인 채로 AI가 다시 열면 저장 없이 목록만 다시 읽는다.
    const onRefresh = () => setReloadKey((key) => key + 1);
    window.addEventListener('kiosk-market-refresh', onRefresh);
    return () => window.removeEventListener('kiosk-market-refresh', onRefresh);
  }, []);

  useEffect(() => {
    // 왜: 신청내역을 새로 불러오면 목록은 1쪽부터 다시 본다
    if (mode === 'history') setHistoryListPage(0);
  }, [mode, reloadKey]);

  const unlockAiCancel = useCallback(() => {
    aiCancelLockRef.current = false;
    setAiCancelBusy(false);
  }, []);

  const failAiCancel = useCallback((message) => {
    pendingCancelRef.current = null;
    clearAiHandoff();
    setAiCancel(null);
    unlockAiCancel();
    // 왜: 잘못된 대상을 성공처럼 보여 주지 않고, 주민에게 다시 고르라고 알린다
    setError(message || '신청 내용이 바뀌었어요. 다시 확인해 주세요.');
  }, [unlockAiCancel]);

  const openResolvedCancel = useCallback((detail, groups) => {
    const resolved = resolveMarketCancelTarget(detail, groups);
    if (!resolved.ok) return resolved;
    const visitLabel = detail?.visit || (toKoreanDate(resolved.visitDate)
      ? `${toKoreanDate(resolved.visitDate)} 방문`
      : '');
    setAiCancel({
      marketRequestId: resolved.marketRequestId,
      visitId: resolved.visitId,
      visitDate: resolved.visitDate,
      itemIds: resolved.itemIds,
      productName: resolved.productName,
      visit: visitLabel,
      item: resolved.displayItem || detail?.item || resolved.productName,
      amountLabel: detail?.amountLabel || (
        resolved.expectedAmount == null
          ? ''
          : `총 예상금액 ${Number(resolved.expectedAmount).toLocaleString('ko-KR')}원`
      ),
      expectedAmount: resolved.expectedAmount,
    });
    unlockAiCancel();
    pendingCancelRef.current = null;
    return resolved;
  }, [unlockAiCancel]);

  const tryOpenAiCancel = useCallback((detail, groups, { allowRetry = true } = {}) => {
    if (!detail) return;
    const resolved = openResolvedCancel(detail, groups);
    if (resolved?.ok) return;
    if (allowRetry) {
      // 왜: 목록이 잠깐 비었을 수 있어 한 번만 다시 읽고 확인한다
      pendingCancelRef.current = { detail, retried: true };
      setHistoryLoading(true);
      setReloadKey((key) => key + 1);
      return;
    }
    failAiCancel('신청 내용이 바뀌었어요. 다시 확인해 주세요.');
  }, [failAiCancel, openResolvedCancel]);

  useEffect(() => {
    if (mode !== 'history') {
      setHistoryReady(false);
      pendingCancelRef.current = null;
      return undefined;
    }
    const show = (detail) => {
      if (!detail) return;
      setError('');
      if (!historyReady) {
        pendingCancelRef.current = { detail, retried: false };
        return;
      }
      tryOpenAiCancel(detail, requests, { allowRetry: true });
    };
    const saved = readAiHandoff();
    if (saved?.load === 'marketCancel') show(saved);
    const offOpen = on(MARKET_CANCEL, (event) => show(event.detail));
    const offClose = on(MARKET_CANCEL_CLOSE, () => {
      pendingCancelRef.current = null;
      setAiCancel(null);
      unlockAiCancel();
    });
    return () => {
      offOpen();
      offClose();
    };
  }, [mode, historyReady, requests, tryOpenAiCancel, unlockAiCancel]);

  useEffect(() => {
    // 왜: 확인 팝업이 열리면 번호 목록과 겹치지 않게 닫는다.
    if (aiCancel) setCancelPick(null);
  }, [aiCancel]);

  useEffect(() => {
    // 비회원이거나 신청내역을 떠나면 번호 목록만 숨긴다. 아직 안 연 D-06이 읽도록 저장값은 둔다.
    if (mode !== 'history' || !member) {
      setCancelPick(null);
      return undefined;
    }
    const openPick = (list) => {
      if (!Array.isArray(list) || !list.length) {
        setCancelPick(null);
        return;
      }
      cancelPickLockRef.current = false;
      setCancelPickBusy(false);
      setCancelPickPage(0);
      setCancelPick(list);
    };
    const saved = readAiHandoff();
    if (saved?.load === 'marketCancelPick') openPick(saved.candidates);
    const offOpen = on(MARKET_CANCEL_PICK, (event) => openPick(event.detail));
    const offClose = on(MARKET_CANCEL_PICK_CLOSE, () => {
      cancelPickLockRef.current = false;
      setCancelPickBusy(false);
      setCancelPick(null);
    });
    return () => {
      offOpen();
      offClose();
    };
  }, [mode, member]);

  useEffect(() => {
    // 왜: 줄을 누른 뒤 AI 답이 실패하거나 시간을 넘기면 줄과 [닫기]를 다시 누를 수 있게 한다.
    const markAnswer = () => {
      if (cancelPickWaitRef.current) cancelPickWaitRef.current.got = true;
    };
    const offPick = on(MARKET_CANCEL_PICK, markAnswer);
    const offPickClose = on(MARKET_CANCEL_PICK_CLOSE, markAnswer);
    const offCancel = on(MARKET_CANCEL, markAnswer);
    const offBusy = on(BUSY, (event) => {
      const wait = cancelPickWaitRef.current;
      if (!wait) return;
      if (event.detail?.busy) {
        wait.saw = true;
        return;
      }
      // 이번 「N번」 차례가 시작하기 전의 잠금 해제는 지나간다.
      if (!wait.saw) return;
      cancelPickWaitRef.current = null;
      if (wait.got) return;
      cancelPickLockRef.current = false;
      setCancelPickBusy(false);
    });
    return () => {
      offPick();
      offPickClose();
      offCancel();
      offBusy();
    };
  }, []);

  // AI가 이미 넣은 주문이면 장바구니에 남은 값이 아니라 내 주문에서 그 번호를 찾는다.
  useEffect(() => {
    if (mode !== 'done') return undefined;
    const handoff = readAiHandoff();
    if (handoff?.load !== 'marketOrdered' || !handoff.id) return undefined;
    let alive = true;
    getMyMarketRequests({ limit: 20 })
      .then((data) => {
        if (!alive) return;
        const visit = (data?.visits || []).find((group) => (
          group.market_request_id === handoff.id
          || (group.items || []).some((item) => item.market_request_id === handoff.id)
        ));
        if (!visit) {
          goToScreen('D-06');
          return;
        }
        clearAiHandoff();
        const items = visit.items || [];
        setServerReceipt({
          count: items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
          extra: MARKET_EXTRA_ON && items.some((item) => item.expected_unit_price == null),
          amount: visit.expected_total?.amount ?? 0,
          visitDate: visit.visit_date,
        });
      })
      .catch((err) => {
        if (!alive || isSessionEnded(err)) return;
        if (needsIdentity(err)) reopenIdentity('D-05');
        else goToScreen('D-06');
      });
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    // 노란 칸의 지난 신청은 신청내역 화면이 아닐 때도 같은 API로 읽는다.
    if (!isMember() || mode === 'history') return undefined;
    let alive = true;
    getMyMarketRequests()
      .then((data) => {
        if (!alive) return;
        setRequests(data?.visits ?? data?.requests ?? []);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    // [뒤로]가 분류만 지웠으면 이 화면은 그대로 두고 분류 칸으로 돌아간다.
    const onPickBack = () => {
      setPage(0);
      setCart(readMarketCart());
    };
    window.addEventListener('kiosk-market-pick-back', onPickBack);
    return () => window.removeEventListener('kiosk-market-pick-back', onPickBack);
  }, []);

  const updateCart = (patch) => {
    const next = { ...readMarketCart(), ...patch };
    setCart(next);
    saveMarketCart(next);
    return next;
  };

  useEffect(() => {
    // 음성 주문은 완료 화면만 연다. 터치 주문과 같이 고른 물건을 지우고, 다음 화면이 서버 줄을 다시 담지 않게 한다.
    if (mode !== 'done') return;
    const saved = readMarketCart();
    if (saved.orderedFresh) return;
    const next = cartAfterOrder(saved, saved.receipt || null);
    setCart(next);
    saveMarketCart(next);
  }, [mode]);

  useEffect(() => {
    let alive = true;
    const startFresh = Boolean(readMarketCart().orderedFresh);
    freshHoldRef.current = startFresh;
    setLoaded(false);
    ensureSession()
      .then(() => getMarketVisits({ limit: 5 }))
      .then(async (data) => {
        if (!alive) return;
        const visits = data?.visits ?? [];
        // 마감이 지난 방문은 건너뛰고, 아직 신청할 수 있는 다음 방문에 담는다.
        const open = visits.find((item) => {
          const deadline = item?.order_deadline_at ? new Date(item.order_deadline_at) : null;
          return deadline && !Number.isNaN(deadline.getTime()) && Date.now() < deadline.getTime();
        }) ?? visits.find((item) => item.status?.code === 'OPEN') ?? visits[0] ?? null;
        // 상품은 방문 일정에 없다. 항상 상품 목록 API에서 받는다.
        const catalog = await getMarketProducts({ limit: 50 });
        if (!alive) return;
        const all = catalog?.products ?? [];
        setVisit(open);
        setVisitList(visits);
        setProducts(all);
        if (!startFresh) setLoaded(true);
        let base = open?.visit_id ? withVisit(readMarketCart(), open.visit_id) : readMarketCart();
        // 왜: 주문 뒤에도 서버 장바구니에 줄이 남아 있으면, 상품 화면이 그 수량을 다시 그린다.
        if (startFresh) {
          const visitId = base.visitId || open?.visit_id;
          if (isMember() && visitId) {
            try {
              await clearMarketCart(visitId);
            } catch (err) {
              if (!alive || isSessionEnded(err)) return;
              console.warn('주문 뒤 장바구니를 비우지 못했어요.', err);
            }
          }
          if (!alive) return;
          base = { ...cartAfterOrder(base, base.receipt || null), orderedFresh: false };
          saveMarketCart(base);
          setCart(base);
          // 왜: 주문 뒤 비운 수량이 새 기준이다. 이전 방문 수량을 실패 되돌림에 쓰지 않는다.
          savedQtyRef.current = { ...(base.qtys || {}) };
          unsureRef.current = new Set();
          setLoaded(true);
          setFailed(false);
          freshHoldRef.current = false;
          return;
        }
        if (isMember() && open?.visit_id) {
          try {
            const remote = await getMarketCart(open.visit_id);
            if (!alive) return;
            try {
              // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 안 보이는 예전 줄을 지운다. 실패해도 화면은 연다.
              await dropHiddenCartLines(remote);
            } catch (err) {
              console.warn('숨은 별도 물품 줄을 지우지 못했어요.', err);
            }
            base = applyServerCart(base, remote);
            // 왜: 화면이 다시 생기면 서버 장바구니가 기준이라, 저장 여부 모름 표시는 여기서 새로 시작한다.
            savedQtyRef.current = { ...(base.qtys || {}) };
            const landed = visits.find((item) => item.visit_id && item.visit_id === base.visitId);
            if (landed) setVisit(landed);
            saveMarketCart(base);
          } catch (err) {
            if (!alive || isSessionEnded(err)) return;
            if (needsIdentity(err)) {
              reopenIdentity('D-01');
              return;
            }
          }
        }
        setCart(base);
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => {
      alive = false;
      freshHoldRef.current = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (mode !== 'history') return undefined;
    let alive = true;
    setHistoryLoading(true);
    ensureSession()
      .then(() => getMyMarketRequests())
      .then((data) => {
        if (!alive) return;
        // 실서버는 requests가 아니라 방문일별 visits 로 준다.
        const groups = data?.visits ?? data?.requests ?? [];
        setRequests(groups);
        setFailed(false);
        setHistoryReady(true);
        setHistoryLoading(false);
        const pending = pendingCancelRef.current;
        if (pending?.detail) {
          tryOpenAiCancel(pending.detail, groups, { allowRetry: !pending.retried });
        }
      })
      .catch((err) => {
        if (!alive || isSessionEnded(err)) return;
        setFailed(true);
        setHistoryLoading(false);
        setError(err?.sentences?.[0] || '신청 내역을 불러오지 못했어요.');
      });
    return () => { alive = false; };
  }, [mode, reloadKey, tryOpenAiCancel]);

  useEffect(() => {
    // 노란 칸의 지난 신청은 신청내역 화면이 아닐 때도 같은 API로 읽는다.
    if (!isMember() || mode === 'history') return undefined;
    let alive = true;
    getMyMarketRequests()
      .then((data) => {
        if (!alive) return;
        setRequests(data?.visits ?? data?.requests ?? []);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [mode, reloadKey]);

  useEffect(() => {
    // [뒤로]가 분류만 지웠으면 이 화면은 그대로 두고 분류 칸으로 돌아간다.
    const onPickBack = () => {
      setPage(0);
      setCart(readMarketCart());
    };
    window.addEventListener('kiosk-market-pick-back', onPickBack);
    return () => window.removeEventListener('kiosk-market-pick-back', onPickBack);
  }, []);

  useEffect(() => {
    if (mode !== 'memo') return;
    const saved = readMarketCart();
    setMemoDraft(saved.memo || saved.memoName || '');
  }, [mode]);

  const syncQty = async (productId) => {
    const saved = readMarketCart();
    const visitId = saved.visitId || visit?.visit_id;
    const quantity = Number(saved.qtys?.[productId] || 0);
    const itemId = saved.itemIds?.[productId];
    if (!visitId) return null;
    if (quantity <= 0) {
      if (itemId) await deleteMarketCartItem(itemId);
      const itemIds = { ...(readMarketCart().itemIds || {}) };
      delete itemIds[productId];
      updateCart({ itemIds });
      return 0;
    }
    if (itemId) {
      await patchMarketCartItem(itemId, quantity);
      return quantity;
    }
    const added = await addMarketCartItem({ visitId, productId, quantity });
    const nextId = added?.cart_item_id || added?.item?.cart_item_id;
    updateCart({
      ...(added?.cart_id ? { cartId: added.cart_id } : {}),
      ...(nextId ? { itemIds: { ...(readMarketCart().itemIds || {}), [productId]: nextId } } : {}),
    });
    return quantity;
  };

  const showCartSaveFail = () => {
    // 왜: 이미 떠 있으면 다시 열지 않는다. 여러 상품이 실패해도 팝업은 하나다.
    if (cartSaveFailRef.current) return;
    qtyNoticeRef.current = null;
    setQtyNotice(null);
    const next = { checking: false };
    cartSaveFailRef.current = next;
    setCartSaveFail(next);
  };

  const showQtyNotice = (notice) => {
    // 왜: 저장 여부 모름 팝업이 우선이다. 둘을 동시에 열지 않는다.
    if (cartSaveFailRef.current || qtyNoticeRef.current) return;
    qtyNoticeRef.current = notice;
    setQtyNotice(notice);
  };

  // 왜: [나중에 하기] 뒤에 다시 고르거나 장바구니를 열면, 다시 보내지 않고 서버 수량으로 맞춘다.
  const alignUnsureToServer = () => {
    if (!unsureRef.current.size) return Promise.resolve(true);
    if (alignFlightRef.current) return alignFlightRef.current;
    alignFlightRef.current = (async () => {
      const visitId = readMarketCart().visitId || visit?.visit_id;
      try {
        const remote = await getMarketCart(visitId);
        const applied = applyServerCart(readMarketCart(), remote);
        const qtys = { ...(readMarketCart().qtys || {}) };
        unsureRef.current.forEach((id) => {
          const qty = serverQtyOf(remote, id);
          qtys[id] = qty;
          savedQtyRef.current[id] = qty;
        });
        unsureRef.current = new Set();
        qtyErrorRef.current = '';
        updateCart({
          qtys,
          itemIds: applied.itemIds,
          ...(applied.cartId ? { cartId: applied.cartId } : {}),
          ...(applied.visitId ? { visitId: applied.visitId } : {}),
        });
        return true;
      } catch (err) {
        if (isSessionEnded(err)) return false;
        if (needsIdentity(err)) {
          reopenIdentity('D-01');
          return false;
        }
        qtyErrorRef.current = 'unknown';
        showCartSaveFail();
        return false;
      } finally {
        alignFlightRef.current = null;
      }
    })();
    return alignFlightRef.current;
  };

  const commitQty = (productId, quantity) => {
    const prevQty = Number(readMarketCart().qtys?.[productId] || 0);
    const nextQty = Math.max(0, quantity);
    // 왜(ISSUE-017 원인 3): 저장이 없는 첫 누름의 앞 수량만 기준으로 둔다. 이어 누르는 중간 값은 넣지 않는다.
    if ((qtyInflightRef.current[productId] || 0) === 0 && savedQtyRef.current[productId] == null) {
      savedQtyRef.current[productId] = prevQty;
    }
    updateCart({ qtys: { ...readMarketCart().qtys, [productId]: nextQty } });
    if (!isMember()) return;
    qtyInflightRef.current[productId] = (qtyInflightRef.current[productId] || 0) + 1;
    const prev = qtyChainRef.current[productId] || Promise.resolve();
    qtyChainRef.current[productId] = prev.then(async () => {
      try {
        // 왜: 앞 요청이 서버에 닿았는지 모르는데 새 줄(POST)을 또 보내면 같은 물건이 두 줄 생길 수 있다.
        if (unsureRef.current.has(productId)) return;
        const sent = await syncQty(productId);
        if (typeof sent !== 'number') return;
        savedQtyRef.current[productId] = sent;
        if (!unsureRef.current.size && !cartSaveFailRef.current && !qtyNoticeRef.current) {
          qtyErrorRef.current = '';
        }
      } catch (err) {
        const kind = qtyFailureKind(err);
        if (kind === 'session') return;
        if (kind === 'identity') {
          reopenIdentity('D-01');
          return;
        }
        if (kind === 'ignore') return;
        const shown = Number(readMarketCart().qtys?.[productId] || 0);
        const saved = savedQtyRef.current[productId] ?? 0;
        const stillThisAttempt = shown === nextQty;
        if (kind === 'unknown') {
          unsureRef.current.add(productId);
          qtyErrorRef.current = 'unknown';
          // 왜: 누른 수량을 되돌리지 않는다. 뒤에 줄 선 저장은 건너뛰므로 이 실패에서 팝업을 연다.
          showCartSaveFail();
          return;
        }
        // 왜: 마지막 시도만 화면을 바꾼다. 앞선 실패가 중간 수량으로 되돌리면 서버와 어긋난다.
        if (!stillThisAttempt) return;
        const back = nextQtyAfterFailure('failed', saved, shown);
        updateCart({ qtys: { ...readMarketCart().qtys, [productId]: back } });
        if (qtyErrorRef.current !== 'unknown') qtyErrorRef.current = 'failed';
        showQtyNotice(failedQtyMessage(err));
      } finally {
        qtyInflightRef.current[productId] = Math.max(0, (qtyInflightRef.current[productId] || 1) - 1);
      }
    });
  };

  const setQty = (productId, quantity) => {
    if (freshHoldRef.current) return;
    // 왜: 확인 팝업이 떠 있는 동안 뒤의 [+]·[−]로 수량을 더 보내지 않는다.
    if (cartSaveFailRef.current || qtyNoticeRef.current) return;
    if (unsureRef.current.has(productId)) {
      // 왜(11/05 재시험): 사람이 화면에서 본 수량을 누른 결과(quantity)가 원하는 수량이다.
      //   서버 수량에 「누른 차이」를 더하면 서버 1·화면 0에서 [+] 한 번에 2가 됐다(응답만 실패한 경우).
      const wanted = Math.max(0, quantity);
      alignUnsureToServer().then((ok) => {
        if (!ok || cartSaveFailRef.current) return;
        const server = Number(readMarketCart().qtys?.[productId] || 0);
        // 왜: 서버가 이미 원하는 수량이면 다시 보내지 않는다(같은 요청 반복 방지).
        if (server === wanted) return;
        commitQty(productId, wanted);
      });
      return;
    }
    commitQty(productId, quantity);
  };

  const chooseCategory = (key) => {
    if (freshHoldRef.current) return;
    // 분류를 바꾸면 그 분류의 첫 쪽으로 연다.
    updateCart({ pickCategory: key });
    setPage(0);
  };

  const settleQty = async () => {
    await Promise.all(Object.values(qtyChainRef.current));
    return qtyErrorRef.current;
  };

  const recheckCartQty = async () => {
    const checking = { checking: true };
    cartSaveFailRef.current = checking;
    setCartSaveFail(checking);
    const unsureIds = [...unsureRef.current];
    const screenQty = (id) => Number(readMarketCart().qtys?.[id] || 0);
    const outcome = await recheckSave({
      check: async () => {
        const visitId = readMarketCart().visitId || visit?.visit_id;
        const remote = await getMarketCart(visitId);
        // 왜: 서버 줄 번호(cart_item_id)를 먼저 받아 두면, 다시 보낼 때 새 줄(POST) 대신 수량 바꾸기(PATCH)로 간다.
        const applied = applyServerCart(readMarketCart(), remote);
        updateCart({
          itemIds: applied.itemIds,
          ...(applied.cartId ? { cartId: applied.cartId } : {}),
          ...(applied.visitId ? { visitId: applied.visitId } : {}),
        });
        const found = unsureIds.every((id) => serverQtyOf(remote, id) === screenQty(id));
        return found ? true : null;
      },
      resend: async () => {
        await Promise.all(unsureIds.map((id) => syncQty(id)));
      },
    });
    if (outcome.kind === 'saved' || outcome.kind === 'sent') {
      unsureRef.current = new Set();
      unsureIds.forEach((id) => {
        savedQtyRef.current[id] = screenQty(id);
      });
      qtyErrorRef.current = '';
      cartSaveFailRef.current = null;
      setCartSaveFail(null);
      return;
    }
    if (outcome.kind === 'unknown') {
      const next = { checking: false };
      cartSaveFailRef.current = next;
      setCartSaveFail(next);
      return;
    }
    let server = null;
    try {
      const visitId = readMarketCart().visitId || visit?.visit_id;
      server = await getMarketCart(visitId);
    } catch {
      server = null;
    }
    const qtys = { ...(readMarketCart().qtys || {}) };
    unsureIds.forEach((id) => {
      const qty = server ? serverQtyOf(server, id) : (savedQtyRef.current[id] ?? 0);
      qtys[id] = qty;
      savedQtyRef.current[id] = qty;
    });
    if (server) {
      const applied = applyServerCart(readMarketCart(), server);
      updateCart({
        qtys,
        itemIds: applied.itemIds,
        ...(applied.cartId ? { cartId: applied.cartId } : {}),
      });
    } else {
      updateCart({ qtys });
    }
    unsureRef.current = new Set();
    cartSaveFailRef.current = null;
    setCartSaveFail(null);
    qtyErrorRef.current = 'failed';
    showQtyNotice(failedQtyMessage(outcome.error));
  };

  const closeCartSaveFail = () => {
    // 왜: 모르는 수량을 담긴 것처럼 두면 확인 화면 금액이 서버와 다를 수 있다.
    const qtys = { ...(readMarketCart().qtys || {}) };
    unsureRef.current.forEach((id) => {
      qtys[id] = savedQtyRef.current[id] ?? 0;
    });
    updateCart({ qtys });
    cartSaveFailRef.current = null;
    setCartSaveFail(null);
    // 왜: 팝업을 닫은 뒤 [고른 물건 확인하기]가 저장 오류로 막히지 않게, 조회는 그 버튼에서 다시 한다.
    qtyErrorRef.current = '';
  };

  const closeQtyNotice = () => {
    qtyNoticeRef.current = null;
    setQtyNotice(null);
    if (!unsureRef.current.size && !cartSaveFailRef.current) qtyErrorRef.current = '';
  };

  const lines = cartLines(products, cart);
  const totals = cartTotals(lines);
  const memoName = (cart.memoName || '').trim();
  const memo = (cart.memo || '').trim();
  // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 별도 물품만 있어도 확인·주문으로 가지 않는다.
  const extraLabel = MARKET_EXTRA_ON ? (memoName || memo) : '';
  const deadlineIso = kstDate(visit?.order_deadline_at);
  const visitDay = visit?.visit_date ? dateWithWeekday(visit.visit_date) : '';
  const deadlineLabel = formatDeadlineCountdown(deadlineIso);
  const cartSub = visit?.visit_date
    ? `${toKoreanDate(visit.visit_date)} 방문${deadlineIso ? ` · ${toKoreanDate(deadlineIso)}까지 신청해요` : ''}`
    : '';
  // 화면은 시안처럼 「10월 24일 (토)」. 읽어 주는 문장은 요일을 풀어 말한다.
  const confirmWhen = visit?.visit_date
    ? `${shortVisitDate(visit.visit_date)} 방문${deadlineIso ? ` · ${shortVisitDate(deadlineIso)}까지` : ''}`
    : '';
  const confirmSub = visitDay
    ? `${visitDay} 방문${deadlineIso ? ` · ${dateWithWeekday(deadlineIso)}까지` : ''}`
    : '';
  const asOf = toKoreanDate(String(products.find((product) => product.expected_price_as_of)?.expected_price_as_of || '').slice(0, 10));
  const priceNote = `가격은 조금 달라질 수 있어요${asOf ? ` · ${asOf} 기준` : ''}`;
  const today = kstDate(new Date().toISOString());

  const goConfirm = async () => {
    if (cartSaveFailRef.current || qtyNoticeRef.current) return;
    if (!(await alignUnsureToServer())) return;
    if (await settleQty()) return;
    const saved = readMarketCart();
    // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 상품 줄만으로 신청 확인·장바구니를 가른다.
    const hasExtra = MARKET_EXTRA_ON && Boolean(String(saved.memoName || saved.memo || '').trim());
    const hasLines = cartLines(products, saved).length > 0;
    // 왜: 별도 물품만 담은 주문도 확인 화면으로 간다. 카탈로그 상품이 없을 때만 장바구니로 돌리면 그 주문을 못 한다. 10/15
    const next = (hasLines || hasExtra) ? 'D-04' : 'D-02';
    // 비회원 주문·장바구니는 본인 확인 뒤 그 화면으로, 취소하면 공동구매로 돌아간다.
    if (!isMember()) {
      goIfMember(next, { entry: 'market' });
      return;
    }
    goToScreen(next);
  };

  const openCart = async () => {
    if (cartSaveFailRef.current || qtyNoticeRef.current) return;
    if (!(await alignUnsureToServer())) return;
    if (await settleQty()) return;
    if (!isMember()) {
      goIfMember('D-02', { entry: 'market' });
      return;
    }
    goToScreen('D-02');
  };

  // 주문이 저장된 뒤의 처리. 처음 주문과 저장 실패 뒤 확인이 같이 쓴다.
  const finishOrder = () => {
    const saved = readMarketCart();
    const receipt = {
      count: totals.count,
      extra: MARKET_EXTRA_ON && Boolean(String(saved.memoName || saved.memo || '').trim()),
      amount: totals.amount,
      visitDate: visit.visit_date,
    };
    const next = cartAfterOrder(saved, receipt);
    setCart(next);
    saveMarketCart(next);
    goToScreen('D-05');
  };

  const submit = async () => {
    const hasExtra = MARKET_EXTRA_ON && Boolean(String(readMarketCart().memoName || readMarketCart().memo || '').trim());
    // 왜: 별도 물품만 담긴 장바구니도 주문할 수 있다. 카탈로그 상품이 없다는 이유만으로 막지 않는다. 10/15
    if (isSubmittingRef.current || !visit || (!lines.length && !hasExtra)) return;
    // 왜(UX-018·FE-F13 11/02): [나중에 하기]로 닫은 주문이 저장됐는지 아직 모르면, 다시 보내기 전에 저장 확인부터 한다.
    //      확인 순서는 [다시 확인하기]와 같다(조회 → 없을 때만 같은 cart_id 로 한 번 다시 보냄).
    const unsure = pendingRef.current;
    if (unsure?.kind === 'order' && unsure.visitId === visit.visit_id) { await recheckOrder(); return; }
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    // 주문 요청을 보내기 직전에만 채운다. 비어 있으면 앞의 준비 단계에서 난 실패다.
    let pending = null;
    try {
      await ensureSession();
      await Promise.all(Object.values(qtyChainRef.current));
      let cartId = readMarketCart().cartId;
      if (!cartId) {
        const remote = await getMarketCart(visit.visit_id);
        try {
          // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 안 보이는 예전 줄을 지운다. 실패해도 화면은 연다.
          await dropHiddenCartLines(remote);
        } catch (err) {
          console.warn('숨은 별도 물품 줄을 지우지 못했어요.', err);
        }
        const synced = applyServerCart(readMarketCart(), remote);
        updateCart(synced);
        cartId = synced.cartId;
      }
      if (!cartId) throw new Error('장바구니가 없어요.');
      // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 메모 저장은 부르지 않는다.
      if (MARKET_EXTRA_ON) await syncExtraItem();
      cartId = readMarketCart().cartId || cartId;
      const saved = readMarketCart();
      const extraName = MARKET_EXTRA_ON
        ? (String(saved.memoName || '').trim() || String(saved.memo || '').trim())
        : '';
      pending = { kind: 'order', cartId, visitId: visit.visit_id, keys: orderKeys(lines, extraName) };
      try {
        // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 주문 직전에 숨은 줄을 다시 확인한다.
        const latest = await getMarketCart(visit.visit_id);
        await dropHiddenCartLines(latest);
      } catch (err) {
        if (isSessionEnded(err) || needsIdentity(err)) throw err;
        const blocked = err instanceof Error ? err : new Error('숨은 줄을 지우지 못했어요.');
        blocked.code = 'SAVE_FAILED';
        throw blocked;
      }
      await submitMarketRequest({ cartId });
      finishOrder();
    } catch (err) {
      isSubmittingRef.current = false;
      setBusy(false);
      // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
      if (isSessionEnded(err)) return;
      if (pending && isSaveUnknown(err)) {
        pendingRef.current = pending;
        setSaveFail({ checking: false });
        return;
      }
      setError(err?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
    }
  };

  const syncExtraItem = async () => {
    const saved = readMarketCart();
    const visitId = saved.visitId || visit?.visit_id;
    const name = String(saved.memoName || '').trim();
    const note = String(saved.memo || '').trim();
    if (!visitId || (!name && !note)) return;
    if (saved.memoItemId) {
      try {
        await deleteMarketCartItem(saved.memoItemId);
      } catch {
        // 이미 신청된 줄이면 새 메모만 담는다.
      }
    }
    const label = name || note;
    const match = label.match(/(\d+)\s*개/);
    const quantity = match ? Math.min(20, Math.max(1, Number(match[1]))) : 1;
    // 왜: 적은 글 전체를 이름으로 둔다. 개수 메모를 따로 보내면 서버가 그 짧은 글만 이름으로 저장한다. 10/15
    const added = await addMarketCartItem({
      visitId,
      quantity,
      requestedName: label,
    });
    updateCart({
      memoItemId: added?.cart_item_id || added?.item?.cart_item_id || '',
      ...(added?.cart_id ? { cartId: added.cart_id } : {}),
    });
  };

  const confirmDrop = () => {
    const row = dropTarget;
    if (!row || dropBusyRef.current) return;
    if (!row.sources?.length) {
      updateCart({ memoName: '', memo: '', memoTouched: true });
      setDropTarget(null);
      return;
    }
    dropBusyRef.current = true;
    setDropBusy(true);
    setError('');
    historySaveChain.current = historySaveChain.current.then(async () => {
      try {
        await syncHistoryQuantity(row, 0);
        const data = await getMyMarketRequests();
        setRequests(data?.visits ?? data?.requests ?? []);
        setDropTarget(null);
      } catch (err) {
        if (isSessionEnded(err)) return;
        if (needsIdentity(err)) {
          reopenIdentity('D-06');
          return;
        }
        setError(err?.sentences?.[0] || '품목을 빼지 못했어요.');
      } finally {
        dropBusyRef.current = false;
        setDropBusy(false);
      }
    });
  };

  const lockHistoryRow = (key) => {
    historyBusyRef.current.add(key);
    setHistoryBusyKeys(new Set(historyBusyRef.current));
  };

  const unlockHistoryRow = (key) => {
    historyBusyRef.current.delete(key);
    setHistoryBusyKeys(new Set(historyBusyRef.current));
  };

  const changeHistoryQty = (row, nextQty) => {
    if (historyBusyRef.current.has(row.key)) return;
    const next = Math.max(0, Math.min(20, nextQty));
    if (next <= 0) {
      setError('');
      setDropTarget(row);
      return;
    }
    if (next === Number(row.quantity)) return;
    if (!row.sources?.length) {
      const saved = readMarketCart();
      updateCart({
        memoName: saved.memoName || row.requested_name || '별도 물품',
        memo: `${next}개`,
        memoTouched: true,
      });
      return;
    }
    lockHistoryRow(row.key);
    setError('');
    setRequests((groups) => applyHistoryQuantity(groups, row, next));
    historySaveChain.current = historySaveChain.current.then(async () => {
      try {
        await syncHistoryQuantity(row, next);
        const data = await getMyMarketRequests();
        setRequests(data?.visits ?? data?.requests ?? []);
      } catch (err) {
        if (isSessionEnded(err)) return;
        if (needsIdentity(err)) {
          reopenIdentity('D-06');
          return;
        }
        setError(err?.sentences?.[0] || '수량을 바꾸지 못했어요.');
        try {
          const data = await getMyMarketRequests();
          setRequests(data?.visits ?? data?.requests ?? []);
        } catch {
          // 화면 수량을 되돌리지 못하면 안내만 남긴다.
        }
      } finally {
        unlockHistoryRow(row.key);
      }
    });
  };

  // 메모만 주문하려고 잠시 빼 둔 물건을 장바구니에 다시 담는다.
  const restoreParked = async (parked) => {
    const visitId = readMarketCart().visitId || visit?.visit_id;
    for (const item of parked) {
      try {
        await addMarketCartItem({
          visitId,
          quantity: item.quantity,
          ...(item.product_id
            ? { productId: item.product_id }
            : { requestedName: item.requested_name, freeText: item.requested_name }),
        });
      } catch {
        // 되돌리기에 실패해도 신청 오류를 먼저 보여 준다.
      }
    }
  };

  // 메모 주문이 저장된 뒤의 처리. 빼 둔 물건을 되돌리고 신청내역으로 간다.
  const finishMemo = async (visitId, parked) => {
    for (const item of parked) {
      await addMarketCartItem({
        visitId,
        quantity: item.quantity,
        ...(item.product_id
          ? { productId: item.product_id }
          : { requestedName: item.requested_name, freeText: item.requested_name }),
      });
    }
    const nextRemote = parked.length ? await getMarketCart(visitId) : null;
    if (nextRemote) {
      try {
        // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 안 보이는 예전 줄을 지운다. 실패해도 화면은 연다.
        await dropHiddenCartLines(nextRemote);
      } catch (err) {
        console.warn('숨은 별도 물품 줄을 지우지 못했어요.', err);
      }
    }
    const restored = nextRemote
      ? applyServerCart({ ...readMarketCart(), memoName: '', memo: '', memoItemId: '' }, nextRemote)
      : { ...readMarketCart(), qtys: {}, itemIds: {}, cartId: '', memoItemId: '' };
    updateCart({
      ...restored,
      memoName: '',
      memo: '',
      memoItemId: '',
      receipt: null,
    });
    setMemoDraft('');
    goToScreen('D-06');
  };

  // 메모 주문의 기존 오류 처리.
  const showMemoError = (err) => {
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (isSessionEnded(err)) return;
    if (needsIdentity(err)) {
      reopenIdentity('D-03');
      return;
    }
    setError(err?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
  };

  const applyMemo = async () => {
    // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 메모 저장은 부르지 않는다.
    if (!MARKET_EXTRA_ON) return;
    const note = memoDraft.trim();
    if (!note || isSubmittingRef.current) return;
    if (!isMember()) {
      goIfMember('D-03');
      return;
    }
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    const previous = readMarketCart();
    // 왜: 별도 물품만 주문하는 경우도 있다. 신청하기는 주문을 보내지 않고 장바구니에만 담는다. 10/15
    updateCart({ memoName: '', memo: note, memoTouched: true });
    try {
      await ensureSession();
      await Promise.all(Object.values(qtyChainRef.current));
      await syncExtraItem();
      goToScreen('D-02');
    } catch (err) {
      updateCart({
        memoName: previous.memoName,
        memo: previous.memo,
        memoItemId: previous.memoItemId,
        memoTouched: previous.memoTouched,
      });
      isSubmittingRef.current = false;
      setBusy(false);
      showMemoError(err);
    }
  };

  // [다시 확인하기]. 내 주문에 같은 방문·같은 줄이 있으면 다시 보내지 않는다. 다시 보낼 때는 같은 cart_id.
  const recheckOrder = async () => {
    const pending = pendingRef.current;
    if (isSubmittingRef.current || !pending) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setSaveFail({ checking: true });
    const out = await recheckSave({
      check: async () => findSavedOrder(await getMyMarketRequests(), pending.visitId, pending.keys),
      resend: async () => {
        const remote = await getMarketCart(pending.visitId);
        await dropHiddenCartLines(remote);
        return submitMarketRequest({ cartId: pending.cartId });
      },
    });
    if (out.kind === 'unknown') {
      isSubmittingRef.current = false;
      setBusy(false);
      setSaveFail({ checking: false });
      return;
    }
    setSaveFail(null);
    pendingRef.current = null;
    if (pending.kind === 'order') {
      if (out.kind === 'error') {
        isSubmittingRef.current = false;
        setBusy(false);
        if (isSessionEnded(out.error)) return;
        setError(out.error?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
        return;
      }
      finishOrder();
      return;
    }
    try {
      if (out.kind === 'error') {
        if (pending.parked.length && !isSessionEnded(out.error)) await restoreParked(pending.parked);
        showMemoError(out.error);
        return;
      }
      await finishMemo(pending.visitId, pending.parked);
    } catch (err) {
      showMemoError(err);
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  // [나중에 하기]. 팝업만 닫는다. 메모 주문이면 빼 둔 물건을 장바구니에 되돌린다.
  const closeSaveFail = async () => {
    const pending = pendingRef.current;
    setSaveFail(null);
    // 왜(UX-018 11/02): 주문은 「저장 여부 모름」 표시를 남겨 둔다. 다시 [네, 주문할래요]를 누르면 submit 이 확인부터 한다.
    if (pending?.kind === 'order') return;
    pendingRef.current = null;
    if (pending?.kind !== 'memo' || !pending.parked.length) return;
    isSubmittingRef.current = true;
    setBusy(true);
    await restoreParked(pending.parked);
    isSubmittingRef.current = false;
    setBusy(false);
  };

  const overlay = mode !== 'catalog';
  const catalogProducts = products.filter(isPricedProduct);
  const pickCategory = cart.pickCategory || '';
  // 고른 분류의 상품만 6개씩 보여 준다.
  const pickedProducts = catalogProducts.filter((product) => categoryOf(product) === pickCategory);
  const pageCount = Math.max(1, Math.ceil(pickedProducts.length / 6));
  const safePage = Math.min(page, pageCount - 1);
  const visibleProducts = pickedProducts.slice(safePage * 6, safePage * 6 + 6);
  const guide = visitGuideText(visit);
  const pickStep = mode === 'confirm' ? 2 : mode === 'done' ? 3 : 1;
  const reorderPlan = member ? lastOrderLines(requests, catalogProducts, today) : null;
  const yellow = member
    ? reorderYellowText(reorderPlan)
    : '주문하려면 [내 신청내역]을 눌러 본인 확인을 해 주세요';
  const receipt = cart.receipt;
  // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 완료 문장에 「· 별도 물품 1건」을 넣지 않는다.
  const extraBit = MARKET_EXTRA_ON && (serverReceipt || receipt)?.extra ? ' · 별도 물품 1건' : '';
  const doneNote = `상품 ${(serverReceipt || receipt)?.count ?? 0}개${extraBit} · 총 예상금액 ${formatWon((serverReceipt || receipt)?.amount)}`;
  const doneVisit = (serverReceipt || receipt)?.visitDate
    ? `${dateWithWeekday((serverReceipt || receipt).visitDate)} 방문 때 받아요`
    : '';
  // 주문 확인·접수·품목 취소 팝업의 제목과 안내만 읽는다. 목록 전체는 읽지 않는다.
  const cartPieces = lines.reduce((sum, line) => sum + line.quantity, 0);
  const cartView = pageWindow(lines, cartPage, CART_PAGE_SIZE);
  // 신청 확인도 스크롤 없이, 장바구니와 같이 한 쪽에 4줄만 보여 준다.
  const confirmView = pageWindow(lines, confirmPage, CART_PAGE_SIZE);
  const cartPriceNote = `가격은 조금 달라질 수 있어요. 결제는 물건을 받을 때 해요.${asOf ? ` ${asOf} 기준` : ''}`;
  useSpokenLines(mode === 'confirm', ['이대로 주문할까요?', confirmSub]);
  useSpokenLines(mode === 'done', ['주문이 접수되었어요', doneNote, doneVisit]);
  // 수량을 바꿀 때는 읽지 않는다. 빼기 확인이 떠 있으면 그 카드가 대신 읽는다.
  const reorderLast = async () => {
    if (reorderBusyRef.current || freshHoldRef.current || !member || !visit || !reorderPlan?.lines.length) return;
    // 왜: setState 는 비동기라 연타가 먼저 들어온다(본인 확인·주문과 같은 동기 잠금)
    reorderBusyRef.current = true;
    setReorderBusy(true);
    try {
      if (cartSaveFailRef.current || qtyNoticeRef.current) return;
      if (!(await alignUnsureToServer())) return;
      reorderPlan.lines.forEach((line) => {
        const cur = Number(readMarketCart().qtys?.[line.product_id] || 0);
        const next = Math.max(cur, line.quantity);
        // 왜: 이미 담은 수량을 줄이지 않는다(29번 3)
        if (next !== cur) setQty(line.product_id, next);
      });
      const err = await settleQty();
      if (err) return;
      updateCart({ reorderNote: { visitDate: reorderPlan.visitDate, missing: reorderPlan.missing.length } });
      await openCart();
    } finally {
      reorderBusyRef.current = false;
      setReorderBusy(false);
    }
  };
  const { pressed: reorderPressed, handlers: reorderHandlers } = usePressFeedback(reorderLast);
  // 왜: 「담은 물건이 없어요」 위에 「이대로 신청할까요?」가 남는다
  const showReorderAsk = Boolean(cart.reorderNote) && lines.length > 0;
  const cartSpeech = showReorderAsk
    ? [
      '지난번 물건을 담았어요',
      Number(cart.reorderNote.missing) > 0 ? `${cart.reorderNote.missing}가지는 이번에 없어요` : null,
      `물건 ${lines.length}가지, 총 예상 금액 ${formatWon(totals.amount)}`,
      '이대로 신청할까요?',
    ].filter(Boolean)
    : [
      '장바구니',
      `물건 ${lines.length}가지, 총 예상 금액 ${formatWon(totals.amount)}`,
    ];
  useSpokenLines(mode === 'cart' && !cartRemove, cartSpeech);
  const catalogEmpty = mode === 'catalog' && loaded && !failed && isCatalogEmpty(products);
  // 분류를 고르는 단계만 제목을 읽는다. 상품 목록은 읽지 않는다.
  useSpokenLines(mode === 'catalog' && loaded && !failed && !catalogEmpty && !pickCategory, ['무엇을 사실까요?', guide].filter(Boolean));
  useSpokenLines(failed && mode === 'history' && !error, ['신청 내역을 불러오지 못했어요.']);

  const categoryEmpty = mode === 'catalog' && Boolean(pickCategory) && loaded && !failed && !catalogEmpty && pickedProducts.length === 0;
  // 실패가 전체 없음보다, 전체 없음이 빈 분류보다 먼저다. 불러오는 중에는 없음 카드를 띄우지 않는다.
  const loadFailed = failed && mode === 'catalog';
  const stateKind = loadFailed ? 'fail' : catalogEmpty ? 'none' : categoryEmpty ? 'gap' : null;
  const pickedLabel = MARKET_CATEGORIES.find((item) => item.key === pickCategory)?.label || '';
  const gapBody = `이번 방문에는 ${categoryPhrase(pickedLabel)} 물건이 없어요.\n다른 분류를 골라 주세요.`;
  const noneBody = '지금은 방문 상품이 없어요.\n정해지면 보여 드릴게요.';
  const failBody = '방문 일정과 상품을 불러오지 못했어요.\n잠시 뒤 다시 시도해 주세요.';

  return (
    <PhotoShell
      scene="market"
      screen={screen}
      member={member}
      menuBlur
      title={mode === 'history' ? '내 공동구매 신청내역' : '무엇을 사실까요?'}
      guide={mode === 'history' ? '신청한 물건을 확인하고 고칠 수 있어요.' : (guide || undefined)}
      hideNote
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {extraOverlay}
      <div className={`market-pick-host${overlay ? ' market-page is-overlay' : ''}`}>
        <div className="market-pick-panel">
          {/* 카드가 덮는 동안 판 안 버튼은 보이기만 하고 눌리지 않게 한다. */}
          <div className={stateKind ? 'is-frozen' : undefined} aria-hidden={stateKind ? true : undefined}>
          <PhotoSteps
            labels={['고르기', '확인', '완료']}
            step={pickStep}
            className="market-pick-steps"
            ariaLabel={`물품 고르기 ${pickStep}단계`}
          />
          <div className="market-pick-bag">
            <div className="market-pick-bag-top">
              <span className="market-pick-bag-title">지금까지 고른 물건</span>
              {member ? (
                <button type="button" className="market-pick-bag-count" onClick={openCart}>{`장바구니 ${totals.count}개`}</button>
              ) : (
                <span className="market-pick-bag-count">{`${totals.count}개 골랐어요`}</span>
              )}
            </div>
            <p className="market-pick-bag-line">{pickedSummary(lines)}</p>
            <div className="market-pick-bag-foot">
              {member ? (
                <button type="button" className="market-pick-confirm" onClick={goConfirm}>신청 확인</button>
              ) : (
                <span className="market-pick-amount">{`예상 금액 ${formatWon(totals.amount)}`}</span>
              )}
            </div>
          </div>
          {member && reorderPlan?.lines.length ? (
            <button
              type="button"
              className={`market-pick-yellow is-member is-button${reorderPressed ? ' is-pressed' : ''}${reorderBusy ? ' is-busy' : ''}`}
              aria-label="지난번과 같은 물건 담기"
              disabled={reorderBusy}
              {...reorderHandlers}
            >
              {yellow}
            </button>
          ) : !member && yellow ? (
            <p className="market-pick-yellow">{yellow}</p>
          ) : null}
          {pickCategory && !categoryEmpty && !catalogEmpty && !loadFailed ? (
            <>
              <div className="market-pick-grid is-products">
                {visibleProducts.map((product) => {
                  const qty = Number(cart.qtys?.[product.product_id] || 0);
                  return (
                    <article className="market-pick-card" key={product.product_id}>
                      <AccessibleText className="market-pick-name">{catalogTitle(product)}</AccessibleText>
                      <AccessibleText className="market-pick-price">{`예상 ${formatWon(catalogUnitPrice(product))}`}</AccessibleText>
                      <QtyStepper className="market-pick-qty" value={qty} onChange={(next) => setQty(product.product_id, next)} />
                    </article>
                  );
                })}
              </div>
              <div className="market-pick-pager">
                <button type="button" className="market-pick-page" disabled={safePage === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>이전</button>
                <span className="market-pick-page-now">{`${safePage + 1}/${pageCount}쪽`}</span>
                <button type="button" className="market-pick-page" disabled={safePage >= pageCount - 1} onClick={() => setPage((current) => current + 1)}>다음</button>
              </div>
            </>
          ) : pickCategory ? null : (
            <>
              <div className="market-pick-grid">
                {MARKET_CATEGORIES.map((item) => (
                  <CategoryTile
                    key={item.key}
                    item={item}
                    onPick={chooseCategory}
                    empty={loaded && !failed && !catalogEmpty && catalogProducts.every((product) => categoryOf(product) !== item.key)}
                  />
                ))}
              </div>
              <p className="market-pick-hint">분류를 먼저 고르면 그 물건만 보여 드려요.</p>
            </>
          )}
          <div className="market-pick-actions">
            {/* 왜: 저장 여부를 모를 때는 화면 수량이 0이어도, 서버를 확인하러 장바구니를 연다. */}
            <HelpPress className="market-pick-action" label="고른 물건 확인하기" disabled={totals.count === 0 && unsureRef.current.size === 0} onActivate={openCart} />
            <HelpPress className="market-pick-action" label="내 신청내역" onActivate={() => goIfMember('D-06', { entry: 'market' })} />
          </div>
          </div>
          {stateKind === 'gap' ? (
            <MarketStateCard
              title="아직 없어요"
              body={gapBody}
              spoken={['아직 없어요', ...gapBody.split('\n')]}
              actions={[{ label: '다른 분류 고르기', onActivate: () => chooseCategory('') }]}
            />
          ) : null}
          {stateKind === 'none' ? (
            <MarketStateCard
              title="아직 없어요"
              body={noneBody}
              spoken={['아직 없어요', ...noneBody.split('\n')]}
              actions={[{ label: '처음으로', onActivate: () => goToScreen('A-05') }]}
            />
          ) : null}
          {stateKind === 'fail' ? (
            <MarketStateCard
              title="잠시 문제가 생겼어요"
              body={failBody}
              spoken={['잠시 문제가 생겼어요', ...failBody.split('\n')]}
              actions={[
                { label: '처음으로', onActivate: () => goToScreen('A-05') },
                { label: '다시 불러오기', onActivate: () => setReloadKey((key) => key + 1) },
              ]}
            />
          ) : null}
        </div>

          {mode === 'cart' ? (
            <div className="market-cart-layer">
              {/* 왜: 26-ai-keyword-bar.mdc 3번 — 장바구니는 말로 물건을 담는 곳(10/29 결정) */}
              <div className="market-cart-popup" role="dialog" aria-modal="true" aria-label="장바구니" data-voice-allowed>
                <AccessibleText className="market-cart-title">장바구니</AccessibleText>
                {guide ? <AccessibleText className="market-cart-guide">{guide}</AccessibleText> : null}
                {/* 왜: 담지도 않았는데 글자만 찍어 담긴 것처럼 보였다(11/04 확인) */}
                {showReorderAsk ? <AccessibleText className="market-cart-repeat is-reorder">{reorderLine(cart.reorderNote)}</AccessibleText> : null}
                {lines.length === 0 ? (
                  <div className="market-cart-empty">
                    <AccessibleText className="market-cart-empty-title">담은 물건이 없어요</AccessibleText>
                    <HelpPress className="market-cart-empty-go" label="물건 고르러 가기" onActivate={() => goToScreen('D-01')} />
                  </div>
                ) : (
                  <>
                    <div className="market-cart-list">
                      {cartView.items.map((line) => (
                        <MarketLineCard
                          key={line.product.product_id}
                          name={catalogTitle(line.product)}
                          unitPrice={line.unit}
                          quantity={line.quantity}
                          busy={busy}
                          onChange={(next) => setQty(line.product.product_id, next)}
                          onRemove={() => setCartRemove(line)}
                        />
                      ))}
                    </div>
                    <CartPager page={cartView.page} count={cartView.count} onPage={setCartPage} />
                  </>
                )}
                <div className="market-cart-sum">
                  <AccessibleText className="market-cart-sum-left">{`물건 ${lines.length}가지 · 총 ${cartPieces}개`}</AccessibleText>
                  <div className="market-cart-sum-right">
                    <AccessibleText className="market-cart-sum-label">총 예상 금액</AccessibleText>
                    <AccessibleText className="market-cart-sum-won">{formatWon(totals.amount)}</AccessibleText>
                  </div>
                  <AccessibleText className="market-cart-sum-note">{cartPriceNote}</AccessibleText>
                </div>
                {/* 10/27 스위치 — 꺼지면 6fc8a00 과 같음. extraLabel 이 비어 칩을 안 그린다. */}
                {extraLabel ? (
                  <div className="market-chip-row">
                    <span className="market-chip">별도 물품 1건 · {extraLabel}</span>
                    <AccessibleText className="market-chip-note">가격은 나중에 정해져요</AccessibleText>
                  </div>
                ) : null}
                {error && mode === 'cart' ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
                <div className="market-cart-actions">
                  <HelpPress className="market-cart-back" label="계속 고르기" onActivate={() => goToScreen('D-01')} />
                  <HelpPress className="market-cart-next" label="확인으로 이동" disabled={lines.length === 0 && !extraLabel} onActivate={goConfirm} />
                </div>
              </div>
              {cartRemove ? (
                <MarketRemoveConfirm
                  name={catalogTitle(cartRemove.product)}
                  quantity={cartRemove.quantity}
                  hint="장바구니에서 빠져요"
                  busy={busy}
                  onCancel={() => setCartRemove(null)}
                  onConfirm={() => {
                    setQty(cartRemove.product.product_id, 0);
                    setCartRemove(null);
                  }}
                />
              ) : null}
            </div>
          ) : null}

          {/* 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 메모 팝업을 안 그린다. */}
          {mode === 'memo' && MARKET_EXTRA_ON ? (
            <div className="market-overlay">
              <div className="market-modal" data-geometry-lock>
                <AccessibleText className="help-modal-title">목록에 없는 물건</AccessibleText>
                <AccessibleText className="help-modal-note">메모를 적어 주세요</AccessibleText>
                <label className="market-field">
                  <AccessibleText as="span" className="market-field-label">메모 (선택)</AccessibleText>
                  <textarea
                    className="market-memo"
                    rows={3}
                    value={memoDraft}
                    placeholder="작은 사이즈로 2개 부탁드려요"
                    onChange={(event) => setMemoDraft(event.target.value)}
                  />
                </label>
                {error && mode === 'memo' ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
                <div className="help-hint">
                  <AccessibleText>가격은 나중에 정해져요</AccessibleText>
                  <AccessibleText>총 예상금액에는 들어가지 않아요</AccessibleText>
                </div>
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="취소" disabled={busy} onActivate={() => goToScreen('D-01')} />
                  <HelpPress
                    className="notice-primary"
                    label="신청하기"
                    disabled={busy || !memoDraft.trim()}
                    onActivate={applyMemo}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'confirm' ? (
            <div className="market-order-layer">
              {/* D-04 신청 확인. Figma 2420:21607. 카탈로그 위에 표를 겹친다. */}
              <div
                className={`market-order-card${error ? ' has-error' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="market-order-title"
              >
                <AccessibleText id="market-order-title" className="market-order-title">이대로 주문할까요?</AccessibleText>
                {confirmWhen ? <AccessibleText className="market-order-when">{confirmWhen}</AccessibleText> : null}
                <div className="market-order-stack">
                  <div className="market-order-table">
                    <div className="market-order-head">
                      <AccessibleText as="span">상품</AccessibleText>
                      <AccessibleText as="span">수량</AccessibleText>
                      <AccessibleText as="span">금액</AccessibleText>
                    </div>
                    <div className="market-order-lines">
                      {confirmView.items.map((line) => (
                        <div className="market-order-row" key={line.product.product_id}>
                          <AccessibleText as="span">{catalogTitle(line.product)}</AccessibleText>
                          <AccessibleText as="span">{String(line.quantity)}</AccessibleText>
                          <AccessibleText as="span">{formatWon(line.amount)}</AccessibleText>
                        </div>
                      ))}
                      {/* 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 확인 카드의 별도 물품을 안 그린다. */}
                      {extraLabel && confirmView.page >= confirmView.count - 1 ? (
                        <div className="market-order-extra">
                          <AccessibleText as="span">{`별도 물품 1건 · ${[extraLabel, memo && memo !== extraLabel ? memo : ''].filter(Boolean).join(' · ')}`}</AccessibleText>
                          <AccessibleText as="span">가격은 나중에 정해져요 · 합계에서 빠져요</AccessibleText>
                        </div>
                      ) : null}
                    </div>
                    <div className="market-order-total">
                      <AccessibleText as="span">총 예상금액</AccessibleText>
                      <AccessibleText as="span">{formatWon(totals.amount)}</AccessibleText>
                    </div>
                  </div>
                  {/* 10/29 쪽 넘김 자리 고정 — 한 쪽뿐이라 버튼이 없어도 자리는 비워 둔다. */}
                  <div className="market-order-pager-slot">
                    <CartPager page={confirmView.page} count={confirmView.count} onPage={setConfirmPage} />
                  </div>
                </div>
                <AccessibleText className="market-order-note">가격은 조금 달라질 수 있어요 · 결제는 받을 때 마트에서 해요</AccessibleText>
                {error ? <AccessibleText className="market-order-error">{error}</AccessibleText> : null}
                <div className="market-order-actions">
                  <HelpPress className="market-order-no" label="아니요" onActivate={() => goToScreen('D-02')} />
                  <HelpPress className="market-order-yes" label="네, 주문할래요" disabled={busy || (!lines.length && !extraLabel)} onActivate={submit} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'done' ? (
            <div className="market-order-layer">
              {/* D-05 신청완료. Figma 2347:38129 */}
              <div className="market-done-card" role="dialog" aria-modal="true" aria-labelledby="market-done-title">
                <AccessibleText id="market-done-title" className="market-done-title">주문이 접수되었어요</AccessibleText>
                <AccessibleText className="market-done-count">{doneNote}</AccessibleText>
                {doneVisit ? <span className="market-done-badge">{doneVisit}</span> : null}
                <img className="market-done-mark" src={doneMark} alt="" />
                <AccessibleText className="market-done-price">가격은 조금 달라질 수 있어요.</AccessibleText>
                <div className="market-done-actions">
                  <HelpPress className="market-done-btn" label="내 주문 보기" onActivate={() => goToScreen('D-06')} />
                  <HelpPress className="market-done-btn market-done-btn--next" label="더 주문하기" onActivate={() => goToScreen('D-01')} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'history' ? (
            <>
              <HistoryPanel
                requests={requests}
                today={today}
                visitList={visitList}
                failed={failed}
                error={error}
                busyKeys={historyBusyKeys}
                locked={Boolean(aiCancel || dropTarget)}
                focus={historyFocus}
                listPage={historyListPage}
                detailPage={historyPage}
                onFocus={(key) => { setHistoryFocus(key); setHistoryPage(0); }}
                onBack={() => setHistoryFocus(null)}
                onListPage={setHistoryListPage}
                onDetailPage={setHistoryPage}
                onChange={changeHistoryQty}
                onRemove={(row) => { setError(''); setDropTarget(row); }}
                onClose={() => goToScreen('D-01')}
              />
              {cancelPick?.length && !aiCancel ? (
                <CancelPickModal
                  rows={cancelPick}
                  page={cancelPickPage}
                  busy={cancelPickBusy}
                  onPage={setCancelPickPage}
                  onPick={(no) => {
                    if (cancelPickLockRef.current || cancelPickBusy) return;
                    cancelPickLockRef.current = true;
                    setCancelPickBusy(true);
                    cancelPickWaitRef.current = { saw: false, got: false };
                    emit(AI_REPLY, { text: `${no}번` });
                  }}
                  onClose={() => {
                    if (cancelPickLockRef.current || cancelPickBusy) return;
                    cancelPickLockRef.current = true;
                    setCancelPickBusy(true);
                    clearAiHandoff();
                    setCancelPick(null);
                    emit(AI_REPLY, { text: '아니요' });
                  }}
                />
              ) : null}
              {aiCancel ? (
                <div className="home-modal-layer" role="presentation">
                  {/* 왜: 확인 팝업은 듣지 않는다(data-voice-allowed 없음). 대신 동그라미는 보인다(data-keyword-icon, 11/03) */}
                  <div
                    className="home-modal market-cancel-modal"
                    data-geometry-lock
                    data-keyword-icon
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="market-cancel-title"
                  >
                    <AccessibleText id="market-cancel-title" className="home-modal-title">이 주문을 정말 취소할까요?</AccessibleText>
                    <div className="market-cancel-lines">
                      {/* 왜: 날짜로 목록을 다시 찾지 않고, 검증 때 고정한 표시값만 보여 준다 */}
                      <AccessibleText>{aiCancel.visit}</AccessibleText>
                      <AccessibleText>{aiCancel.item}</AccessibleText>
                      <AccessibleText>{aiCancel.amountLabel}</AccessibleText>
                    </div>
                    <AccessibleText className="home-modal-caption">취소하면 목록에서 빠져요</AccessibleText>
                    <div className="common-modal-actions market-cancel-actions">
                      <HelpPress
                        className="notice-ghost"
                        label="아니요"
                        disabled={aiCancelBusy || historyLoading}
                        onActivate={() => {
                          if (aiCancelLockRef.current || aiCancelBusy || historyLoading) return;
                          aiCancelLockRef.current = true;
                          setAiCancelBusy(true);
                          pendingCancelRef.current = null;
                          clearAiHandoff();
                          setAiCancel(null);
                          emit(AI_REPLY, { text: '아니요' });
                          unlockAiCancel();
                        }}
                      />
                      <HelpPress
                        className="notice-primary"
                        label="네, 취소할래요"
                        disabled={aiCancelBusy || historyLoading}
                        onActivate={() => {
                          const gate = canSendCancelYes({
                            locked: aiCancelLockRef.current,
                            busy: aiCancelBusy,
                            loading: historyLoading,
                            aiCancel,
                            requestGroups: requests,
                          });
                          if (!gate.ok) {
                            if (gate.reason === 'MISMATCH') {
                              setAiCancel(null);
                              clearAiHandoff();
                              failAiCancel('신청 내용이 바뀌었어요. 다시 확인해 주세요.');
                              setReloadKey((key) => key + 1);
                            }
                            return;
                          }
                          aiCancelLockRef.current = true;
                          setAiCancelBusy(true);
                          emit(AI_REPLY, { text: '네, 취소할래요' });
                        }}
                      />
                    </div>
                  </div>
                </div>
              ) : null}
              {dropTarget ? (
                <MarketRemoveConfirm
                  name={`${historyItemName(dropTarget)}${dropTarget.unit ? ` ${dropTarget.unit}` : ''}`}
                  quantity={Number(dropTarget.quantity) || 0}
                  hint={error || '신청에서 빠지고 총 예상금액이 줄어요'}
                  busy={dropBusy}
                  onCancel={() => { if (!dropBusy) setDropTarget(null); }}
                  onConfirm={confirmDrop}
                />
              ) : null}
            </>
          ) : null}

          {/* 주문 확인(D-04)·메모(D-03)에서 저장됐는지 모를 때. 지금 단계와 장바구니는 그대로 둔다. */}
          <SaveFailedPopup
            open={Boolean(saveFail)}
            checking={Boolean(saveFail?.checking)}
            onCheck={recheckOrder}
            onLater={closeSaveFail}
          />
          {/* 왜: 수량 저장만의 확인 팝업. 주문 확정 팝업과 같은 문구를 쓰되 상태는 따로 둔다. */}
          <SaveFailedPopup
            open={Boolean(cartSaveFail)}
            checking={Boolean(cartSaveFail?.checking)}
            onCheck={recheckCartQty}
            onLater={closeCartSaveFail}
          />
          <MarketQtyNotice
            open={Boolean(qtyNotice) && !cartSaveFail}
            title={qtyNotice?.title}
            body={qtyNotice?.body}
            onClose={closeQtyNotice}
          />
        </div>
    </PhotoShell>
  );
}
