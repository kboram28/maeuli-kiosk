// src/admin/screens/HelpDetailScreen.jsx
// MA-SC-10b 품앗이 상세 (이장님 · 조회 전용)
//   · 목록에서 넘어온 행은 helpCache 에 있어 바로 그린다
//   · 새로고침·주소 직접 입력은 API-HLP-10 단건(help_request_id)으로 다시 받는다
//   · 수정·취소·완료 버튼은 없다. 모집 변경은 모집한 주민이 키오스크에서 한다
//   · 겹침 안내는 날짜만 말한다 (서버가 시간 겹침은 보지 않는다)
import { useEffect, useState } from 'react';
import { getHelpRequest } from '../adminApi';
import { formatVisitDate } from '../adminFormat';
import { helpTimeText } from '../../helpFormat';
import { recallHelpRow, rememberHelpRows } from '../helpCache';
import { helpQueryFrom, helpQueryString, navigate } from '../adminRoutes';
import { Badge, Button, Card } from '../AdminUi';

/** 모집·지원 상태 code → 배지 색. 글자는 서버 label 그대로. */
const HELP_TONE = {
  RECRUITING: 'green', FULL: 'blue', CLOSED: 'cream', CANCELLED: 'red', COMPLETED: 'gray',
  APPLIED: 'blue', CONFIRMED: 'blue', ATTENDED: 'green', NO_SHOW: 'red',
};

export default function HelpDetailScreen({ helpRequestId, query }) {
  const backTo = `/admin/help${helpQueryString(helpQueryFrom(query))}`;
  const cached = recallHelpRow(helpRequestId);
  const [row, setRow] = useState(cached);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!cached);
  const [tick, setTick] = useState(0);

  // 캐시에 없으면 단건 조회. 캐시가 있으면 네트워크를 다시 치지 않는다
  useEffect(() => {
    const hit = recallHelpRow(helpRequestId);
    if (hit && tick === 0) {
      setRow(hit);
      setMissing(false);
      setError(null);
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    setMissing(false);
    setError(null);
    getHelpRequest(helpRequestId)
      .then((found) => {
        if (!alive) return;
        if (!found) {
          setRow(null);
          setMissing(true);
          return;
        }
        rememberHelpRows([found]);
        setRow(found);
      })
      .catch((err) => { if (alive) setError(err); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [helpRequestId, tick]);

  const goList = () => navigate(backTo);

  if (loading) return <p className="adm-state">품앗이 일정을 불러오는 중…</p>;
  if (error) {
    return (
      <div className="adm-stack">
        <button type="button" className="adm-link" onClick={goList}>‹ 목록으로</button>
        <div className="adm-state adm-state--error">
          <p>{error.status === 403
            ? '이 계정으로는 품앗이 현황을 볼 수 없어요. 이장님 계정으로 로그인해 주세요.'
            : '품앗이 일정을 불러오지 못했어요.'}</p>
          {error.status !== 403 && <Button tone="ghost" small onClick={() => setTick((n) => n + 1)}>다시 시도</Button>}
        </div>
      </div>
    );
  }
  if (missing || !row) {
    return (
      <div className="adm-stack">
        <p className="adm-state">이 모집을 찾을 수 없어요. 목록에서 다시 골라 주세요.</p>
        <Button onClick={goList}>목록으로</Button>
      </div>
    );
  }

  const applicants = row.applicants ?? [];
  const conflicts = row.conflicts ?? [];
  const when = [formatVisitDate(row.work_date), helpTimeText(row)].filter(Boolean).join(' · ');

  return (
    <div className="adm-stack">
      <button type="button" className="adm-link" onClick={goList}>‹ 목록으로</button>

      <Card title="모집 내용">
        <dl className="adm-kv">
          <dt>작업일·시간</dt><dd>{when || '—'}</dd>
          <dt>할 일</dt><dd>{row.task}</dd>
          <dt>장소</dt><dd>{row.place}</dd>
          {/* 왜(11/23 Back 회신): 준비물은 null 말고 빈 글자("")로도 온다 → 둘 다 「없음」 (??는 ""를 못 걸러 빈칸이 됐다) */}
          <dt>준비물</dt><dd>{(row.equipment || '').trim() || '없음'}</dd>
          {row.other_notes ? (<><dt>기타</dt><dd>{row.other_notes}</dd></>) : null}
          <dt>모집한 사람</dt><dd>{row.requester_display_name ?? '—'}</dd>
          <dt>인원</dt><dd>{`${row.applied_count}/${row.headcount}명`}</dd>
          <dt>상태</dt><dd><Badge tone={HELP_TONE[row.status?.code] ?? 'gray'}>{row.status?.label ?? '—'}</Badge></dd>
        </dl>
      </Card>

      <Card title={`지원한 사람 ${applicants.length}명`}>
        {applicants.length === 0 ? <p className="adm-state">아직 지원한 사람이 없어요.</p> : (
          <table className="adm-table adm-table--box">
            <thead><tr><th>이름</th><th>상태</th></tr></thead>
            <tbody>
              {applicants.map((person) => (
                <tr key={person.application_id}>
                  <td>{person.display_name}</td>
                  <td><Badge tone={HELP_TONE[person.status?.code] ?? 'gray'}>{person.status?.label ?? '—'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="확인할 점">
        {!row.underfilled && conflicts.length === 0 && <p className="adm-state">확인할 점이 없어요.</p>}
        {row.underfilled && <p>마감됐는데 인원이 덜 찼어요 ({row.applied_count}/{row.headcount}명).</p>}
        {conflicts.length > 0 && (
          <div className="adm-stack">
            <p>같은 날 다른 모집에도 지원한 사람이 있어요.</p>
            {conflicts.map((item) => {
              const otherId = item.help_request_id;
              const label = recallHelpRow(otherId)?.task || '다른 모집 보기';
              return (
                <button key={otherId} type="button" className="adm-link"
                  onClick={() => navigate(`/admin/help/${otherId}${helpQueryString(helpQueryFrom(query))}`)}>
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="후기">
        <p className="adm-state">후기 기능 준비 중이에요.</p>
      </Card>

      <p className="adm-muted adm-small">이장님 화면은 보기만 해요. 모집 변경·취소는 모집한 주민이 키오스크에서 해요.</p>
    </div>
  );
}
