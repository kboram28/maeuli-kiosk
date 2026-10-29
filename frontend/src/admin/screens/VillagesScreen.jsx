// src/admin/screens/VillagesScreen.jsx
// ADM-03 담당 마을 — API-ACC-05 (AdminApp 이 이미 받아 둔 목록을 쓴다)
//   · 이름 검색 · 가상 마을 포함 여부는 화면에서 거른다 (서버 keyword·include_virtual 과 같은 결과)
//   · 회원 권한이 있으면 마을마다 회원 수·잠긴 회원 수를 함께 보여 주고 [회원 보기]로 마을별 회원 목록에 간다
import { useMemo, useState } from 'react';
import { useAdmin } from '../adminContext';
import { listAllMembers } from '../adminApi';
import { groupMembersByVillage } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Banner, Button, Card, LoadState, useAsync } from '../AdminUi';

export default function VillagesScreen() {
  const { perms, villages } = useAdmin();
  const seesMembers = perms.menus?.includes('members');
  const [q, setQ] = useState('');
  const [withVirtual, setWithVirtual] = useState(true);

  // 회원 수는 회원 권한이 있을 때만 센다 (이장님·마트 담당자는 회원 API 403)
  const members = useAsync(() => (seesMembers ? listAllMembers() : Promise.resolve([])), [seesMembers]);
  const groups = useMemo(() => groupMembersByVillage(villages, members.data ?? []), [villages, members.data]);
  const countOf = (id) => {
    const g = groups.find((x) => x.village.village_id === id);
    return g ? { total: g.members.length, locked: g.members.filter((m) => m.locked).length } : { total: 0, locked: 0 };
  };

  const shown = villages
    .filter((v) => !q.trim() || v.village_name.includes(q.trim()))
    .filter((v) => withVirtual || !v.is_virtual)
    .sort((a, b) => a.village_name.localeCompare(b.village_name, 'ko'));

  return (
    <div className="adm-stack">
      <div className="adm-filters">
        <input className="adm-input adm-input--search" placeholder="마을 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="adm-toggle">
          <input type="checkbox" checked={withVirtual} onChange={(e) => setWithVirtual(e.target.checked)} />
          <span>가상 마을 포함</span>
        </label>
        <span className="adm-grow" />
        <span className="adm-muted">{shown.length}곳 · 가나다순</span>
      </div>
      <Card>
        {!shown.length ? <p className="adm-state">담당 마을이 없어요. 제작자에게 권한 부여를 요청해 주세요.</p> : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>마을 이름</th><th>구분</th><th>시군구 코드</th><th>읍면 코드</th>
                {seesMembers && <><th>회원</th><th>잠긴 회원</th><th aria-label="동작" /></>}
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => {
                const c = countOf(v.village_id);
                return (
                  <tr key={v.village_id}>
                    <td><strong>{v.village_name}</strong></td>
                    <td>{v.is_virtual ? <Badge tone="cream">가상 마을</Badge> : <Badge>실제 마을</Badge>}</td>
                    <td>{v.sigungu_code}</td>
                    <td>{v.eupmyeon_code}</td>
                    {seesMembers && (
                      <>
                        <td>{members.loading ? '…' : `${c.total}명`}</td>
                        <td>{c.locked ? <Badge tone="red">{c.locked}명</Badge> : <span className="adm-muted">0명</span>}</td>
                        <td className="adm-right">
                          <Button tone="secondary" small onClick={() => navigate(`/admin/members?village=${v.village_id}`)}>회원 보기</Button>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {seesMembers && <LoadState error={members.error} onRetry={members.reload} />}
      </Card>
      <Banner tone="info">
        담당 범위는 서버가 정해요 — 지자체 담당자는 자기 지역 코드에 속한 마을, 이장님·마트 담당자는 따로 부여된 마을, 제작자는 전체 마을이에요.
      </Banner>
    </div>
  );
}
