// src/admin/screens/marketParts.jsx
// 마트 화면(09a·09b·09c)이 함께 쓰는 작은 부품.
//   · 상태 배지: 글자는 관리자용 itemStatusText(code), 색은 code
//   · 방문 머리줄: 「11/04(수) 가상마트(MART-001)」 + 상태 + 오른쪽 버튼
//   · 선택 버튼: [준비됨]/[품절] · [받음]/[못 받음] (Figma G4/Choice)
//   · summary 4칸
import { formatVisitShort, itemStatusText, martDisplayName } from '../adminFormat';
import { Badge } from '../AdminUi';

// 방문 상태 code → 배지 색 (OPEN 요청 받는 중 · CLOSED 요청 마감 · DONE 방문 완료 · CANCELLED 방문 취소)
const VISIT_TONE = { OPEN: 'green', CLOSED: 'cream', DONE: 'gray', CANCELLED: 'red' };
// 품목 상태 code → 배지 색 (서버 ITEM_STATUS_LABELS)
const ITEM_TONE = {
  REQUESTED: 'blue', SENT: 'blue', READY: 'green', OUT_OF_STOCK: 'red',
  CANCELLED: 'gray', RECEIVED: 'green', NOT_RECEIVED: 'gray',
};

export const VisitStatusBadge = ({ status }) => (
  <Badge tone={VISIT_TONE[status?.code] ?? 'gray'}>{status?.label ?? status?.code ?? '—'}</Badge>
);
export const ItemStatusBadge = ({ status }) => (
  <Badge tone={ITEM_TONE[status?.code] ?? 'gray'}>{itemStatusText(status)}</Badge>
);

/** 09b·09c 위 제목 줄 */
export function VisitHeader({ visit, suffix, children }) {
  return (
    <div className="adm-title-row">
      <h1 className="adm-page-title">
        {visit ? `${formatVisitShort(visit.visit_date)} ${martDisplayName(visit.mart_name)}` : '방문'}{suffix ? ` · ${suffix}` : ''}
      </h1>
      {visit && <VisitStatusBadge status={visit.status} />}
      <span className="adm-grow" />
      {children}
    </div>
  );
}

/**
 * 선택 버튼. on 이면 초록(또는 red=true 면 빨강) 테두리.
 * 같은 버튼을 다시 누르면 선택이 풀리도록 onClick 쪽에서 처리한다.
 */
export function Choice({ on, red = false, warn = false, disabled, onClick, dataLog, children }) {
  // dataLog = [로그] 클릭 태그 (11/23 · 없으면 data-log 를 달지 않음)
  // warn = 주민 취소 칩(주황 테두리). red = 품절 선택
  const onCls = on ? (red ? ' is-on-red' : warn ? ' is-on' : ' is-on') : '';
  return (
    <button type="button" aria-pressed={on} disabled={disabled} data-log={dataLog}
      className={`adm-choice${warn ? ' adm-choice--warn' : ''}${onCls}`} onClick={onClick}>
      {children}
    </button>
  );
}

/** pickup-list summary 4칸 — 서버 키 그대로 */
export function SummaryChips({ summary }) {
  if (!summary) return null;
  return (
    <div className="adm-summary">
      <Badge tone="green">준비 완료 {summary.ready}</Badge>
      <Badge tone="red">품절 {summary.out_of_stock}</Badge>
      <Badge tone="blue">수령 완료 {summary.received}</Badge>
      <Badge>미수령 {summary.not_received}</Badge>
    </div>
  );
}
