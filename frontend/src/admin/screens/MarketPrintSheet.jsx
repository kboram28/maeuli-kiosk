// src/admin/screens/MarketPrintSheet.jsx
// ─────────────────────────────────────────────────────────────────────────────
// MB-04 인쇄용 A4 한 장 — Figma 관리자 대시보드 [G4화면] MB-04 · PM 11/03 v3
//   [인쇄하기](window.print()) 때만 보인다. 화면에서는 .adm-mb-print { display:none }.
//   흑백으로 읽히게 회색 선만 · 메뉴·머리줄·띠 없음 (admin.css @media print).
//   지금 보고 있는 보기와 상관없이 ① 품목별 ② 주민별 둘 다 찍는다. 찾기 필터는 적용하지 않는다(전체).
// ─────────────────────────────────────────────────────────────────────────────
import { formatVisitDate } from '../adminFormat';
import { cardLineText, formatPrintedAt, qtyText, shortDate } from '../marketBoard';

export default function MarketPrintSheet({ visit, rows, cards, counts, movedOut, next, deadlineText }) {
  if (!visit) return null;
  // 받는 곳·시간 · 요청 마감은 화면 3번 칸과 같은 값(서버 값이 없으면 같은 대체 글자)
  const place = visit.arrival_time_text ?? `${formatVisitDate(visit.visit_date)} 방문`;
  const deadline = deadlineText || visit.status?.label || '—';
  const closedMark = visit.status?.code === 'OPEN' ? '' : ' (마감됨)';
  const tail = [
    '돈은 물건을 건넬 때 받아요',
    counts.cancelled > 0 && `주민 취소 ${counts.cancelled}개는 빼고 셈`,
    movedOut.length > 0 && next && `마감 뒤 주문 ${movedOut.length}건은 다음 방문 ${shortDate(next.visit_date)} 목록에 있어요`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="adm-mb-print" aria-hidden="true">
      <div className="adm-mb-print__top">
        <h1>마을이 공동구매 · 준비 목록</h1>
        <span className="adm-grow" />
        <span className="adm-mb-print__time">{`출력 ${formatPrintedAt()}`}</span>
      </div>

      <div className="adm-mb-print__info">
        <div><span>방문</span><strong>{`${shortDate(visit.visit_date)} ${visit.mart_name ?? ''}`}</strong></div>
        <div><span>받는 곳·시간</span><strong>{place}</strong></div>
        <div><span>요청 마감</span><strong>{`${deadline}${deadlineText ? closedMark : ''}`}</strong></div>
      </div>

      <h2>① 품목별 가져올 물건 — 다 실었으면 □에 체크</h2>
      <table className="adm-mb-print__table">
        <colgroup><col style={{ width: 28 }} /><col style={{ width: 220 }} /><col style={{ width: 90 }} /><col /></colgroup>
        <thead><tr><th>□</th><th>품목</th><th>수량</th><th>주문한 주민</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>□</td>
              <td><strong>{r.name}</strong></td>
              <td><strong>{qtyText(r.quantity, r.unit)}</strong></td>
              <td>{r.perMember.map((m) => `${m.label} ${m.qty}`).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="adm-mb-print__part2">② 주민별 꾸러미 — 봉투에 이름을 적어 담아 주세요</h2>
      <table className="adm-mb-print__table">
        <colgroup><col style={{ width: 28 }} /><col style={{ width: 120 }} /><col /></colgroup>
        <thead><tr><th>□</th><th>주민</th><th>담을 물건</th></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.key}><td>□</td><td><strong>{c.label}</strong></td><td>{cardLineText(c)}</td></tr>
          ))}
        </tbody>
      </table>

      <div className="adm-mb-print__foot">
        <strong>없는 물건은 받는 날 주민께 말씀해 주세요</strong>
        <span>{tail}</span>
      </div>
    </div>
  );
}
