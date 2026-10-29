// src/admin/screens/AccountsScreen.jsx
// Figma ADM-13 권한 관리 · ADM-14 제작자 권한 부여 확인 — 제작자(DEVELOPER) 전용
//
//   팀 결정(10/23): 관리 쪽에서 사람에게 권한을 부여한다. 제작자는 모든 기능·모든 데이터를 본다.
//   🆕 백엔드 요청 API
//     GET   /api/admin/accounts               계정 목록
//     POST  /api/admin/accounts               계정 만들기 + 역할·담당 범위 부여
//     PATCH /api/admin/accounts/{accountId}   역할·담당 범위 바꾸기 / 사용 중지·다시 사용
//   서버에 아직 없으면(404/405) 「서버 준비 중」 안내만 보인다.
//
//   역할별로 꼭 정할 담당 범위(ROLE_SCOPE_FIELD):
//     제작자 = 없음(전체) · 지자체 담당자 = 지역 코드 · 이장님 = 마을 · 마트 담당자 = 마트 · 농기계 담당자 = 사업소
import { useState } from 'react';
import { useAdmin } from '../adminContext';
import { createAccount, listAccounts, updateAccount } from '../adminApi';
import { ROLE_LABELS, ROLE_SCOPE_FIELD, formatOrderTime, roleLabel } from '../adminFormat';
import { Badge, Banner, Button, Card, Field, LoadState, Modal, useAsync } from '../AdminUi';

const ROLE_TONE = { DEVELOPER: 'blue', LOCAL_GOV: 'green', VILLAGE_HEAD: 'cream', MART_STAFF: 'gray', EQUIPMENT_STAFF: 'gray' };

export default function AccountsScreen() {
  const { villages, notify } = useAdmin();
  const accounts = useAsync(() => listAccounts().catch((err) => { if (err.notReady) return { notReady: true, items: [] }; throw err; }), []);
  const [editing, setEditing] = useState(null);   // null | 'new' | 계정 객체
  const [roleFilter, setRoleFilter] = useState('');

  const items = (accounts.data?.items ?? []).filter((a) => !roleFilter || a.role === roleFilter);
  const villageName = (id) => villages.find((v) => v.village_id === id)?.village_name ?? id;

  async function toggleActive(a) {
    try {
      await updateAccount(a.account_id, { is_active: !a.is_active });
      notify(`${a.display_name ?? a.login_id} 계정을 ${a.is_active ? '사용 중지했어요' : '다시 쓸 수 있게 했어요'}`);
      accounts.reload();
    } catch (err) { notify(err.text); }
  }

  return (
    <div className="adm-stack">
      <Banner tone="info" title="권한은 사람마다 부여해요">
        제작자는 모든 기능을 관리하고 모든 마을·마트 데이터를 볼 수 있어요(누적 데이터 관리용). 제작자의 조회·변경은 모두 감사 기록에 남아요.
        권한을 바꾸거나 사용 중지하면 그 사람은 바로 다시 로그인해야 해요.
      </Banner>
      {accounts.data?.notReady && (
        <Banner tone="warn" title="계정·권한 API 가 서버에 아직 없어요">
          백엔드에 <code>/api/admin/accounts</code>(목록·만들기·바꾸기)를 요청해 두었어요. 열리면 이 화면이 바로 동작해요.
        </Banner>
      )}
      <div className="adm-filters">
        <select className="adm-input adm-input--narrow" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="">역할: 전체</option>
          {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="adm-grow" />
        <Button onClick={() => setEditing('new')} disabled={accounts.data?.notReady}>+ 계정 만들기</Button>
      </div>
      <Card>
        <LoadState loading={accounts.loading} error={accounts.error} onRetry={accounts.reload}
          empty={!accounts.data?.notReady && !items.length} emptyText="계정이 없어요." />
        {items.length > 0 && (
          <table className="adm-table">
            <thead><tr><th>이름</th><th>아이디</th><th>역할</th><th>담당 범위</th><th>상태</th><th>만든 날</th><th aria-label="동작" /></tr></thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.account_id} className={a.is_active ? '' : 'is-muted'}>
                  <td><strong>{a.display_name ?? '—'}</strong></td>
                  <td>{a.login_id}</td>
                  <td><Badge tone={ROLE_TONE[a.role] ?? 'gray'}>{roleLabel(a.role)}</Badge></td>
                  <td>{scopeText(a, villageName)}</td>
                  <td>{a.is_active ? <Badge tone="green">사용 중</Badge> : <Badge>사용 중지</Badge>}</td>
                  <td className="adm-muted">{formatOrderTime(a.created_at, '—')}</td>
                  <td className="adm-right">
                    <Button tone="secondary" small onClick={() => setEditing(a)}>권한 바꾸기</Button>
                    <Button tone="ghost" small onClick={() => toggleActive(a)}>{a.is_active ? '사용 중지' : '다시 사용'}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {editing && (
        <GrantModal
          account={editing === 'new' ? null : editing}
          villages={villages}
          onClose={() => setEditing(null)}
          onSaved={(msg) => { notify(msg); setEditing(null); accounts.reload(); }}
        />
      )}
    </div>
  );
}

/** 담당 범위를 한 줄 글자로 */
function scopeText(a, villageName) {
  switch (ROLE_SCOPE_FIELD[a.role]) {
    case null: return '전체 마을·전체 기능';
    case 'region_code': return a.region_code ? `지역 ${a.region_code}` : '—';
    case 'village_ids': return a.village_ids?.length ? a.village_ids.map(villageName).join(', ') : '—';
    case 'mart_id': return a.mart_id ? `마트 ${a.mart_id}` : '—';
    case 'equipment_site_id': return a.equipment_site_id ? `사업소 ${a.equipment_site_id}` : '—';
    default: return '—';
  }
}

/** ADM-15 계정 만들기 / 권한 바꾸기 팝업 */
function GrantModal({ account, villages, onClose, onSaved }) {
  const isNew = !account;
  const [f, setF] = useState({
    login_id: account?.login_id ?? '', display_name: account?.display_name ?? '', password: '',
    role: account?.role ?? 'VILLAGE_HEAD', region_code: account?.region_code ?? '',
    village_ids: account?.village_ids ?? [], mart_id: account?.mart_id ?? '', equipment_site_id: account?.equipment_site_id ?? '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [devConfirmed, setDevConfirmed] = useState(false);   // Figma ADM-14: 제작자 부여 전 범위 확인 체크
  const scope = ROLE_SCOPE_FIELD[f.role];
  // 새로 제작자가 되는 경우에만 확인을 받는다 (이미 제작자인 계정의 이름만 바꿀 때는 묻지 않음)
  const grantingDev = f.role === 'DEVELOPER' && account?.role !== 'DEVELOPER';
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setError(''); };
  const toggleVillage = (id) => setF((x) => ({
    ...x, village_ids: x.village_ids.includes(id) ? x.village_ids.filter((v) => v !== id) : [...x.village_ids, id],
  }));

  async function save() {
    // 화면 쪽 필수값 검사 (서버도 VALIDATION_FAILED 로 다시 검사)
    if (isNew && (!f.login_id.trim() || !f.password)) { setError('아이디와 임시 비밀번호를 넣어 주세요.'); return; }
    if (scope === 'village_ids' && !f.village_ids.length) { setError('담당 마을을 하나 이상 골라 주세요.'); return; }
    if (scope && scope !== 'village_ids' && !String(f[scope]).trim()) { setError('담당 범위를 넣어 주세요.'); return; }
    if (grantingDev && !devConfirmed) { setError('제작자 권한 범위를 확인하고 체크해 주세요.'); return; }

    // 역할에 맞는 담당 범위만 보내고 나머지는 비운다 (예전 역할의 범위가 남지 않게)
    const body = {
      role: f.role,
      region_code: scope === 'region_code' ? f.region_code.trim() : null,
      village_ids: scope === 'village_ids' ? f.village_ids : [],
      mart_id: scope === 'mart_id' ? f.mart_id.trim() : null,
      equipment_site_id: scope === 'equipment_site_id' ? f.equipment_site_id.trim() : null,
      ...(isNew ? { login_id: f.login_id.trim(), password: f.password } : {}),
      display_name: f.display_name.trim() || null,
    };
    setBusy(true);
    try {
      if (isNew) await createAccount(body); else await updateAccount(account.account_id, body);
      onSaved(`${body.display_name ?? f.login_id}님에게 「${roleLabel(f.role)}」 권한을 ${isNew ? '부여했어요' : '바꿨어요'}`);
    } catch (err) {
      setError(err.code === 'LOGIN_ID_TAKEN' ? '이미 쓰는 아이디예요.' : err.text);
    } finally { setBusy(false); }
  }

  return (
    <Modal title={isNew ? '계정 만들기 · 권한 부여' : `${account.display_name ?? account.login_id} 권한 바꾸기`} onClose={busy ? undefined : onClose} width={600}>
      <div className="adm-form">
        <div className="adm-row2">
          <Field label="아이디" required={isNew}>
            <input className="adm-input" value={f.login_id} onChange={set('login_id')} disabled={!isNew} />
          </Field>
          <Field label="표시 이름"><input className="adm-input" value={f.display_name} onChange={set('display_name')} placeholder="예: 영암군청 담당자" /></Field>
        </div>
        {isNew && (
          <Field label="임시 비밀번호" required help="처음 로그인한 뒤 본인이 바꾸도록 안내해 주세요.">
            <input className="adm-input" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
        )}
        <Field label="역할" required>
          <div className="adm-roles">
            {Object.entries(ROLE_LABELS).map(([code, label]) => (
              <label key={code} className={`adm-role${f.role === code ? ' is-active' : ''}`}>
                <input type="radio" name="role" value={code} checked={f.role === code} onChange={set('role')} />
                {label}
              </label>
            ))}
          </div>
        </Field>
        {scope === null && (
          <Banner tone="warn" title="모든 제작자에게 똑같이 적용되는 전체 권한">
            ✓ 모든 기능 관리: 회원·마을·등록·잠금 해제, 공지·복지·품앗이, 공동구매·농기계·이용 후기<br />
            ✓ 모든 마을·모든 회원 데이터 열람 (담당 지역 제한 없음) · 서비스 시작부터 쌓인 데이터 전체<br />
            ✓ 관리자·시스템 관리와 감사 기록 열람 — 권한을 받은 뒤 전체 데이터에 접근할 수 있어요.
          </Banner>
        )}
        {grantingDev && (
          <label className="adm-check">
            <input type="checkbox" checked={devConfirmed} onChange={(e) => { setDevConfirmed(e.target.checked); setError(''); }} />
            <span>대상과 전체 관리·열람 범위를 확인했어요</span>
          </label>
        )}
        {scope === 'region_code' && (
          <Field label="담당 지역 코드" required help="시군구 또는 읍면 코드 — 이 지역에 속한 마을을 모두 담당해요.">
            <input className="adm-input" value={f.region_code} onChange={set('region_code')} placeholder="예: 46830" />
          </Field>
        )}
        {scope === 'village_ids' && (
          <Field label="담당 마을" required>
            <div className="adm-roles">
              {villages.map((v) => (
                <label key={v.village_id} className={`adm-role${f.village_ids.includes(v.village_id) ? ' is-active' : ''}`}>
                  <input type="checkbox" checked={f.village_ids.includes(v.village_id)} onChange={() => toggleVillage(v.village_id)} />
                  {v.village_name}
                </label>
              ))}
            </div>
          </Field>
        )}
        {scope === 'mart_id' && (
          <Field label="소속 마트 ID" required help="방문 일정(market_visit)의 mart_id 와 같아야 그 마트의 주문이 보여요.">
            <input className="adm-input" value={f.mart_id} onChange={set('mart_id')} />
          </Field>
        )}
        {scope === 'equipment_site_id' && (
          <Field label="농기계 사업소 ID" required>
            <input className="adm-input" value={f.equipment_site_id} onChange={set('equipment_site_id')} />
          </Field>
        )}
        {error && <p className="adm-error-line" role="alert">{error}</p>}
        <div className="adm-modal__buttons">
          <Button tone="ghost" block onClick={onClose} disabled={busy}>취소</Button>
          <Button block onClick={save} disabled={busy}>{busy ? '저장하는 중…' : grantingDev ? '제작자 권한 부여' : (isNew ? '만들고 권한 부여' : '권한 저장')}</Button>
        </div>
      </div>
    </Modal>
  );
}
