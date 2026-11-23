// src/admin/screens/MarketPrintSheet.jsx
// ─────────────────────────────────────────────────────────────────────────────
// MB-04 인쇄용 A4 — Figma 관리자 대시보드 [G4화면] MB-04 · PM 11/03 v3
//   [인쇄하기](window.print()) 때만 보인다. 화면에서는 .adm-mb-print { display:none }.
//   흑백으로 읽히게 회색 선만 · 메뉴·머리줄·띠 없음 (admin.css @media print).
//   지금 보고 있는 보기와 상관없이 ① 품목별 ② 주민별 둘 다 찍는다. 찾기 필터는 적용하지 않는다(전체).
//
// 11/07 발주서 모양(동동 결정 — 사장님이 원래 쓰는 종이 양식처럼)
//   · 칸마다 세로선이 있는 표 · 맨 앞 칸은 펜으로 체크할 빈 네모
//   · ① 품목은 매장 동선 순서, 분류 머리줄(「채소 · 3가지」) 아래에 적는다 · 수량은 오른쪽 정렬
//   · 주민 앞에 봉지 번호 — ② 꾸러미 표·화면 카드와 같은 번호
//   · 표 끝에 합계 줄(물건 n가지 · 봉지 n개)
//   · 받는 곳(pickup_place)이 오면 받는 곳·시간 칸을 나눈다. 안 오면 지금처럼 한 칸
// ─────────────────────────────────────────────────────────────────────────────
import { Fragment } from 'react';
import {
  bagText, cardLineText, formatPrintedAt, groupRowsByCategory, nameWithSpec, perMemberText, qtyText, shortDate, visitPlace,
} from '../marketBoard';
import { martDisplayName } from '../adminFormat';

/** 펜으로 체크할 빈 네모 — 글자 「□」는 글꼴마다 크기가 달라 선으로 그린다 */
const CheckBox = () => <span className="adm-mb-print__box" aria-hidden="true" />;

export default function MarketPrintSheet({ visit, rows, cards, counts, movedOut, next, deadlineText }) {
  if (!visit) return null;
  // 받는 곳·시간 · 요청 마감은 화면 3번 칸과 같은 값(서버 값이 없으면 같은 대체 글자)
  const where = visitPlace(visit);
  const deadline = deadlineText || visit.status?.label || '—';
  const closedMark = visit.status?.code === 'OPEN' ? '' : ' (마감됨)';
  const groups = groupRowsByCategory(rows);
  // 11/12 FE-F23: 화면 배지와 같은 말. 취소·품절이 없으면 이 조각은 없다
  const omitted = [counts.cancelled > 0 && `주민 취소 ${counts.cancelled}개`, counts.soldOut > 0 && `품절 ${counts.soldOut}개`]
    .filter(Boolean).join(' · ');
  const tail = [
    '돈은 물건을 건넬 때 받아요',
    omitted && `${omitted}는 빼고 셈`,
    movedOut.length > 0 && next && `마감 뒤 주문 ${movedOut.length}건은 다음 방문 ${shortDate(next.visit_date)} 목록에 있어요`,
  ].filter(Boolean).join(' · ');

  // 머리 칸: 받는 곳이 따로 오면 4칸(방문·받는 곳·시간·마감), 아니면 3칸(방문·받는 곳과 시간 한 칸·마감)
  const info = [
    ['방문', `${shortDate(visit.visit_date)} ${martDisplayName(visit.mart_name)}`],
    ...(where.place
      ? [['받는 곳', where.place], ['시간', where.time ?? '—']]
      : [['받는 곳·시간', where.text]]),
    ['요청 마감', `${deadline}${deadlineText ? closedMark : ''}`],
  ];

  return (
    <div className="adm-mb-print" aria-hidden="true">
      <div className="adm-mb-print__top">
        <h1>공동구매 주문서</h1>
        <span className="adm-grow" />
        <span className="adm-mb-print__time">{`출력 ${formatPrintedAt()}`}</span>
      </div>

      <div className="adm-mb-print__info" style={{ gridTemplateColumns: `repeat(${info.length}, 1fr)` }}>
        {info.map(([label, value]) => (
          <div key={label}><span>{label}</span><strong>{value}</strong></div>
        ))}
      </div>

      {/* ① 품목별 — 매장 동선 순서, 분류 머리줄 아래에 품목 */}
      <h2>① 챙길 물건 — 매장 진열 순서 · 챙겼으면 네모에 체크</h2>
      <table className="adm-mb-print__table">
        <colgroup><col style={{ width: 40 }} /><col style={{ width: 230 }} /><col style={{ width: 80 }} /><col /></colgroup>
        <thead><tr><th className="is-check">확인</th><th>품목</th><th className="is-right">수량</th><th>봉지별 수량</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.category}>
              <tr className="adm-mb-print__cat"><td colSpan={4}>{`${g.category} · ${g.rows.length}가지`}</td></tr>
              {g.rows.map((r) => (
                <tr key={r.key} className={r.allSoldOut ? 'is-soldout' : undefined}>
                  <td className="is-center"><CheckBox /></td>
                  <td><strong>{nameWithSpec(r.name, r.unit)}</strong></td>
                  <td className="is-right"><strong>{r.allSoldOut ? '품절' : qtyText(r.quantity, r.unit)}</strong></td>
                  <td>
                    {r.perMember.map((m) => perMemberText(m)).join(' · ')}
                    {r.allSoldOut && ' — 가져오지 않아요'}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={4}>{`합계 물건 ${counts.products}가지`}</td></tr></tfoot>
      </table>

      {/* ② 주민별 — 봉지 번호 순(화면 카드와 같은 번호) */}
      <h2 className="adm-mb-print__part2">② 봉지별 꾸러미 — 봉지에 번호를 적어 담아 주세요</h2>
      <table className="adm-mb-print__table">
        <colgroup><col style={{ width: 40 }} /><col style={{ width: 52 }} /><col style={{ width: 110 }} /><col /></colgroup>
        <thead><tr><th className="is-check">확인</th><th className="is-center">봉지</th><th>주민</th><th>담을 물건</th></tr></thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.key}>
              <td className="is-center"><CheckBox /></td>
              <td className="is-center"><strong>{bagText(c.bag)}</strong></td>
              <td><strong>{c.label}</strong></td>
              <td>{cardLineText(c)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={4}>{`합계 봉지 ${cards.length}개`}</td></tr></tfoot>
      </table>

      <div className="adm-mb-print__foot">
        <strong>없는 물건은 받는 날 주민께 말씀해 주세요</strong>
        <span>{tail}</span>
      </div>
    </div>
  );
}
