// src/admin/screens/DashboardScreen.jsx
// ADM-02 대시보드 홈 — 역할에 따라 보이는 칸이 다르다.
//   · 회원 권한(members)    : 등록 회원 · 잠긴 회원 · 잠금 해제 요청 + 잠긴 회원 표
//   · 공동구매(market_dashboard): 돌아오는 방문일 카드
//   · 모두                    : 담당 마을 수, 잠금 규칙 안내
// 통계 전용 API 가 없어 목록 API 를 받아 화면에서 센다.
import { useAdmin } from '../adminContext';
import { loadAdminProfile } from '../adminClient';
import { listAllMembers, listMarketVisits, listUnlockRequests } from '../adminApi';
import { formatVisitDate, splitVisitSections, todaySeoul } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Banner, Button, Card, LoadState, useAsync } from '../AdminUi';

export default function DashboardScreen() {
  const { perms, villages } = useAdmin();
  const seesMembers = perms.menus?.includes('members');
  const seesMarket = perms.menus?.includes('market_dashboard');

  return (
    <div className="adm-stack">
      <div className="adm-hello">
        <h2>{loadAdminProfile()?.display_name ?? perms.role?.label} 님, 안녕하세요</h2>
        <Badge tone={perms.role?.code === 'DEVELOPER' ? 'blue' : 'green'}>{perms.role?.label}</Badge>
      </div>
      {seesMembers ? <MemberSummary villageCount={villages.length} /> : (
        <div className="adm-kpis"><Kpi label="담당 마을" value={`${villages.length}곳`} sub="API-ACC-05" /></div>
      )}
      {seesMarket && <NextVisitCard />}
      <LockRules />
    </div>
  );
}

/** 회원·잠금 숫자 + 잠긴 회원 표 */
function MemberSummary({ villageCount }) {
  const members = useAsync(() => listAllMembers(), []);
  // 잠금 해제 요청: 새 API 가 없으면(notReady) null → 잠긴 회원 수로 대신 보여 준다
  const requests = useAsync(() => listUnlockRequests({ request_status: 'RECEIVED' })
    .catch((err) => { if (err.notReady) return null; throw err; }), []);

  const list = members.data ?? [];
  const locked = list.filter((m) => m.locked);
  const reqCount = requests.data ? requests.data.items.length : null;

  return (
    <>
      <div className="adm-kpis">
        <Kpi label="담당 마을" value={`${villageCount}곳`} sub="API-ACC-05" onClick={() => navigate('/admin/villages')} />
        <Kpi label="등록 회원" value={members.loading ? '…' : `${list.length}명`} sub="마을별 회원 합계" onClick={() => navigate('/admin/members')} />
        <Kpi label="잠긴 회원" value={members.loading ? '…' : `${locked.length}명`} sub="관리자가 풀어야 해요" danger={locked.length > 0} />
        <Kpi
          label="잠금 해제 요청"
          value={requests.loading ? '…' : `${reqCount ?? locked.length}건`}
          sub={reqCount === null ? '요청 API 준비 전 — 잠긴 회원 수로 표시' : '접수됨(RECEIVED)'}
          onClick={() => navigate('/admin/unlock-requests')}
        />
      </div>
      <Card title={`잠금 해제가 필요한 회원 ${locked.length}명`}>
        <p className="adm-muted">비밀번호를 여러 번 틀려 계정이 잠긴 회원이에요. 키오스크에서는 「담당자에게 접수했어요」라고 안내하고 기다리게 해요.</p>
        <LoadState loading={members.loading} error={members.error} onRetry={members.reload}
          empty={!locked.length} emptyText="지금 잠긴 회원이 없어요." />
        {locked.length > 0 && (
          <table className="adm-table">
            <thead><tr><th>이름</th><th>마을</th><th>출생</th><th aria-label="동작" /></tr></thead>
            <tbody>
              {locked.map((m) => (
                <tr key={m.member_id} className="is-danger">
                  <td><button type="button" className="adm-link" onClick={() => navigate(`/admin/members/${m.member_id}`)}>{m.name}</button></td>
                  <td>{m.village_name}</td>
                  <td>{m.birth_year}</td>
                  <td className="adm-right">
                    <Button tone="danger" small onClick={() => navigate(`/admin/members/${m.member_id}?unlock=1`)}>잠금 해제</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

/** 돌아오는 방문일 한 장 (마트 담당자·이장님·제작자) */
function NextVisitCard() {
  const visits = useAsync(() => listMarketVisits(), []);
  const today = todaySeoul();
  // 돌아오는 방문 = 오늘 방문, 없으면 다가오는 방문 중 가장 가까운 날 (09a 와 같은 나누기)
  const sec = splitVisitSections(visits.data?.visits ?? [], today);
  const focus = sec.today[0] ?? sec.upcoming[0] ?? null;
  return (
    <Card title="공동구매 — 돌아오는 방문" extra={<Button tone="secondary" small onClick={() => navigate('/admin/market')}>공동구매 관리 열기</Button>}>
      <LoadState loading={visits.loading} error={visits.error} onRetry={visits.reload}
        empty={!focus} emptyText="잡힌 방문 일정이 없어요." />
      {focus && (
        <div className="adm-visit-mini">
          <strong>{formatVisitDate(focus.visit_date)}</strong>
          <Badge tone="green">{focus.visit_date === today ? '오늘' : '다가오는 방문'}</Badge>
          <span>{focus.mart_name ?? ''}</span>
          <span className="adm-muted">주문 물품 {focus.requested_item_count}건 · {focus.status?.label}</span>
        </div>
      )}
    </Card>
  );
}

/** 숫자 칸 */
function Kpi({ label, value, sub, danger, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`adm-kpi${danger ? ' is-danger' : ''}`} onClick={onClick}>
      <span className="adm-kpi__label">{label}</span>
      <strong className="adm-kpi__value">{value}</strong>
      <span className="adm-kpi__sub">{sub}</span>
    </Tag>
  );
}

/** 잠금 규칙 (서버 app_config 기본값 기준) */
function LockRules() {
  return (
    <Banner tone="info" title="잠금은 세 가지가 있어요">
      ① 단말 1분 잠금(같은 키오스크 비밀번호 5회 실패) · ② 단말 30분 잠금(10회) → 시간이 지나면 저절로 풀려요.<br />
      ③ 계정 잠금(30분 잠금 뒤 모든 키오스크 합계 15회) → 관리자가 새 비밀번호를 정해 줘야 풀려요.
      얼굴 인식 실패(10분에 10회)는 그 키오스크의 얼굴 인식만 10분 쉬고 비밀번호 입력으로 넘어가요.
    </Banner>
  );
}
