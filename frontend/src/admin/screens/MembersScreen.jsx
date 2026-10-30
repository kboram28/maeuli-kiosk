// src/admin/screens/MembersScreen.jsx
// Figma ADM-04 회원 목록 · ADM-15·16 마을별 회원 목록 — API-MBR-02 (지자체 담당자·제작자)
//   · 위 탭: [전체 N명] [가상마을 31명] [용산마을 17명] … — 주소 ?village=<id> 와 연결
//   · 전체 탭: 마을마다 제목 + 회원 표를 차례로 보여 준다
//   · 마을 탭: 그 마을 회원만
//   · 이름 검색 · 잠긴 회원만 보기는 화면에서 거른다 (서버 목록에 locked 필터가 없음)
import { useMemo, useState } from 'react';
import { can, useAdmin } from '../adminContext';
import { listAllMembers } from '../adminApi';
import { filterMembers, groupMembersByVillage, registrationStatus } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Button, Card, LoadState, useAsync } from '../AdminUi';

export default function MembersScreen({ villageId }) {
  const { perms, villages } = useAdmin();
  const [q, setQ] = useState('');
  const [lockedOnly, setLockedOnly] = useState(false);

  // 담당 범위 전체 회원을 한 번에 받는다 (마을 탭을 바꿔도 다시 부르지 않음)
  const members = useAsync(() => listAllMembers(), []);
  const groups = useMemo(() => groupMembersByVillage(villages, members.data ?? []), [villages, members.data]);
  const total = members.data?.length ?? 0;

  // 지금 보이는 묶음: 전체면 모든 마을, 마을 탭이면 그 마을 하나
  const current = villageId ? groups.filter((g) => g.village.village_id === villageId) : groups;
  const unknownVillage = villageId && !current.length;

  return (
    <div className="adm-stack">
      {/* 마을 탭 */}
      <div className="adm-tabs" role="tablist" aria-label="마을 선택">
        <Tab active={!villageId} onClick={() => navigate('/admin/members')}>전체 {members.loading ? '' : `${total}명`}</Tab>
        {groups.map((g) => (
          <Tab key={g.village.village_id} active={villageId === g.village.village_id}
            onClick={() => navigate(`/admin/members?village=${g.village.village_id}`)}>
            {g.village.village_name} {members.loading ? '' : `${g.members.length}명`}
            {g.members.some((m) => m.locked) && <span className="adm-tab__dot" title="잠긴 회원 있음" />}
          </Tab>
        ))}
      </div>

      {/* 검색·거르기 */}
      <div className="adm-filters">
        <input className="adm-input adm-input--search" placeholder="이름으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="adm-toggle">
          <input type="checkbox" checked={lockedOnly} onChange={(e) => setLockedOnly(e.target.checked)} />
          <span>잠긴 회원만</span>
        </label>
        <span className="adm-grow" />
        {can(perms, 'member_register') && <Button onClick={() => navigate('/admin/members/new')}>+ 회원 등록</Button>}
      </div>

      <LoadState loading={members.loading} error={members.error} onRetry={members.reload} />
      {unknownVillage && <Card><p className="adm-state">담당 마을이 아니거나 없는 마을이에요.</p></Card>}

      {!members.loading && !members.error && current.map((g) => {
        const rows = filterMembers(g.members, { q, lockedOnly });
        return (
          <Card
            key={g.village.village_id}
            title={`${g.village.village_name} · ${g.members.length}명`}
            extra={g.village.is_virtual ? <Badge tone="cream">가상 마을</Badge> : null}
          >
            {!rows.length ? <p className="adm-state">{g.members.length ? '조건에 맞는 회원이 없어요.' : '이 마을에는 아직 회원이 없어요.'}</p> : (
              <MemberTable rows={rows} />
            )}
          </Card>
        );
      })}
    </div>
  );
}

function Tab({ active, onClick, children }) {
  return (
    <button type="button" role="tab" aria-selected={active} className={`adm-tab${active ? ' is-active' : ''}`} onClick={onClick}>
      {children}
    </button>
  );
}

/** 회원 표 — 이름 가나다순(서버 정렬 그대로) */
function MemberTable({ rows }) {
  return (
    <table className="adm-table">
      <thead><tr><th>이름</th><th>출생 연도</th><th>등록 상태</th><th>잠금</th><th aria-label="동작" /></tr></thead>
      <tbody>
        {rows.map((m) => {
          // 등록 상태 코드 → 한글·배지 색
          const rs = registrationStatus(m.registration_status);
          return (
            <tr key={m.member_id} className={m.locked ? 'is-danger' : ''}>
              <td><strong>{m.name}</strong></td>
              <td>{m.birth_year}</td>
              <td><Badge tone={rs.tone}>{rs.label}</Badge></td>
              <td>{m.locked ? <Badge tone="red">잠김</Badge> : <Badge tone="green">정상</Badge>}</td>
              <td className="adm-right">
                {m.locked && <Button tone="danger" small onClick={() => navigate(`/admin/members/${m.member_id}?unlock=1`)}>잠금 해제</Button>}
                <Button tone="ghost" small onClick={() => navigate(`/admin/members/${m.member_id}`)}>상세</Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
