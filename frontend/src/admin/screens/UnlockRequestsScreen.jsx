// src/admin/screens/UnlockRequestsScreen.jsx
// 잠금 해제 요청 목록 (지자체 담당자·제작자) — Figma ADM-10 잠금 해제 화면의 「관리자가 풀어야 하는 계정」 표를 요청 목록으로 바꾼 것
//
// ★ 계정이 잠기면 서버(app/api/auth.py)가 info_change_request 표에 account_unlock 요청을 자동으로 저장하고,
//   GET /api/admin/members/account-unlock-requests (BE 261030) 가 그중 「아직 열린 요청」만 돌려준다.
//
//   · 서버는 처리 완료된 요청을 주지 않는다 → 「처리할 요청」 하나만 보여 준다(처리 완료·전체 탭 없음)
//   · 응답에 처리 시각·접수 경로가 없다 → 그 칸은 빼고, 대신 서버 요약(summary_text)을 보여 준다
//   · API 가 없는 옛 서버(404/405)면: 안내 띠 + 잠긴 회원(MBR-02 locked=true)으로 대신 보여 준다
//   · 아래 카드(FaceLockCard) = 잠금 규칙 + 단말 얼굴 잠금 목록·[얼굴 잠금 풀기] (10/31)
//   · [잠금 해제] = API-MBR-05. 서버가 열린 요청을 RESOLVED 로 닫으므로 다시 불러오면 목록에서 빠진다
import { useState } from 'react';
import { useAdmin } from '../adminContext';
import { listAllMembers, listUnlockRequests } from '../adminApi';
import { formatOrderTime } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Badge, Banner, Button, Card, LoadState, useAsync } from '../AdminUi';
import FaceLockCard from './FaceLockCard';
import UnlockModal from './UnlockModal';

// 서버가 주는 열린 요청의 상태 두 가지 (그 밖의 값이 오면 글자 그대로 회색)
const STATUS = {
  RECEIVED: { tone: 'cream', label: '접수됨' },
  IN_REVIEW: { tone: 'blue', label: '확인 중' },
};

export default function UnlockRequestsScreen() {
  const { notify } = useAdmin();
  const [target, setTarget] = useState(null); // { memberId, name } 잠금 해제 팝업 대상

  // 새 API 를 먼저 부르고, 없으면 잠긴 회원 목록으로 바꿔 담는다 (mode 로 구분)
  const data = useAsync(async () => {
    try {
      const res = await listUnlockRequests();
      return { mode: 'api', items: res.items };
    } catch (err) {
      if (!err.notReady) throw err;
      const members = await listAllMembers();
      return {
        mode: 'fallback',
        items: members.filter((m) => m.locked).map((m) => ({
          info_change_request_id: m.member_id, member_id: m.member_id, member_name: m.name,
          village_name: m.village_name, summary_text: '', request_status: 'RECEIVED', created_at: null,
        })),
      };
    }
  }, []);

  const items = data.data?.items ?? [];
  // 오래 기다린 요청부터 (서버도 접수 시각 순으로 준다. 시각이 없는 대체 목록은 맨 뒤)
  const shown = [...items].sort((a, b) => (a.created_at ?? '\uffff').localeCompare(b.created_at ?? '\uffff'));

  return (
    <div className="adm-stack">
      {data.data?.mode === 'fallback' && (
        <Banner tone="warn" title="잠금 해제 요청 API 가 서버에 아직 없어요">
          이 서버에는 <code>GET /api/admin/members/account-unlock-requests</code> 가 없어요. 잠긴 회원 목록으로 대신 보여 줘요(접수 시각은 비어 있어요).
        </Banner>
      )}
      <Card title={`처리할 잠금 해제 요청 ${data.loading ? '' : `${shown.length}건`}`}>
        <LoadState loading={data.loading} error={data.error} onRetry={data.reload}
          empty={!shown.length} emptyText="처리할 잠금 해제 요청이 없어요." />
        {!data.loading && shown.length > 0 && (
          <table className="adm-table">
            <thead><tr><th>회원</th><th>마을</th><th>접수 시각</th><th>내용</th><th>상태</th><th aria-label="동작" /></tr></thead>
            <tbody>
              {shown.map((r) => {
                const st = STATUS[r.request_status] ?? { tone: 'gray', label: r.request_status };
                return (
                  <tr key={r.info_change_request_id} className="is-danger">
                    <td><strong>{r.member_name ?? '—'}</strong></td>
                    <td>{r.village_name ?? '—'}</td>
                    <td>{formatOrderTime(r.created_at, '—')}</td>
                    <td>{r.summary_text || '자동 접수 (계정 잠금)'}</td>
                    <td><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td className="adm-right">
                      <Button tone="ghost" small onClick={() => navigate(`/admin/members/${r.member_id}`)}>상세</Button>
                      <Button tone="danger" small onClick={() => setTarget({ memberId: r.member_id, name: r.member_name })}>잠금 해제</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
      {/* 아래 카드: 잠금 규칙 + 단말 얼굴 잠금 목록·풀기 (BE 261030 kiosk-devices) */}
      <FaceLockCard />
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
