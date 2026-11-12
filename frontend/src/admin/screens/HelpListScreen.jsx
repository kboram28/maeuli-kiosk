// src/admin/screens/HelpListScreen.jsx
// MA-SC-10a 품앗이 현황 목록 (이장님 · 조회 전용)
//   API-HLP-10 GET /api/admin/help-requests → { items[], next_cursor }
//   · 표 둘: 위는 모집 취소가 아닌 내역, 아래는 모집 취소만
//   · 칸: 작업일 · 시간 · 할 일 · 장소 · 모집한 사람 · 인원 · 상태(status.label) · 표시 · 열기 ›
//   · 조회조건(시작일·종료일·상태·표시)은 주소 ?from=&to=&status=&flag= 에 남긴다
//   · 줄 전체를 누르면 10b 상세. 바꾼 내용은 없고, 모집 변경은 주민이 키오스크에서 한다
//   상태 문구: 처리 중 「품앗이 일정을 불러오는 중…」 · 빈 「조건에 맞는 모집이 없어요.」
//             403 「이 계정으로는 품앗이 현황을 볼 수 없어요. 이장님 계정으로 로그인해 주세요.」
//             그 밖 「품앗이 일정을 불러오지 못했어요.」 [다시 시도] · 401 은 AdminApp 이 로그인으로 보냄
import { useEffect, useState } from 'react';
import { listHelpRequests } from '../adminApi';
import { formatVisitDate } from '../adminFormat';
import { helpTimeText } from '../../helpFormat';
import { rememberHelpRows } from '../helpCache';
import { helpQueryFrom, helpQueryString, navigate } from '../adminRoutes';
import { Badge, Button } from '../AdminUi';

const STATUS_OPTIONS = [
  ['', '전체'],
  ['RECRUITING', '모집 중'],
  ['FULL', '모집 완료'],
  ['CLOSED', '마감'],
  ['CANCELLED', '모집 취소'],
  ['COMPLETED', '완료'],
];
const FLAG_OPTIONS = [
  ['', '전체'],
  ['underfilled', '인원 부족 마감'],
  ['conflict', '같은 날 지원'],
];

/** 모집 상태 code → 배지 색. 글자는 서버 status.label 그대로. */
const HELP_TONE = {
  RECRUITING: 'green', FULL: 'blue', CLOSED: 'cream', CANCELLED: 'red', COMPLETED: 'gray',
};

export default function HelpListScreen({ query }) {
  const filters = helpQueryFrom(query);
  const filterKey = JSON.stringify(filters);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [moreError, setMoreError] = useState(null);
  const [tick, setTick] = useState(0);

  // 조회조건이 바뀌거나 [새로고침]이면 첫 쪽부터 다시 받는다
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setMoreError(null);
    listHelpRequests({ ...filters, limit: 20 })
      .then((res) => {
        if (!alive) return;
        const rows = res?.items ?? [];
        rememberHelpRows(rows);
        setItems(rows);
        setCursor(res?.next_cursor ?? null);
        setLoading(false);
      })
      .catch((err) => { if (alive) { setItems([]); setCursor(null); setError(err); setLoading(false); } });
    return () => { alive = false; };
    // filters 객체는 렌더마다 새로 만들어지므로, 값이 같은지 filterKey 로만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, tick]);

  /** 조회조건 한 칸을 바꾸고 주소만 바꾼다. 빈 값은 주소에서 빠진다. */
  function setFilter(patch) {
    navigate(`/admin/help${helpQueryString({ ...filters, ...patch })}`, { replace: true });
  }

  /** 다음 쪽을 받아 두 표에 나눠 이어 붙인다. */
  async function loadMore() {
    setLoadingMore(true);
    try {
      const res = await listHelpRequests({ ...filters, limit: 20, cursor });
      const rows = res?.items ?? [];
      rememberHelpRows(rows);
      setItems((prev) => [...prev, ...rows]);
      setCursor(res?.next_cursor ?? null);
    } catch (err) {
      setMoreError(err);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="adm-stack">
      <div className="adm-title-row">
        <h1 className="adm-page-title">품앗이 현황</h1>
        <span className="adm-grow" />
        <Button tone="secondary" onClick={() => setTick((n) => n + 1)} disabled={loading}>새로고침</Button>
      </div>
      <p className="adm-muted adm-small">담당 마을 모집을 날짜순으로 봐요. 바꾸거나 취소하는 건 주민이 키오스크에서 해요.</p>

      <div className="adm-filters adm-filters--end">
        <label className="adm-field" style={{ flex: '0 0 180px' }}>
          <span className="adm-field__label">시작일</span>
          <input type="date" className="adm-input" value={filters.from ?? ''}
            onChange={(e) => setFilter({ from: e.target.value })} />
        </label>
        <label className="adm-field" style={{ flex: '0 0 180px' }}>
          <span className="adm-field__label">종료일</span>
          <input type="date" className="adm-input" value={filters.to ?? ''}
            onChange={(e) => setFilter({ to: e.target.value })} />
        </label>
        <label className="adm-field" style={{ flex: '0 0 160px' }}>
          <span className="adm-field__label">상태</span>
          <select className="adm-input" value={filters.status ?? ''}
            onChange={(e) => setFilter({ status: e.target.value })}>
            {STATUS_OPTIONS.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="adm-field" style={{ flex: '0 0 180px' }}>
          <span className="adm-field__label">표시</span>
          <select className="adm-input" value={filters.flag ?? ''}
            onChange={(e) => setFilter({ flag: e.target.value })}>
            {FLAG_OPTIONS.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
          </select>
        </label>
        <Button tone="ghost" onClick={() => navigate('/admin/help', { replace: true })}>조건 지우기</Button>
        <span className="adm-muted adm-small">후기 기능 준비 중</span>
      </div>

      {loading && <p className="adm-state">품앗이 일정을 불러오는 중…</p>}
      {error && !loading && (
        <div className="adm-state adm-state--error">
          <p>{error.status === 403
            ? '이 계정으로는 품앗이 현황을 볼 수 없어요. 이장님 계정으로 로그인해 주세요.'
            : '품앗이 일정을 불러오지 못했어요.'}</p>
          {error.status !== 403 && <Button tone="ghost" small onClick={() => setTick((n) => n + 1)}>다시 시도</Button>}
        </div>
      )}
      {!loading && !error && !items.length && <p className="adm-state">조건에 맞는 모집이 없어요.</p>}

      {!loading && !error && items.length > 0 && (
        <>
          <HelpTable title="모집 내역" rows={items.filter((row) => row.status?.code !== 'CANCELLED')} filters={filters} />
          <HelpTable title="모집 취소" rows={items.filter((row) => row.status?.code === 'CANCELLED')} filters={filters} />
        </>
      )}
      {!loading && !error && moreError && (
        <div className="adm-state adm-state--error">
          <p>품앗이 일정을 불러오지 못했어요.</p>
          <Button tone="ghost" small onClick={loadMore}>다시 시도</Button>
        </div>
      )}
      {!loading && !error && cursor && (
        <Button tone="secondary" onClick={loadMore} disabled={loadingMore}>{loadingMore ? '불러오는 중…' : '더 보기'}</Button>
      )}
    </div>
  );
}

/** 현황 표 하나. 모집 취소와 그 밖을 같은 칸으로 나눠 그린다. */
function HelpTable({ title, rows, filters }) {
  return (
    <section className="adm-stack">
      <h2 className="adm-card__title">{title}</h2>
      {!rows.length ? <p className="adm-state">해당하는 모집이 없어요.</p> : (
        <table className="adm-table adm-table--box">
          <thead>
            <tr>
              <th>작업일</th><th>시간</th><th>할 일</th><th>장소</th><th>모집한 사람</th>
              <th>인원</th><th>상태</th><th>표시</th><th aria-label="열기" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const go = () => navigate(`/admin/help/${row.help_request_id}${helpQueryString(filters)}`);
              const conflictCount = row.conflicts?.length ?? 0;
              return (
                <tr key={row.help_request_id} className="adm-click-row" tabIndex={0} onClick={go}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }}>
                  <td>{formatVisitDate(row.work_date)}</td>
                  <td>{helpTimeText(row) || '—'}</td>
                  <td>{row.task}</td>
                  <td>{row.place}</td>
                  <td>{row.requester_display_name ?? '—'}</td>
                  <td>{`${row.applied_count}/${row.headcount}명`}</td>
                  <td><Badge tone={HELP_TONE[row.status?.code] ?? 'gray'}>{row.status?.label ?? '—'}</Badge></td>
                  <td>
                    {row.underfilled && <Badge tone="cream">인원 부족 마감</Badge>}
                    {conflictCount > 0 && <Badge tone="blue">{`같은 날 지원 ${conflictCount}건`}</Badge>}
                    {!row.underfilled && conflictCount === 0 && '—'}
                  </td>
                  <td className="adm-right"><span className="adm-link">열기 ›</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
