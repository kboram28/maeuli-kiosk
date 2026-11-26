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
  countUnitOf,
  qtyText,
  readMarketCart,
  saveMarketCart,
  withVisit,
} from '../marketCart';
import { formatDeadlineCountdown } from '../marketSummary';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { MARKET_EXTRA_ON } from '../kiosk/market/marketConfig';
import { MARKET_CATEGORIES, categoryOf } from '../kiosk/market/marketCategories';
import { MARKET_SEARCH_REFRESH, clearMarketSearch, productsByIds, readMarketSearch } from '../kiosk/market/marketSearch'; // 11/25 말로 찾은 상품(searched_product_ids)
import { clearVisibleList, setVisibleList } from '../kiosk/ai/screenContext'; // 11/25 찾은 물건 목록의 지금 쪽 ID를 AI 에 알린다
import { failedQtyMessage, nextQtyAfterFailure, qtyFailureKind, serverQtyOf } from '../kiosk/market/cartQtyFailure';
import {
  historySourceStamp,
  historySourcesMoved,
  isHistoryLineLocked,
  isHistoryVisitLocked,
  syncHistoryQuantity,
} from '../kiosk/market/historyQty';
import {
  isCancelledHistoryItem,
  isExtraHistoryItem,
  lastOrderLines,
  mergeVisitsByDay,
  pickThisNextVisits,
  splitVisitRows,
  visitSummary,
} from '../kiosk/market/marketHistory';
import {
  canSendCancelYes,
  resolveMarketCancelTarget,
} from '../kiosk/market/marketCancelTarget';
import {
  CART_PAGE_SIZE,
  HISTORY_EDIT_PER_PAGE,
  HISTORY_VIEW_PER_PAGE,
  pageWindow,
} from '../kiosk/market/marketLine';
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { AI_REPLY, BUSY, MARKET_CANCEL, MARKET_CANCEL_CLOSE, MARKET_CANCEL_PICK, MARKET_CANCEL_PICK_CLOSE, MARKET_CART_SYNC, emit, on } from '../kiosk/events';
import { marketHistoryBack } from '../kioskBack';
import { goToScreen } from '../screenFlow';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
// 왜(INT-007 11/10): 옛 주문 줄을 새 주문으로 세지 않는 확인을 화면 밖에서 시험한다.
import { findSavedOrder, orderKeys } from '../kiosk/market/savedOrder';
import usePressFeedback from '../usePressFeedback';
import HelpPress from './HelpPress';
import MarketLineCard from './MarketLineCard';
import MarketRemoveConfirm from './MarketRemoveConfirm';
import MarketStateCard from './MarketStateCard';
import PhotoShell from './PhotoShell';
import { PhotoSteps } from './PhotoSteps';
import MarketQtyNotice from './MarketQtyNotice';
import MarketNoticeCard from './MarketNoticeCard'; // 11/12 큰글씨 확인 카드 (S-24-C 주문 정말 취소)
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

function historyRows(groups, item) {
  const { active } = splitVisitRows(visitWithLocalExtra(groups, item));
  // 별도 물품은 카탈로그 물건 아래에 둔다.
  return [...active].sort(
    (a, b) => Number(isExtraHistoryItem(a)) - Number(isExtraHistoryItem(b)),
  );
}

// ── 신청내역(D-06) PM b안 (11/06) — Figma S-24t1~t4 · 주문 고치기 S-24e1~e6 ──
// 왜: 접기·펼치기 + 줄마다 −/+·X 는 누를 곳이 14개라 어르신이 쓰기 어려웠다 → 보기만 하는 화면 + [주문 고치기] 팝업으로 나눈다

/** 방문 칸의 마감 시각(Date) — 일정(visit)에 있으면 그것, 없으면 주문 묶음 */
function slotDeadline(slot, visitList) {
  const raw = slot?.visit?.order_deadline_at
    || slot?.group?.order_deadline_at
    || (visitList || []).find((visit) => visit.visit_id && visit.visit_id === slot?.group?.visit_id)?.order_deadline_at;
  const when = raw ? new Date(raw) : null;
  return when && !Number.isNaN(when.getTime()) ? when : null;
}

/** 마감이 지났거나(방문 2일 전 18시) 서버가 닫은 방문이면 고칠 수 없다 */
function slotLocked(slot, visitList, today) {
  const due = slotDeadline(slot, visitList);
  if (due && Date.now() >= due.getTime()) return true;
  return Boolean(slot?.group && isHistoryVisitLocked(slot.group, visitList, today));
}

/** 맨 위 둘째 줄 — 받는 곳 · 시간 · 돈은 받을 때 내요 (받는 곳은 BE 칸 추가 뒤 pickup_place) */
function slotSubLine(slot) {
  const src = slot?.visit || slot?.group || {};
  // 왜: 도착 시간 문장 앞의 요일(「금요일」·「다음 주 금요일」)은 제목 날짜와 겹치고, 줄이 칸(856)을 넘는다 → 떼어 낸다
  const time = String(src.arrival_time_text || '').trim().replace(/^(다음\s*주\s*)?[월화수목금토일]요일\s*/, '');
  const parts = [src.pickup_place, time].map((part) => String(part || '').trim()).filter(Boolean);
  return [...parts, '돈은 받을 때 내요'].join(' · ');
}

/** 보기·고치기에 쓰는 물건 줄(살아 있는 줄 + 품절 줄) */
function slotRows(groups, slot) {
  if (!slot?.group) return [];
  const { soldOut } = splitVisitRows(visitWithLocalExtra(groups, slot.group));
  return [...historyRows(groups, slot.group), ...soldOut];
}

/**
 * 보기 화면 줄 — 같은 물건은 상태가 달라도 한 줄로 합친다(신라면 요청 접수 2 + 준비 완료 1 → 신라면 3개).
 * 왜(11/06): 상태 칩을 뺀 보기 화면에서 같은 이름이 두 줄이면 어르신이 다른 물건으로 본다. 품절 줄은 따로 둔다.
 */
function viewRows(rows) {
  const merged = [];
  const byProduct = new Map();
  rows.forEach((row) => {
    if (row.soldOut) { merged.push(row); return; }
    const prev = byProduct.get(row.productKey);
    const amount = row.expected_unit_price == null ? null : Number(row.expected_unit_price) * (Number(row.quantity) || 0);
    if (!prev) {
      const first = { ...row, key: `view:${row.productKey}`, viewAmount: amount };
      byProduct.set(row.productKey, first);
      merged.push(first);
      return;
    }
    prev.quantity = (Number(prev.quantity) || 0) + (Number(row.quantity) || 0);
    prev.viewAmount = prev.viewAmount == null || amount == null ? null : prev.viewAmount + amount;
  });
  return merged;
}

/** 줄 이름 — 규격이 있으면 붙인다(쌀 10kg). 「개」는 수량 칸에만 */
function slotRowName(row) {
  const unit = String(row?.unit || '').trim();
  return unit && unit !== '개' ? `${historyItemName(row)} ${unit}` : historyItemName(row);
}

function slotRowWon(row, quantity = Number(row?.quantity) || 0) {
  if (row?.soldOut) return '품절';
  if (row?.viewAmount !== undefined) return row.viewAmount == null ? '-' : formatWon(row.viewAmount);
  if (row?.expected_unit_price == null) return '-';
  return formatWon(Number(row.expected_unit_price) * quantity);
}

// 큰 쪽 넘김(220×110 · 이전 · 물건 1 / 2쪽 · 다음). 한 쪽뿐이면 그리지 않고 자리만 비운다
function BigPager({ page, count, onPage }) {
  if (count < 2) return null;
  return (
    <div className="mr-pager">
      <HelpPress className="mr-btn mr-pager-btn" label="이전" disabled={page <= 0} onActivate={() => onPage(page - 1)} />
      <AccessibleText className="mr-pager-now">{`물건 ${page + 1} / ${count}쪽`}</AccessibleText>
      <HelpPress className="mr-btn mr-pager-btn" label="다음" disabled={page >= count - 1} onActivate={() => onPage(page + 1)} />
    </div>
  );
}

// 두 겹 확인 팝업(뒤 흐림 + 가운데 카드). 「이대로 고칠까요?」·「고친 내용을 버릴까요?」·「먼저 저장할까요?」
function HistoryConfirm({ title, lines, no, yes, busy, onNo, onYes }) {
  return (
    <div className="mr-confirm-layer">
      <div className="mr-confirm" role="dialog" aria-modal="true" aria-label={title}>
        <AccessibleText className="mr-confirm-title">{title}</AccessibleText>
        {lines.map((line) => <AccessibleText className="mr-confirm-line" key={line}>{line}</AccessibleText>)}
        <div className="mr-confirm-actions">
          <HelpPress className="mr-btn" label={no} disabled={busy} onActivate={onNo} />
          <HelpPress className="mr-btn is-primary" label={yes} disabled={busy} onActivate={onYes} />
        </div>
      </div>
    </div>
  );
}

/**
 * 보기 화면 — 탭 [이번 방문][다음 방문] · 맨 위 줄 · 마감 안내 · 물건 3줄 · 합계 · (4가지부터) 쪽 넘김 · 버튼
 * 칸 자리는 photo.css .mr-* 에 고정(Figma S-24t1~t4).
 */
function HistoryView({ slot, tab, error, groups, today, visitList, page, onPage, onEdit, onClose }) {
  const rows = slotRows(groups, slot);
  const locked = slotLocked(slot, visitList, today);
  const view = pageWindow(viewRows(rows), page, HISTORY_VIEW_PER_PAGE);
  const source = slot?.group ? visitWithLocalExtra(groups, slot.group) : null;
  const summary = source ? visitSummary(source) : null;
  const total = slot?.group?.expected_total?.amount ?? summary?.total ?? 0;
  // 왜: 고칠 줄이 하나라도 있어야 [주문 고치기]를 보인다(품절·별도 물품만 남으면 고칠 게 없다)
  const canEdit = !locked && rows.some((row) => !row.soldOut && row.sources?.length);
  const deadline = editUntilText(slot?.visit || slot?.group, visitList);
  return (
    <>
      {slot ? (
        <div className={`mr-head${tab === 'next' ? ' is-next' : ''}`}>
          <AccessibleText className="mr-head-title">{`${dateWithWeekday(slot.day)} 받아요`}</AccessibleText>
          <AccessibleText className="mr-head-sub">{slotSubLine(slot)}</AccessibleText>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="mr-empty">
          <AccessibleText className="mr-empty-title">{slot ? '아직 담은 물건이 없어요' : '다가오는 방문이 없어요'}</AccessibleText>
          <AccessibleText className="mr-empty-sub">
            {tab === 'next' ? '마감 뒤에 담은 물건은 여기에 보여요' : '물건을 신청하시면 이곳에 담겨요'}
          </AccessibleText>
        </div>
      ) : (
        <>
          {error ? (
            <AccessibleText className="mr-note is-error">{error}</AccessibleText>
          ) : locked ? (
            <div className={`mr-note is-closed${tab === 'next' ? ' is-next' : ''}`}>
              <span className="mr-chip">마감됨</span>
              {/* 11/07: 다음 방문이 마감되면 이번 방문과 다른 문구(Figma 시안 「다음 방문 · 마감됨 문구」 3079:22794).
                  왜: 다음 방문까지 마감되면 새로 담는 물건은 그다음 방문으로 간다 */}
              <AccessibleText as="span" className="mr-note-text">
                {tab === 'next' ? '이제 고칠 수 없어요 · 더 필요한 건 [다음 방문]에' : '없는 물건은 받는 날 사장님이 말씀드려요'}
              </AccessibleText>
            </div>
          ) : (
            <AccessibleText className="mr-note">{deadline || '받는 날 마트에서 결제해요'}</AccessibleText>
          )}
          <div className="mr-rows">
            {view.items.map((row) => (
              <div className={`mr-row${row.soldOut ? ' is-soldout' : ''}`} key={row.key}>
                <AccessibleText as="span" className="mr-row-name">{slotRowName(row)}</AccessibleText>
                <AccessibleText as="span" className="mr-row-qty">{qtyText(historyItemName(row), row.quantity)}</AccessibleText>{/* 왜(11/24): 계란은 「판」 */}
                <AccessibleText as="span" className="mr-row-won">{slotRowWon(row)}</AccessibleText>
              </div>
            ))}
          </div>
          <AccessibleText className="mr-sum">{`물건 ${summary?.kinds ?? 0}가지 · 예상 ${formatWon(total)}`}</AccessibleText>
          <BigPager page={view.page} count={view.count} onPage={onPage} />
        </>
      )}
      <div className="mr-actions">
        {canEdit ? <HelpPress className="mr-btn" label="주문 고치기" onActivate={onEdit} /> : null}
        <HelpPress className={`mr-btn is-primary${canEdit ? '' : ' is-wide'}`} label="닫기" onActivate={onClose} />
      </div>
    </>
  );
}

/**
 * 주문 고치기 팝업 — 다 고친 뒤 한 번에 저장(11/06 결정).
 * 숫자는 이 팝업 안에서만 바꾸고, [다 고쳤어요] → 「이대로 고칠까요?」 → 바뀐 줄만 서버에(onSave).
 * X 나 1에서 [−] → 묻지 않고 바로 「뺄 물건」 표시(되돌리기 가능 · 11/06 PM: 「뺄까요?」 창 뺌).
 * 실제로 빠지는 건 [다 고쳤어요] → 「이대로 고칠까요?」에서 한 번에.
 * [그만두기]·[+ 물건 더 담기] 는 고친 게 있으면 한 번 묻는다.
 */
function OrderEditPopup({ slot, groups, today, visitList, onSave, onClose, onAddMore }) {
  const rows = slotRows(groups, slot).filter((row) => !row.soldOut);
  const visitLocked = slotLocked(slot, visitList, today);
  const source = slot?.group ? visitWithLocalExtra(groups, slot.group) : { items: [] };
  // 왜: 서버가 거절할 줄(준비 완료·마트 전달 등)·별도 물품은 숫자만 보여 주고 버튼을 뺀다
  const editable = (row) => Boolean(row.sources?.length) && !isHistoryLineLocked(row, visitLocked, source.items);
  // 손으로 고친 줄만 적는다 { [key]: { qty, gone, stamp } } — stamp = 고칠 때의 서버 줄 모양(11/06 가드레일)
  const [edits, setEdits] = useState({});
  const [page, setPage] = useState(0);
  const [ask, setAsk] = useState(null); // { kind: 'save' } | { kind: 'discard' } | { kind: 'saveThenAdd' }
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState('');
  const view = pageWindow(rows, page, HISTORY_EDIT_PER_PAGE);
  // 왜: 같은 물건이 상태별로 두 줄(요청 접수 · 준비 완료)이면 서버에서 따로 고친다 → 이름 아래에 상태를 적어 구별한다
  const nameCount = rows.reduce((map, row) => map.set(slotRowName(row), (map.get(slotRowName(row)) || 0) + 1), new Map());
  const serverQty = (row) => Number(row.quantity) || 0;
  // 왜: 말로 주문이 바뀌어 서버 줄 모양이 달라졌으면 그 줄의 손 고침은 무시한다(말 = 가장 최근 뜻)
  const liveEdit = (row) => {
    const edit = edits[row.key];
    return edit && edit.stamp === historySourceStamp(row) ? edit : null;
  };
  const qtyOf = (row) => liveEdit(row)?.qty ?? serverQty(row);
  const isGone = (row) => Boolean(liveEdit(row)?.gone);
  const editRow = (row, patch) => setEdits((prev) => {
    const stamp = historySourceStamp(row);
    const base = prev[row.key]?.stamp === stamp ? prev[row.key] : { qty: serverQty(row), gone: false, stamp };
    return { ...prev, [row.key]: { ...base, ...patch } };
  });
  // 그사이 바뀐(또는 없어진) 줄의 손 고침 — 지우고 한 줄로 알린다
  const staleKeys = Object.keys(edits)
    .filter((key) => { const row = rows.find((item) => item.key === key); return !row || edits[key].stamp !== historySourceStamp(row); })
    .join('|');
  useEffect(() => {
    // 왜: 저장하는 동안은 서버를 다시 읽어 도장이 바뀌는 게 당연하다 → 저장이 끝난 뒤에만 알린다
    if (!staleKeys || busy) return;
    const gone = staleKeys.split('|');
    setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !gone.includes(key))));
    setAsk(null);
    setFail('주문이 바뀌었어요. 바뀐 숫자를 다시 확인해 주세요.');
  }, [staleKeys, busy]);
  const changes = rows
    .filter((row) => isGone(row) || qtyOf(row) !== serverQty(row))
    .map((row) => ({ row, next: isGone(row) ? 0 : qtyOf(row) }));
  const amountOf = (pick) => rows.reduce((sum, row) => {
    const qty = pick(row);
    return row.expected_unit_price == null ? sum : sum + Number(row.expected_unit_price) * qty;
  }, 0);
  const before = amountOf((row) => Number(row.quantity) || 0);
  const after = amountOf((row) => (isGone(row) ? 0 : qtyOf(row)));
  // 왜: 보기 화면과 같게 물건 가짓수로 센다(신라면 요청 접수·준비 완료 두 줄 = 1가지)
  const kinds = new Set(rows.filter((row) => !isGone(row)).map((row) => row.productKey)).size;
  // 줄을 「뺄 물건」으로 표시(서버에는 [다 고쳤어요] 때 0개로 보냄)
  const markRemoved = (row) => editRow(row, { gone: true });
  const setQty = (row, next) => {
    // 왜: 1에서 [−] 는 0개로 만들지 않고 「뺄 물건」으로 표시한다 — 저장 전이라 [되돌리기]로 바로 살릴 수 있어 따로 묻지 않는다(11/06 PM)
    if (next <= 0) { markRemoved(row); return; }
    editRow(row, { qty: Math.min(20, next) });
  };
  const save = async (thenAdd) => {
    if (busy) return;
    setBusy(true);
    setFail('');
    const result = await onSave(changes);
    setBusy(false);
    if (result?.ended) return;
    if (!result?.ok) { setAsk(null); setFail(result?.error || '고치지 못했어요. 다시 해 주세요.'); return; }
    if (thenAdd) onAddMore(); else onClose();
  };
  const changeLines = changes.map(({ row, next }) => (
    next === 0 ? `${slotRowName(row)} 빼기` : `${slotRowName(row)} ${qtyText(historyItemName(row), row.quantity)} → ${qtyText(historyItemName(row), next)}`
  ));
  return (
    <>
      <AccessibleText className={`mr-note mr-edit-note${fail ? ' is-error' : ''}`}>
        {fail || editUntilText(slot?.visit || slot?.group, visitList) || '받는 날 마트에서 결제해요'}
      </AccessibleText>
      <div className="me-rows">
        {view.items.map((row) => {
          const gone = isGone(row);
          const qty = qtyOf(row);
          const changed = !gone && qty !== (Number(row.quantity) || 0);
          return (
            <div className={`me-row${changed ? ' is-changed' : ''}${gone ? ' is-gone' : ''}`} key={row.key}>
              <span className="me-row-text">
                <AccessibleText as="span" className="me-row-name">{slotRowName(row)}</AccessibleText>
                {gone ? <AccessibleText as="span" className="me-row-sub">뺄 물건</AccessibleText> : null}
                {changed ? <AccessibleText as="span" className="me-row-sub">{`처음 ${qtyText(historyItemName(row), row.quantity)}`}</AccessibleText> : null}
                {!gone && !changed && nameCount.get(slotRowName(row)) > 1 ? (
                  <AccessibleText as="span" className="me-row-sub is-status">{row.status?.label || '요청 접수'}</AccessibleText>
                ) : null}
              </span>
              {gone ? (
                <HelpPress
                  className="mr-btn me-undo"
                  label="되돌리기"
                  onActivate={() => editRow(row, { gone: false })}
                />
              ) : editable(row) ? (
                <>
                  <HelpPress className="me-step" label="−" onActivate={() => setQty(row, qty - 1)} />
                  <AccessibleText as="span" className="me-count">{String(qty)}</AccessibleText>
                  <HelpPress className="me-step is-plus" label="+" disabled={qty >= 20} onActivate={() => setQty(row, qty + 1)} />
                  <HelpPress className="me-x" label="X" onActivate={() => markRemoved(row)} />
                </>
              ) : (
                <AccessibleText as="span" className="me-count is-fixed">{qtyText(historyItemName(row), qty)}</AccessibleText>
              )}
            </div>
          );
        })}
      </div>
      <AccessibleText className="mr-sum me-sum">
        {`물건 ${kinds}가지 · 예상 ${formatWon(after)}${changes.length ? ` (처음 ${formatWon(before)})` : ''}`}
      </AccessibleText>
      <HelpPress
        className="mr-btn me-add"
        label="+ 물건 더 담기"
        onActivate={() => (changes.length ? setAsk({ kind: 'saveThenAdd' }) : onAddMore())}
      />
      <BigPager page={view.page} count={view.count} onPage={setPage} />
      <div className="mr-actions">
        <HelpPress className="mr-btn" label="그만두기" onActivate={() => (changes.length ? setAsk({ kind: 'discard' }) : onClose())} />
        <HelpPress className="mr-btn is-primary" label="다 고쳤어요" onActivate={() => (changes.length ? setAsk({ kind: 'save' }) : onClose())} />
      </div>
      {ask?.kind === 'save' ? (
        <HistoryConfirm
          title="이대로 고칠까요?"
          lines={[...changeLines, `예상 ${formatWon(before)} → ${formatWon(after)}`]}
          no="더 고칠래요"
          yes="네, 고칠래요"
          busy={busy}
          onNo={() => setAsk(null)}
          onYes={() => save(false)}
        />
      ) : null}
      {ask?.kind === 'discard' ? (
        <HistoryConfirm
          title="고친 내용을 버릴까요?"
          lines={[`${changeLines.join(' · ')}가 없어져요`]}
          no="아니요"
          yes="네, 버릴래요"
          onNo={() => setAsk(null)}
          onYes={onClose}
        />
      ) : null}
      {ask?.kind === 'saveThenAdd' ? (
        <HistoryConfirm
          title="고친 내용을 먼저 저장할까요?"
          lines={['저장한 뒤 물건 고르기로 가요']}
          no="아니요"
          yes="네, 저장할래요"
          busy={busy}
          onNo={() => setAsk(null)}
          onYes={() => save(true)}
        />
      ) : null}
    </>
  );
}

function HistoryPanel({
  requests, today, visitList, failed, error, locked,
  tab, page, editing, onTab, onPage, onEdit, onEditClose, onSave, onAddMore, onClose,
}) {
  // 왜: 같은 날 신청이 여러 건이어도 방문 하나로 합친다(실서버는 이미 묶어 줌 · 목 서버 대비)
  const groups = mergeVisitsByDay(requests, visitList);
  const slots = pickThisNextVisits(groups, visitList, today);
  const current = tab === 'next' ? 'next' : 'this';
  const slot = current === 'next' ? slots[1] : slots[0];
  return (
    <div className="market-order-layer">
      {/* D-06 신청내역. Figma S-24t1~t4(보기) · S-24e1~e6(주문 고치기). */}
      {/* 왜: 26-ai-keyword-bar 3번(11/03) — D-06은 듣고, 말하면 칩만 펼친다 */}
      <div
        className="market-record-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-record-title"
        data-voice-allowed
        inert={locked ? '' : undefined}
      >
        <AccessibleText id="market-record-title" className="market-record-title">
          {editing && slot ? `${toKoreanDate(slot.day)} 주문 고치기` : '내 공동구매 신청내역'}
        </AccessibleText>
        {failed ? (
          <>
            <AccessibleText className="mr-note is-error">{error || '신청 내역을 불러오지 못했어요.'}</AccessibleText>
            <div className="mr-actions">
              <HelpPress className="mr-btn is-primary is-wide" label="닫기" onActivate={onClose} />
            </div>
          </>
        ) : editing && slot ? (
          <OrderEditPopup
            key={`${slot.day}:${editing}`}
            slot={slot}
            groups={groups}
            today={today}
            visitList={visitList}
            onSave={onSave}
            onClose={onEditClose}
            onAddMore={onAddMore}
          />
        ) : (
          <>
            {/* 왜: 탭 글자는 날짜 없이 「이번 방문」「다음 방문」만(11/06 결정) */}
            <div className="mr-tabs" role="tablist">
              {[['this', '이번 방문'], ['next', '다음 방문']].map(([key, label]) => (
                <HelpPress
                  key={key}
                  className={`mr-tab${current === key ? ' is-on' : ''}`}
                  label={label}
                  onActivate={() => onTab(key)}
                />
              ))}
            </div>
            <HistoryView
              slot={slot}
              tab={current}
              error={error}
              groups={groups}
              today={today}
              visitList={visitList}
              page={page}
              onPage={onPage}
              onEdit={onEdit}
              onClose={onClose}
            />
          </>
        )}
      </div>
    </div>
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
                {/* 왜(11/12 S-24p): 어르신이 고르는 기준은 물건 이름 → 번호·이름이 먼저 보이게 이름을 위로 */}
                <AccessibleText as="span" className="market-cancel-pick-item">{row.itemLabel}</AccessibleText>
                <AccessibleText as="span" className="market-cancel-pick-visit">{row.visitLabel}</AccessibleText>
              </span>
              <AccessibleText as="span" className="market-cancel-pick-amount">{row.amountLabel}</AccessibleText>
            </button>
          ))}
        </div>
        {/* 왜: 줄이 4개보다 적어도 쪽 넘김·[닫기]가 움직이지 않게 빈칸을 둔다 (11/12 큰글씨) */}
        <div className="market-cancel-pick-grow" aria-hidden="true" />
        {/* 왜: 한 쪽뿐이면 CartPager는 안 그린다. 높이 100 자리는 비워 두어 [닫기]가 여러 쪽일 때와 같은 자리에 있게 한다(11/01). */}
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

// what: 「물건」·「방문」처럼 무엇의 쪽인지 앞에 붙인다. 신청내역에서 쪽 넘김이 두 개일 때 구별하려고(11/06)
function CartPager({ page, count, onPage, what = '' }) {
  // 한 쪽에 다 들어가면 쪽 넘김을 그리지 않는다. 0쪽 표시를 막는다.
  if (count < 2) return null;
  return (
    <div className="market-cart-pager">
      <button type="button" className="market-cart-page" disabled={page <= 0} onClick={() => onPage(page - 1)}>이전</button>
      <span className="market-cart-page-now">{`${what ? `${what} ` : ''}${page + 1} / ${count}쪽`}</span>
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
  // 11/09 A안: 마감이 지난 방문은 「마감 7일 (토) 저녁 6시」 대신 마감됐다고만 적는다 (Figma 3107:23462)
  if (isVisitClosed(visit)) return `${visitDay} 방문 · 신청 마감됐어요`;
  return `${visitDay} 방문 · 마감 ${num('day')}일 (${kstWeek(due)}) ${hourPhrase(num('hour'))}`;
}

/**
 * 11/09 A안 — 이 방문이 더는 신청을 받지 않는지.
 * 왜: 마감 전 방문이 하나도 없으면 불러오기가 마감 지난 방문을 그대로 띄워,
 *     물건을 골라도 담기에서 「요청 받는 방문 없음」(VISIT_NOT_OPEN)으로 막혔다(11/09 시험).
 * 서버가 닫은 방문(OPEN 아님)이거나 마감 시각이 지났으면 닫힌 것으로 본다. 마감 값이 없으면 열린 것으로 둔다.
 */
export function isVisitClosed(visit, now = Date.now()) {
  if (!visit) return false;
  const code = visit.status?.code;
  if (code && code !== 'OPEN') return true;
  if (!visit.order_deadline_at) return false;
  const due = new Date(visit.order_deadline_at);
  return !Number.isNaN(due.getTime()) && now >= due.getTime();
}

/**
 * 11/18 — 지금 신청을 받는 방문이 하나도 없는지 (D-01 「지금은 신청 받는 날이 없어요」 창 기준).
 * 왜: 방문 날짜까지 지나면 서버(/api/market/visits)가 그 방문을 목록에서 빼서 빈 목록이 온다.
 *     isVisitClosed(null)은 false 라서 창이 안 뜨고 상품 목록이 그대로 보였다(담아도 저장 안 됨).
 * - 방문이 없으면 → 없음(true)
 * - 고른 방문이 열려 있으면 → 있음(false)
 * - 고른 방문은 닫혔어도 목록에 열린 방문이 있으면 → 있음(false). 마감 타이머가 곧 그 방문으로 다시 읽는다.
 */
export function hasNoOpenVisit(visit, visitList = [], now = Date.now()) {
  if (!visit) return true;
  if (!isVisitClosed(visit, now)) return false;
  return !(visitList || []).some((item) => item && !isVisitClosed(item, now));
}

/**
 * 11/18 — 고른 방문의 신청 마감까지 남은 시간(ms).
 * 마감 값이 없거나, 이미 지났거나, 너무 멀면(setTimeout 한도 약 24.8일) null — 타이머를 걸지 않는다.
 */
export function msUntilDeadline(visit, now = Date.now()) {
  if (!visit?.order_deadline_at) return null;
  const due = new Date(visit.order_deadline_at).getTime();
  if (Number.isNaN(due)) return null;
  const wait = due - now;
  // 왜: setTimeout 은 2^31-1ms 를 넘기면 기다리지 않고 바로 실행돼 버린다
  if (wait <= 0 || wait > 2147483647 - 1000) return null;
  return wait;
}

/** 「7일 (토) 저녁 6시」 — 마감 안내 창 본문에 쓴다. 값이 이상하면 빈 글자. */
export function deadlineDayHour(iso) {
  if (!iso) return '';
  const due = new Date(iso);
  if (Number.isNaN(due.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    hour: 'numeric',
    hourCycle: 'h23',
    day: 'numeric',
  }).formatToParts(due);
  const num = (type) => Number(parts.find((part) => part.type === type)?.value);
  return `${num('day')}일 (${kstWeek(due)}) ${hourPhrase(num('hour'))}`;
}

// D-01 물건 고르기 한 쪽에 보이는 물건 수 (11/06 큰글씨 A안)
const PICK_PAGE_SIZE = 4;

/** 노란 칸 글자(회원). 지난번 물건이 있을 때만 버튼을 보여 준다.
 * 왜: 11/13 결정 — 품목 이름을 늘어놓으면 칸을 넘쳐 잘린다. 버튼 이름만 적고,
 * 누르면 지난번 물건이 그대로 장바구니에 담긴다(담기는 목록은 reorderPlan 그대로). */
function reorderYellowText(plan) {
  if (!plan?.lines?.length) return '';
  return '지난번 물건 그대로 담기';
}

function CategoryTile({ item, onPick, empty }) {
  const { pressed, handlers } = usePressFeedback(() => onPick(item.key));
  return (
    <button type="button" className={`market-pick-cat${pressed ? ' is-pressed' : ''}`} {...handlers}>
      {/* 11/06 큰글씨 A안(Figma S-19c): 분류 이름 위 · 예시 물건 아래 한 줄 · 오른쪽에 › */}
      <span className="market-pick-cat-copy">
        <span className="market-pick-cat-name">{item.label}</span>
        <span className="market-pick-cat-sample">{item.sample.replace(/\n/g, '')}</span>
      </span>
      {/* 눌러 보기 전에 없음을 알린다. 칸은 남겨 음성으로 분류를 말해도 같은 안내가 나오게 한다. */}
      {empty ? <span className="market-pick-cat-empty">이번엔 없어요</span> : null}
      <span className="market-pick-cat-go" aria-hidden="true">›</span>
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
  // 왜(11/25 AI 합의): 「라면 있어?」로 찾은 상품 ID(읽어 준 순서). 있으면 분류 대신 이 상품만 보여 준다. null = 분류 화면
  const [marketSearch, setMarketSearch] = useState(readMarketSearch);
  // 11/06 신청내역 b안 — 목록은 보기만, 고치기는 주문 고치기 팝업에서 한 번에 저장(옛 줄별 바로 저장·S-24x 빼기 확인은 지움)
  const [cartPage, setCartPage] = useState(0);
  const [confirmPage, setConfirmPage] = useState(0);
  const [cartRemove, setCartRemove] = useState(null);
  // 신청내역은 방문 목록과 그 방문의 상세를 같은 팝업에서 가른다.
  const [historyFocus, setHistoryFocus] = useState(null); // 왜(11/06): 신청내역 탭 'this' | 'next' 로 쓴다
  const [historyEditing, setHistoryEditing] = useState(0); // 0 = 보기 화면, 그 밖 = 주문 고치기 팝업(열 때마다 새 번호 → 고친 숫자 초기화)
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
  // 11/18: 신청 마감 시각이 지나면 1씩 올려, 방문 목록·장바구니만 다시 읽는다(신청내역 쪽은 건드리지 않음)
  const [deadlineTick, setDeadlineTick] = useState(0);

  const screen = SCREENS[mode] || 'D-01';
  const member = isMember();

  useEffect(() => {
    // 왜: 화면마다 MarketHomeScreen 이 새로 생기고, 개발 모드는 붙였다 떼었다를 한 번 더 한다.
    //     「장바구니가 아닌 공동구매 화면에 들어옴」 = 장바구니를 떠났다는 뜻이고, 두 번 해도 결과가 같다
    if (mode === 'cart') return;
    const saved = readMarketCart();
    // 옛 저장값 정리용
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
    // 11/25 Back 시험: 말로 담은 물건을 물품 고르기(D-01) 「지금까지 고른 물건」 띠에 바로 보이게 한다.
    // 왜: AI 는 서버 장바구니에 바로 담는데, D-01 은 처음 열 때만 서버 장바구니를 읽어 띠 숫자가 그대로였다.
    //     reloadKey 로 화면 전체를 다시 읽으면 「무엇을 사실까요?」 안내를 다시 읽어 AI 답과 겹친다.
    //     그래서 장바구니 하나만 다시 읽는다 (방문·상품 목록·쪽·고른 분류는 그대로).
    if (mode !== 'catalog') return undefined;
    let alive = true;
    const sync = async () => {
      if (!isMember()) return;
      // 터치로 고른 수량을 아직 보내는 중이면 그게 끝난 뒤 읽는다 (보내기 전 숫자로 되돌아가지 않게)
      await Promise.all(Object.values(qtyChainRef.current));
      // 저장 여부 모름(다시 확인 팝업) 처리 중이면 그쪽이 서버와 맞춘다 — 여기서 덮지 않는다
      if (!alive || unsureRef.current.size) return;
      const visitId = readMarketCart().visitId || visit?.visit_id;
      if (!visitId) return;
      try {
        const remote = await getMarketCart(visitId);
        if (!alive) return;
        const next = applyServerCart(readMarketCart(), remote);
        // 왜: 서버 수량이 새 기준이다. 다음 터치 실패 때 이 수량으로 되돌린다.
        savedQtyRef.current = { ...(next.qtys || {}) };
        saveMarketCart(next);
        setCart(next);
      } catch (err) {
        if (!alive || isSessionEnded(err)) return;
        // 읽기 실패는 띠만 그대로다. 주문에는 영향이 없어 안내 창은 띄우지 않는다.
        console.warn('말로 담은 뒤 장바구니를 다시 읽지 못했어요.', err);
      }
    };
    const off = on(MARKET_CART_SYNC, () => { sync(); });
    return () => {
      alive = false;
      off();
    };
  }, [mode, visit]);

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

  useEffect(() => {
    // 왜: 신청내역에 새로 들어오면 가장 가까운 방문 하나만 펼친 처음 모양으로(11/06)
    if (mode === 'history') {
      // 왜: 신청내역에 새로 들어오면 [이번 방문] 탭 · 보기 화면부터(11/06)
      setHistoryFocus(null);
      setHistoryPage(0);
      setHistoryEditing(0);
    }
  }, [mode]);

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

  useEffect(() => {
    // 왜(11/25): AI 가 새 검색 결과를 주거나(REFRESH), [뒤로]·말 「장터 물건 보여줘」로 검색이 지워지면(pick-back) 다시 읽는다.
    //   새 목록은 1쪽부터, 분류도 AI 쪽에서 비웠으니 장바구니(분류) 값도 다시 읽는다
    const onSearch = () => {
      setMarketSearch(readMarketSearch());
      setCart(readMarketCart());
      setPage(0);
    };
    window.addEventListener(MARKET_SEARCH_REFRESH, onSearch);
    window.addEventListener('kiosk-market-pick-back', onSearch);
    return () => {
      window.removeEventListener(MARKET_SEARCH_REFRESH, onSearch);
      window.removeEventListener('kiosk-market-pick-back', onSearch);
    };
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
  }, [reloadKey, deadlineTick]);

  useEffect(() => {
    // 11/18: 예) 20일 방문은 18일 저녁 6시 마감 → 6시 1분부터 담는 물건은 다음 방문 장바구니로.
    // 왜: 5시 59분에 화면을 열어 두면 화면은 20일 방문을 계속 붙들고 있다.
    //     서버는 다음 방문에 담아도 화면 안내 줄은 20일로 남고, 다음 방문이 있는데도 마감 창이 뜰 수 있다.
    //     마감 1초 뒤에 방문 목록·장바구니를 다시 읽으면 다음 방문으로 넘어간다
    //     (서버가 장바구니 조회 때 마감 지난 장바구니를 다음 방문으로 옮겨 준다 — _roll_expired_carts).
    // 물건 고르기·장바구니 화면에서만 건다. 신청 확인·신청내역 중에는 다시 읽지 않는다.
    if (mode !== 'catalog' && mode !== 'cart') return undefined;
    const wait = msUntilDeadline(visit);
    if (wait == null) return undefined;
    const timer = window.setTimeout(() => setDeadlineTick((tick) => tick + 1), wait + 1000);
    return () => window.clearTimeout(timer);
  }, [mode, visit]);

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
    // 왜(11/25): 분류 버튼·[전체 보기](key '')를 누르면 손으로 누른 쪽이 이긴다 — 찾은 물건 목록을 버린다
    clearMarketSearch();
    setMarketSearch(null);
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
    // 왜(INT-007 11/10): 이 경로도 recheckOrder 를 쓰므로, 적어 둔 옛 줄 번호는 새 주문으로 세지 않는다.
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
      // 왜(INT-007 11/10): 보내기 전에 있던 줄 번호를 적어 둔다. 이 조회가 실패하면 아직 주문을 보내지 않았으므로 저장 확인이 아니다.
      const before = await getMyMarketRequests({ visit_id: visit.visit_id });
      const beforeGroup = (before?.visits ?? before?.requests ?? []).find((item) => item.visit_id === visit.visit_id);
      const beforeIds = (beforeGroup?.items || []).map((row) => row.item_id).filter(Boolean);
      pending = { kind: 'order', cartId, visitId: visit.visit_id, keys: orderKeys(lines, extraName), beforeIds };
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

  // 주문 고치기 [네, 고칠래요] — 바뀐 줄만 PATCH(수량 · 0 = 빼기). 하나라도 실패하면 어떤 줄인지 알려 준다(11/06)
  const saveHistoryEdits = async (changes) => {
    setError('');
    // 가드레일(11/06): 보내기 전에 서버 최신 신청을 다시 받아, 고칠 줄이 그사이(말 등으로) 바뀌었으면 저장하지 않는다
    try {
      const fresh = await getMyMarketRequests();
      const groups = fresh?.visits ?? fresh?.requests ?? [];
      if (changes.some(({ row }) => historySourcesMoved(groups, row))) {
        setRequests(groups); // 팝업이 새 숫자로 다시 그려지고, 바뀐 줄의 손 고침은 버려진다
        return { ok: false, moved: true, error: '주문이 바뀌었어요. 바뀐 숫자를 다시 확인해 주세요.' };
      }
    } catch (err) {
      if (isSessionEnded(err)) return { ok: false, ended: true };
      if (needsIdentity(err)) {
        reopenIdentity('D-06');
        return { ok: false, ended: true };
      }
      // 다시 읽지 못하면 서버의 버전 검사(VERSION_CONFLICT)에 맡긴다
    }
    const failedNames = [];
    let conflict = false;
    for (const { row, next } of changes) {
      try {
        // eslint-disable-next-line no-await-in-loop -- 왜: 같은 주문 줄의 버전이 엉키지 않게 한 줄씩 보낸다
        await syncHistoryQuantity(row, next);
      } catch (err) {
        if (isSessionEnded(err)) return { ok: false, ended: true };
        if (needsIdentity(err)) {
          reopenIdentity('D-06');
          return { ok: false, ended: true };
        }
        if (err?.code === 'VERSION_CONFLICT') conflict = true; // 보내는 사이 바뀜
        failedNames.push(historyItemName(row));
      }
    }
    try {
      const data = await getMyMarketRequests();
      setRequests(data?.visits ?? data?.requests ?? []);
    } catch {
      // 다시 읽지 못하면 다음에 들어올 때 맞춰진다
    }
    if (conflict) return { ok: false, moved: true, error: '주문이 바뀌었어요. 바뀐 숫자를 다시 확인해 주세요.' };
    if (failedNames.length) return { ok: false, error: `${failedNames.join(', ')}은 고치지 못했어요. 다시 해 주세요.` };
    return { ok: true };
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
      // 왜(INT-007 11/10): 이 방문만 다시 읽고, 보내기 전에 적어 둔 줄은 뺀 뒤 새 줄만 저장됨으로 본다.
      check: async () => findSavedOrder(
        await getMyMarketRequests({ visit_id: pending.visitId }),
        pending.visitId,
        pending.keys,
        pending.beforeIds,
      ),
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
  // 고른 분류의 상품만 한 쪽에 4개씩 보여 준다.
  // 왜: 11/06 큰글씨 A안 — 신청내역과 같은 줄 모양으로 글씨를 키우면서 6개 → 4개(Figma S-19a·S-19b)
  // 왜(11/25 AI 합의): 찾은 물건이 있으면 분류 대신 그 상품만, AI 가 읽어 준 순서 그대로(다시 정렬하지 않는다).
  //   가격 없는 상품은 catalogProducts 에서 이미 빠진다 — AI 도 같은 기준(isPricedProduct)으로 읽지 않는다(11/25 회신)
  const searchedProducts = marketSearch ? productsByIds(marketSearch.ids, catalogProducts) : null;
  const pickedProducts = searchedProducts
    ?? catalogProducts.filter((product) => categoryOf(product) === pickCategory);
  const pageCount = Math.max(1, Math.ceil(pickedProducts.length / PICK_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleProducts = pickedProducts.slice(safePage * PICK_PAGE_SIZE, safePage * PICK_PAGE_SIZE + PICK_PAGE_SIZE);
  const visibleKey = mode === 'catalog' && searchedProducts?.length ? visibleProducts.map((product) => product.product_id).join(',') : '';
  useEffect(() => {
    // 왜(11/25 AI 확인 3): 찾은 물건 목록이 떠 있을 때만 「두 번째 거」를 지금 쪽 기준으로 세게 visible_ids 를 보낸다.
    //   일반 분류 목록은 AI 가 필요 없다고 해서 보내지 않는다. page 는 0부터(E-06 과 같음)
    if (!visibleKey) {
      clearVisibleList('D-01');
      return undefined;
    }
    setVisibleList({ screen: 'D-01', ids: visibleKey.split(','), page: safePage, pageCount });
    return () => clearVisibleList('D-01');
  }, [visibleKey, safePage, pageCount]);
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
  // 왜(11/24): 「총 N개」 합계를 뺐다 — 계란 「판」과 다른 물건 「개」를 한 숫자로 더하지 않는다(cartPieces 삭제)
  const cartView = pageWindow(lines, cartPage, CART_PAGE_SIZE);
  // 신청 확인도 스크롤 없이, 장바구니와 같이 한 쪽에 4줄만 보여 준다.
  const confirmView = pageWindow(lines, confirmPage, CART_PAGE_SIZE);
  const cartPriceNote = `가격은 조금 달라질 수 있어요${asOf ? ` · ${asOf} 기준` : ''}`;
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
      await openCart();
    } finally {
      reorderBusyRef.current = false;
      setReorderBusy(false);
    }
  };
  const { pressed: reorderPressed, handlers: reorderHandlers } = usePressFeedback(reorderLast);
  const cartSpeech = [
    '장바구니',
    `물건 ${lines.length}가지, 총 예상 금액 ${formatWon(totals.amount)}`,
  ];
  useSpokenLines(mode === 'cart' && !cartRemove, cartSpeech);
  const catalogEmpty = mode === 'catalog' && loaded && !failed && isCatalogEmpty(products);
  // 11/09 A안: 신청 받는 방문이 없으면(마감 지남·서버가 닫음) 고르기 대신 마감 안내 창을 띄운다.
  // 11/18: 방문 날짜까지 지나 서버가 빈 목록을 줄 때(visit 없음)도 띄운다 — hasNoOpenVisit
  const visitClosed = mode === 'catalog' && loaded && !failed && hasNoOpenVisit(visit, visitList);
  // 분류를 고르는 단계만 제목을 읽는다. 상품 목록은 읽지 않는다. 마감 안내 창이 뜨면 창이 대신 읽는다.
  useSpokenLines(mode === 'catalog' && loaded && !failed && !catalogEmpty && !visitClosed && !pickCategory && !marketSearch, ['무엇을 사실까요?', guide].filter(Boolean));
  useSpokenLines(failed && mode === 'history' && !error, ['신청 내역을 불러오지 못했어요.']);

  const categoryEmpty = mode === 'catalog' && Boolean(pickCategory) && loaded && !failed && !catalogEmpty && pickedProducts.length === 0;
  // 실패가 전체 없음보다, 전체 없음이 빈 분류보다 먼저다. 불러오는 중에는 없음 카드를 띄우지 않는다.
  const loadFailed = failed && mode === 'catalog';
  // 11/09: 마감(closed)은 상품 없음보다 먼저 — 상품이 있어도 담을 수 없기 때문
  // 왜(11/25 부탁 c): 찾았는데 0건([])이면 「찾는 물건이 없어요」 + [전체 보기]. 빈 분류(gap)와 같은 자리의 카드
  const searchEmpty = mode === 'catalog' && Boolean(marketSearch) && loaded && !failed && !catalogEmpty && searchedProducts.length === 0;
  const stateKind = loadFailed ? 'fail' : visitClosed ? 'closed' : catalogEmpty ? 'none' : searchEmpty ? 'notfound' : categoryEmpty ? 'gap' : null;
  // 왜(11/25 부탁 d): 찾은 물건이면 쪽 글자도 「찾은 물건 1 / 2쪽」 — 분류 목록(「채소 1 / 2쪽」)과 구별한다
  const pickedLabel = searchedProducts ? '찾은 물건' : (MARKET_CATEGORIES.find((item) => item.key === pickCategory)?.label || '');
  const gapBody = `이번 방문에는 ${categoryPhrase(pickedLabel)} 물건이 없어요.\n다른 분류를 골라 주세요.`;
  const noneBody = '지금은 방문 상품이 없어요.\n정해지면 보여 드릴게요.';
  const failBody = '방문 일정과 상품을 불러오지 못했어요.\n잠시 뒤 다시 시도해 주세요.';
  // 11/09 A안 본문 — 「11월 10일 (화) 방문은 / 7일 (토) 저녁 6시에 마감됐어요. / 다음 방문이 정해지면 담을 수 있어요.」
  const closedVisitDay = visit?.visit_date ? dayPhrase(visit.visit_date) : '';
  const closedDue = deadlineDayHour(visit?.order_deadline_at);
  const closedBody = [
    closedVisitDay ? `${closedVisitDay} 방문은` : '이번 방문은',
    closedDue ? `${closedDue}에 마감됐어요.` : '신청이 마감됐어요.',
    '다음 방문이 정해지면 담을 수 있어요.',
  ].join('\n');

  return (
    <PhotoShell
      scene="market"
      screen={screen}
      member={member}
      menuBlur
      // 왜(11/25 부탁 d): 찾은 물건 목록이면 제목도 바꿔 분류 화면과 구별한다(자리·크기는 그대로)
      title={mode === 'history' ? '내 공동구매 신청내역' : searchedProducts?.length ? '찾은 물건' : '무엇을 사실까요?'}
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
          {/* 실시간 장바구니 — 11/06 큰글씨 A안: 신청내역 「받아요」 머리와 같은 청록 띠.
              왜: 11/03 결정으로 「신청 확인」 자리에 예상 금액을 둔다(회원·비회원 같음). 말로 담아도 lines 가 바뀌어 바로 다시 그린다. */}
          <div className="market-pick-bag">
            <div className="market-pick-bag-left">
              {/* 11/13 결정: 가짓수만 보여 준다. 품목 줄(「대파 1단 1개 · …」)은 뺐다.
                  고른 물건이 없으면 숫자 없이 「지금까지 고른 물건」만((가)안). 예상 금액은 오른쪽에 그대로 */}
              <span className="market-pick-bag-title">{lines.length ? `지금까지 고른 물건 ${lines.length}가지` : '지금까지 고른 물건'}</span>
            </div>
            <div className="market-pick-bag-right">
              <span className="market-pick-bag-est">예상</span>
              <span className="market-pick-amount">{formatWon(totals.amount)}</span>
            </div>
          </div>
          {member && reorderPlan?.lines.length ? (
            <button
              type="button"
              className={`market-pick-yellow is-member is-button${reorderPressed ? ' is-pressed' : ''}${reorderBusy ? ' is-busy' : ''}`}
              aria-label="지난번 물건 그대로 담기"
              disabled={reorderBusy}
              {...reorderHandlers}
            >
              {yellow}
            </button>
          ) : !member && yellow ? (
            <p className="market-pick-yellow">{yellow}</p>
          ) : null}
          {(pickCategory || searchedProducts?.length) && !categoryEmpty && !searchEmpty && !catalogEmpty && !loadFailed ? (
            <>
              {/* 11/06 큰글씨 A안: 신청내역과 같은 줄 — 왼쪽 이름·예상 가격, 오른쪽 −·수량·+ · 고른 줄은 연초록 */}
              <div className="market-pick-list">
                {visibleProducts.map((product) => {
                  const qty = Number(cart.qtys?.[product.product_id] || 0);
                  return (
                    <article className={`market-pick-row${qty > 0 ? ' is-picked' : ''}`} key={product.product_id}>
                      <div className="market-pick-row-copy">
                        <AccessibleText className="market-pick-name">{catalogTitle(product)}</AccessibleText>
                        <AccessibleText className="market-pick-price">{`예상 ${formatWon(catalogUnitPrice(product))}`}</AccessibleText>
                      </div>
                      <QtyStepper className="market-pick-qty" value={qty} onChange={(next) => setQty(product.product_id, next)} />
                    </article>
                  );
                })}
              </div>
              <div className="market-pick-pager">
                <button type="button" className="market-pick-page" disabled={safePage === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>이전</button>
                {/* 왜: 분류를 먼저 고르니 지금 어느 분류인지 쪽 글자에 같이 적는다(「채소 1 / 2쪽」) */}
                <span className="market-pick-page-now">{`${pickedLabel} ${safePage + 1} / ${pageCount}쪽`}</span>
                <button type="button" className="market-pick-page" disabled={safePage >= pageCount - 1} onClick={() => setPage((current) => current + 1)}>다음</button>
              </div>
            </>
          ) : pickCategory || marketSearch ? null : (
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
            <HelpPress className="market-pick-action is-main" label="고른 물건 확인하기" disabled={totals.count === 0 && unsureRef.current.size === 0} onActivate={openCart} />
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
          {stateKind === 'notfound' ? (
            <MarketStateCard
              title="찾는 물건이 없어요"
              body={'이번 방문 물건에는 없어요.\n[전체 보기]로 분류를 골라 보세요.'}
              // 왜: AI 가 방금 「해당 물건은 장터에 들어와있지 않아요.」라고 읽었다 — 카드가 또 읽으면 같은 말이 두 번 나온다
              spoken={[]}
              actions={[{ label: '전체 보기', onActivate: () => chooseCategory('') }]}
            />
          ) : null}
          {stateKind === 'closed' ? (
            <MarketStateCard
              title="지금은 신청 받는 날이 없어요"
              body={closedBody}
              spoken={['지금은 신청 받는 날이 없어요', ...closedBody.split('\n')]}
              actions={[
                // 이미 낸 신청은 볼 수 있게 — 비회원이면 goIfMember 가 본인 확인부터 연다
                { label: '내 신청내역', onActivate: () => goIfMember('D-06', { entry: 'market' }) },
                { label: '처음으로', onActivate: () => goToScreen('A-05') },
              ]}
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
            <>
            {/* 11/13: 흐림막은 헤더 아래(top 258)부터 깔린다 — 공통 헤더를 가리지 않게 (Figma 764:5362) */}
            <div className="market-cart-layer">
              {/* 왜: 26-ai-keyword-bar.mdc 3번 — 장바구니는 말로 물건을 담는 곳(10/29 결정) */}
              <div className="market-cart-popup" role="dialog" aria-modal="true" aria-label="장바구니" data-voice-allowed>
                <AccessibleText className="market-cart-title">장바구니</AccessibleText>
                {/* 방문 일정이 없으면 글자는 비우고 자리(41)만 남긴다 — 물건 목록·쪽 넘김이 Figma 자리에서 안 움직이게 (11/13) */}
                {guide ? <AccessibleText className="market-cart-guide">{guide}</AccessibleText> : <div className="market-cart-guide-slot" aria-hidden="true" />}
                {lines.length === 0 ? (
                  <div className="market-cart-empty">
                    <AccessibleText className="market-cart-empty-title">담은 물건이 없어요</AccessibleText>
                    <HelpPress className="market-cart-empty-go" label="물건 고르러 가기" onActivate={() => goToScreen('D-01')} />
                  </div>
                ) : (
                  <div className="market-cart-list">
                    {cartView.items.map((line) => (
                      <MarketLineCard
                        key={line.product.product_id}
                        size="big"
                        name={catalogTitle(line.product)}
                        unitPrice={line.unit}
                        quantity={line.quantity}
                        busy={busy}
                        onChange={(next) => setQty(line.product.product_id, next)}
                        onRemove={() => setCartRemove(line)}
                      />
                    ))}
                  </div>
                )}
                {/* 10/27 스위치 — 꺼지면 6fc8a00 과 같음. extraLabel 이 비어 칩을 안 그린다. */}
                {extraLabel ? (
                  <div className="market-chip-row">
                    <span className="market-chip">별도 물품 1건 · {extraLabel}</span>
                    <AccessibleText className="market-chip-note">가격은 나중에 정해져요</AccessibleText>
                  </div>
                ) : null}
                {/* 왜: 물건 수가 달라도 쪽 넘김·합계·버튼이 같은 높이에 오게 빈칸이 늘어난다 */}
                <div className="market-cart-grow" />
                {/* 왜: 한 쪽뿐이면 넘김 버튼은 안 그리되 높이 100 자리는 비워 둔다 */}
                {lines.length > 0 ? (
                  <div className="market-cart-pager-slot">
                    <CartPager page={cartView.page} count={cartView.count} onPage={setCartPage} />
                  </div>
                ) : null}
                <div className="market-cart-sum">
                  <div className="market-cart-sum-left">
                    {/* 왜(11/24 PM·FE 결정): 계란 「판」과 다른 물건 「개」가 섞여 「총 N개」를 뺐다 — 가짓수만 */}
                    <AccessibleText className="market-cart-sum-count">{`물건 ${lines.length}가지`}</AccessibleText>
                    <AccessibleText className="market-cart-sum-pay">결제는 받을 때 해요</AccessibleText>
                  </div>
                  <div className="market-cart-sum-right">
                    <AccessibleText className="market-cart-sum-label">총 예상</AccessibleText>
                    <AccessibleText className="market-cart-sum-won">{formatWon(totals.amount)}</AccessibleText>
                  </div>
                </div>
                <AccessibleText className="market-cart-price-note">{cartPriceNote}</AccessibleText>
                {error && mode === 'cart' ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
                <div className="market-cart-actions">
                  <HelpPress className="market-cart-back" label="계속 고르기" onActivate={() => goToScreen('D-01')} />
                  <HelpPress className="market-cart-next" label="확인으로 이동" disabled={lines.length === 0 && !extraLabel} onActivate={goConfirm} />
                </div>
              </div>
            </div>
              {/* 왜: 「뺄까요?」 카드는 화면 기준 자리(흐림 0,258 · 카드 y640)를 쓴다.
                  흐림막 안에 두면 흐림막이 내려간 258px 만큼 같이 밀려서 밖(형제)으로 꺼냈다(11/13) */}
              {cartRemove ? (
                <MarketRemoveConfirm
                  name={catalogTitle(cartRemove.product)}
                  quantity={cartRemove.quantity}
                  hint="장바구니에서 빠져요"
                  big // 11/12 큰글씨 카드 (Figma S-20x)
                  busy={busy}
                  onCancel={() => setCartRemove(null)}
                  onConfirm={() => {
                    setQty(cartRemove.product.product_id, 0);
                    setCartRemove(null);
                  }}
                />
              ) : null}
            </>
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
                <div className="market-order-lines">
                  {confirmView.items.map((line) => (
                    <div className="market-order-row" key={line.product.product_id}>
                      <div className="market-order-copy">
                        <AccessibleText as="span" className="market-order-name">{catalogTitle(line.product)}</AccessibleText>
                        {/* 왜: 1개면 오른쪽 금액과 같은 값이 두 번 보여 개당 줄을 뺀다 */}
                        {line.quantity >= 2 && line.unit != null ? (
                          <AccessibleText as="span" className="market-order-each">{`${countUnitOf(line.product)}당 ${formatWon(line.unit)}`}</AccessibleText>
                        ) : null}
                      </div>
                      <AccessibleText as="span" className="market-order-qty">{qtyText(line.product, line.quantity)}</AccessibleText>
                      <AccessibleText as="span" className="market-order-won">{formatWon(line.amount)}</AccessibleText>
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
                {/* 왜: 물건 수가 달라도 쪽 넘김·합계·버튼이 같은 높이에 오게 빈칸이 늘어난다 */}
                <div className="market-order-grow" />
                {/* 10/29 쪽 넘김 자리 고정 — 한 쪽뿐이라 버튼이 없어도 높이 100 자리는 비워 둔다. */}
                <div className="market-order-pager-slot">
                  <CartPager page={confirmView.page} count={confirmView.count} onPage={setConfirmPage} />
                </div>
                {error ? <AccessibleText className="market-order-error">{error}</AccessibleText> : null}
                <div className="market-order-total">
                  <div className="market-order-total-left">
                    {/* 왜(11/24): 장바구니와 같이 가짓수만 */}
                    <AccessibleText as="span" className="market-order-total-count">{`물건 ${lines.length}가지`}</AccessibleText>
                    <AccessibleText as="span" className="market-order-total-pay">결제는 받을 때 마트에서 해요</AccessibleText>
                  </div>
                  <div className="market-order-total-right">
                    <AccessibleText as="span" className="market-order-total-label">총 예상</AccessibleText>
                    <AccessibleText as="span" className="market-order-total-won">{formatWon(totals.amount)}</AccessibleText>
                  </div>
                </div>
                {/* 11/13: 장바구니와 같은 문구 — 상품 가격 기준 날짜가 있으면 「· ○월 ○일 기준」을 붙인다 (Figma S-22·S-23) */}
                <AccessibleText className="market-order-note">{cartPriceNote}</AccessibleText>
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
              {/* 11/12 큰글씨 (Figma S-23): 완료 표시를 맨 위 가운데로, 방문일은 청록 띠, [내 주문 보기]가 다음 할 일(청록) */}
              <div className="market-done-card" role="dialog" aria-modal="true" aria-labelledby="market-done-title">
                <img className="market-done-mark" src={doneMark} alt="" />
                <AccessibleText id="market-done-title" className="market-done-title">주문이 접수되었어요</AccessibleText>
                <AccessibleText className="market-done-count">{doneNote}</AccessibleText>
                {doneVisit ? <span className="market-done-badge">{doneVisit}</span> : null}
                {/* 11/13: 장바구니와 같은 문구 — 상품 가격 기준 날짜가 있으면 「· ○월 ○일 기준」을 붙인다 (Figma S-22·S-23) */}
                <AccessibleText className="market-done-price">{cartPriceNote}</AccessibleText>
                <div className="market-done-actions">
                  {/* 왜: 흐름상 다음 단계가 신청내역 확인이라 [내 주문 보기]를 청록으로 (11/06 흐름) */}
                  <HelpPress className="market-done-btn is-main" label="내 주문 보기" onActivate={() => goToScreen('D-06')} />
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
                locked={Boolean(aiCancel)}
                tab={historyFocus}
                page={historyPage}
                editing={historyEditing}
                onTab={(key) => { setHistoryFocus(key); setHistoryPage(0); setError(''); }}
                onPage={setHistoryPage}
                onEdit={() => { setError(''); setHistoryEditing(Date.now()); }}
                onEditClose={() => { setHistoryEditing(0); setHistoryPage(0); }}
                onSave={saveHistoryEdits}
                onAddMore={() => { setHistoryEditing(0); goToScreen('D-01'); }}
                // 왜(11/18 FE-F27 캡처 25·26): [닫기]는 [뒤로]와 같다. D-00·D-01에서 열면 그 화면, 그 밖은 D-00.
                onClose={() => goToScreen(marketHistoryBack())}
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
                // 11/12 큰글씨 카드 (Figma S-24-C). 잠금·음성 처리는 예전 그대로.
                // 왜: 확인 팝업은 듣지 않는다(data-voice-allowed 없음). 대신 동그라미는 보인다(data-keyword-icon, 11/03)
                <MarketNoticeCard
                  title="이 주문을 정말 취소할까요?"
                  titleId="market-cancel-title"
                  // 왜: 날짜로 목록을 다시 찾지 않고, 검증 때 고정한 표시값만 보여 준다. 방문·물건 한 줄, 금액 다음 줄
                  body={[[aiCancel.visit, aiCancel.item].filter(Boolean).join(' · '), aiCancel.amountLabel].filter(Boolean).join('\n')}
                  caption="취소하면 목록에서 빠져요"
                  dialogProps={{ 'data-keyword-icon': '' }}
                  actions={[
                    {
                      label: '아니요',
                      disabled: aiCancelBusy || historyLoading,
                      onActivate: () => {
                        if (aiCancelLockRef.current || aiCancelBusy || historyLoading) return;
                        aiCancelLockRef.current = true;
                        setAiCancelBusy(true);
                        pendingCancelRef.current = null;
                        clearAiHandoff();
                        setAiCancel(null);
                        emit(AI_REPLY, { text: '아니요' });
                        unlockAiCancel();
                      },
                    },
                    {
                      label: '네, 취소할래요',
                      main: true,
                      disabled: aiCancelBusy || historyLoading,
                      onActivate: () => {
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
                      },
                    },
                  ]}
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
            variant="market" // 11/12 큰글씨 카드 (Figma S-22s) — 품앗이 화면은 옛 모양 그대로
          />
          {/* 왜: 수량 저장만의 확인 팝업. 주문 확정 팝업과 같은 문구를 쓰되 상태는 따로 둔다. */}
          <SaveFailedPopup
            open={Boolean(cartSaveFail)}
            checking={Boolean(cartSaveFail?.checking)}
            onCheck={recheckCartQty}
            onLater={closeCartSaveFail}
            variant="market"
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
