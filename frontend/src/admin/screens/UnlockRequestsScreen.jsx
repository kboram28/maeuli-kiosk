// src/admin/screens/UnlockRequestsScreen.jsx
// 잠금 해제 요청 목록 (지자체 담당자·제작자) — Figma ADM-10 잠금 해제 화면의 「관리자가 풀어야 하는 계정」 표를 요청 목록으로 바꾼 것
//
// ★ 이 목록은 「백엔드」가 만들어야 하는 API 다.
//   계정이 잠기면 서버(app/api/auth.py)가 info_change_request 표에 account_unlock 요청을 자동으로 저장한다.
//   브라우저는 DB 를 직접 읽을 수 없으므로, 백엔드가 GET /api/admin/info-change-requests 를 열어 줘야 한다.
//
//   · API 가 있으면: 요청 목록(접수됨 → 처리 완료) + [잠금 해제]
//   · API 가 아직 없으면(404/405): 안내 띠 + 잠긴 회원(MBR-02 locked=true)으로 대신 보여 준다
//   · [잠금 해제] = API-MBR-05. 서버가 열린 요청을 RESOLVED 로 닫는다
import { useState } from 'react';
import { useAdmin } from '../adminContext';
import { listAllMembers, listUnlockRequests } from '../adminApi';
import { formatOrderTime } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Banner, Button, Card, LoadState, useAsync } from '../AdminUi';
import UnlockModal from './UnlockModal';

const STATUS = {
  RECEIVED: { tone: 'cream', label: '접수됨' },
  IN_REVIEW: { tone: 'blue', label: '확인 중' },
  RESOLVED: { tone: 'green', label: '처리 완료' },
  REJECTED: { tone: 'gray', label: '반려' },
};
const FILTERS = [
  { key: 'open', label: '처리할 요청', match: (s) => s === 'RECEIVED' || s === 'IN_REVIEW' },
  { key: 'done', label: '처리 완료', match: (s) => s === 'RESOLVED' || s === 'REJECTED' },
  { key: 'all', label: '전체', match: () => true },
];

export default function UnlockRequestsScreen() {
  const { notify } = useAdmin();
  const [filter, setFilter] = useState('open');
  const [target, setTarget] = useState(null); // { memberId, name } 잠금 해제 팝업 대상

  // 새 API 를 먼저 부르고, 없으면 잠긴 회원 목록으로 바꿔 담는다 (mode 로 구분)
  const data = useAsync(async () => {
    try {
      const res = await listUnlockRequests({ limit: 100 });
      return { mode: 'api', items: res.items };
    } catch (err) {
      if (!err.notReady) throw err;
      const members = await listAllMembers();
      return {
        mode: 'fallback',
        items: members.filter((m) => m.locked).map((m) => ({
          info_change_request_id: m.member_id, member_id: m.member_id, member_name: m.name,
          village_name: m.village_name, created_by_type: 'SYSTEM', request_status: 'RECEIVED', created_at: null,
        })),
      };
    }
  }, []);

  const items = data.data?.items ?? [];
  const f = FILTERS.find((x) => x.key === filter);
  const shown = items
    .filter((r) => f.match(r.request_status))
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));   // 최신 먼저

  return (
    <div className="adm-stack">
      {data.data?.mode === 'fallback' && (
        <Banner tone="warn" title="잠금 해제 요청 API 가 서버에 아직 없어요">
          백엔드에 <code>GET /api/admin/info-change-requests</code> 를 요청해 두었어요. 그동안은 잠긴 회원 목록으로 대신 보여 줘요(접수 시각은 비어 있어요).
        </Banner>
      )}
      <div className="adm-tabs" role="tablist">
        {FILTERS.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={filter === x.key}
            className={`adm-tab${filter === x.key ? ' is-active' : ''}`} onClick={() => setFilter(x.key)}>
            {x.label} {data.loading ? '' : items.filter((r) => x.match(r.request_status)).length}
          </button>
        ))}
      </div>
      <Card>
        <LoadState loading={data.loading} error={data.error} onRetry={data.reload}
          empty={!shown.length} emptyText={filter === 'open' ? '처리할 잠금 해제 요청이 없어요.' : '요청이 없어요.'} />
        {!data.loading && shown.length > 0 && (
          <table className="adm-table">
            <thead><tr><th>회원</th><th>마을</th><th>접수 시각</th><th>접수 경로</th><th>상태</th><th>처리 시각</th><th aria-label="동작" /></tr></thead>
            <tbody>
              {shown.map((r) => {
                const st = STATUS[r.request_status] ?? { tone: 'gray', label: r.request_status };
                const open = r.request_status === 'RECEIVED' || r.request_status === 'IN_REVIEW';
                return (
                  <tr key={r.info_change_request_id} className={open ? 'is-danger' : ''}>
                    <td><strong>{r.member_name ?? '—'}</strong></td>
                    <td>{r.village_name ?? '—'}</td>
                    <td>{formatOrderTime(r.created_at, '—')}</td>
                    <td>{r.created_by_type === 'SYSTEM' ? '자동 (계정 잠금)' : r.created_by_type === 'PROXY' ? '대리 접수' : '회원 직접'}</td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td>{formatOrderTime(r.processed_at, '—')}</td>
                    <td className="adm-right">
                      <Button tone="ghost" small onClick={() => navigate(`/admin/members/${r.member_id}`)}>상세</Button>
                      {open && <Button tone="danger" small onClick={() => setTarget({ memberId: r.member_id, name: r.member_name })}>잠금 해제</Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
      {target && (
        <UnlockModal
          memberId={target.memberId}
          memberName={target.name}
          onClose={() => setTarget(null)}
          onDone={() => { notify(`${target.name} 님 잠금을 풀었어요 · 요청도 처리 완료로 바뀌어요`); setTarget(null); data.reload(); }}
        />
      )}
    </div>
  );
}
