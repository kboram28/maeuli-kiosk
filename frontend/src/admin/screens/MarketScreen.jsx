// src/admin/screens/MarketScreen.jsx
// MA-SC-09a 마트 방문 목록 (PM 시안 UX-007 · Figma [G4화면] G4-03)
//   API-MKT-08 GET /api/admin/market/visits
//   · 표: 방문일 · 마트 · 상태(서버 status.label 그대로) · 요청 품목 · 열기 ›
//   · 오늘 / 다가오는 방문(가까운 날이 위) / 지난 방문(최근이 위) — 이 컴퓨터 날짜로 나눈다
//   · 줄 전체를 누르면 그 방문의 마트 준비 게시판(MB-01) — 11/03 PM v3
//   · 11/03부터 주소는 /admin/market/list (마트 메뉴는 게시판을 바로 연다)
//   상태 문구: 빈 「예정된 방문이 없어요.」 · 처리 중 「방문 일정을 불러오는 중…」
//             403 「이 계정으로는 마트 방문을 볼 수 없어요. 마트 담당 계정으로 로그인해 주세요.」
//             그 밖 「방문 일정을 불러오지 못했어요.」 [다시 시도] · 401 은 AdminApp 이 08a 로 보냄
import { listMarketVisits } from '../adminApi';
import { can, useAdmin } from '../adminContext';
import { formatVisitShort, martDisplayName, splitVisitSections, todaySeoul } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Button, useAsync } from '../AdminUi';
import { VisitStatusBadge } from './marketParts';

export default function MarketScreen() {
  const visits = useAsync(() => listMarketVisits(), []);
  const { perms } = useAdmin();
  // 11/10: 마트 담당자는 목록에서도 방문 일정을 만들 수 있다 (MB-05)
  const canCreate = can(perms, 'market_visit_manage') && Boolean(perms?.scope?.mart_id);
  const list = visits.data?.visits ?? [];
  const sec = splitVisitSections(list, todaySeoul());

  return (
    <div className="adm-stack">
      <div className="adm-title-row">
        <h1 className="adm-page-title">마트 방문</h1>
        <span className="adm-grow" />
        <Button tone="secondary" onClick={visits.reload} disabled={visits.loading}>새로고침</Button>
        {canCreate && <Button onClick={() => navigate('/admin/market/visits/new')}>방문 일정 만들기</Button>}
      </div>
      <p className="adm-muted adm-small">줄을 누르면 그 방문의 가져올 물건을 봐요. 오늘 · 다가오는 방문 · 지난 방문은 이 컴퓨터 날짜로 나눠요.</p>

      {visits.loading && <p className="adm-state">방문 일정을 불러오는 중…</p>}
      {visits.error && (
        <div className="adm-state adm-state--error">
          <p>{visits.error.status === 403
            ? '이 계정으로는 마트 방문을 볼 수 없어요. 마트 담당 계정으로 로그인해 주세요.'
            : '방문 일정을 불러오지 못했어요.'}</p>
          {visits.error.status !== 403 && <Button tone="ghost" small onClick={visits.reload}>다시 시도</Button>}
        </div>
      )}
      {!visits.loading && !visits.error && !list.length && <p className="adm-state">예정된 방문이 없어요.</p>}

      {!visits.loading && !visits.error && list.length > 0 && (
        <table className="adm-table adm-table--box">
          <thead>
            <tr><th>방문일</th><th>마트</th><th>상태</th><th>요청 품목</th><th aria-label="열기" /></tr>
          </thead>
          <tbody>
            <Section title="오늘" rows={sec.today} highlight />
            <Section title="다가오는 방문" rows={sec.upcoming} />
            <Section title="지난 방문" rows={sec.past} />
          </tbody>
        </table>
      )}
    </div>
  );
}

/** 구간 제목 줄 + 방문 줄들 (빈 구간은 그리지 않음) */
function Section({ title, rows, highlight = false }) {
  if (!rows.length) return null;
  return (
    <>
      <tr className="adm-group-row"><td colSpan={5}>{title}</td></tr>
      {rows.map((v) => {
        const go = () => navigate(`/admin/market/visits/${v.visit_id}`);
        return (
          <tr key={v.visit_id} className={`adm-click-row${highlight ? ' is-hl' : ''}`} tabIndex={0} onClick={go}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }}>
            <td>{formatVisitShort(v.visit_date)}</td>
            <td>{martDisplayName(v.mart_name) || '—'}</td>
            <td><VisitStatusBadge status={v.status} /></td>
            <td>{v.requested_item_count}개</td>
            <td className="adm-right"><span className="adm-link">열기 ›</span></td>
          </tr>
        );
      })}
    </>
  );
}
