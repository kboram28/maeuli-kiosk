// src/admin/screens/VisitEditScreen.jsx
// ─────────────────────────────────────────────────────────────────────────────
// 마트 방문 일정 만들기 · 고치기 · 취소 — Figma 관리자 대시보드 [G4화면] (11/10 손질안)
//   MB-05  만들기   /admin/market/visits/new
//   MB-05b 막힘     (만들기 화면에서 빨간 칸이 있을 때 — 위 빨간 띠 · 버튼 꺼짐)
//   MB-06  고치기   /admin/market/visits/<id>/edit   — 날짜·마을은 잠금, 받는 곳·시간·마감만
//   방문 취소       고치기 화면 아래 [이 방문 취소하기] → 확인 팝업(이유 필수)
//
// API (app/api/market_admin.py · MART_STAFF 만 · 제작자는 고치기·취소만 — mart_id 가 없어 만들기는 못 함)
//   POST  /api/admin/market/visits         마을마다 한 번씩 (받는 곳·시간이 마을마다 다름)
//   PATCH /api/admin/market/visits/{id}    바뀐 칸만 · 취소는 visit_status CANCELLED + cancel_reason
//
// 이 화면에서 만든 방문은 키오스크 공동구매 맨 위 「받는 곳 · 시간 · 돈은 받을 때 내요」 줄에 바로 보인다.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from 'react';
import { createMarketVisit, getPickupList, listMarketVisits, updateMarketVisit } from '../adminApi';
import { can, useAdmin } from '../adminContext';
import { martDisplayName, todaySeoul } from '../adminFormat';
import { navigate } from '../adminRoutes';
import { Button, Modal, useAsync } from '../AdminUi';
import { shortDate } from '../marketBoard';
import {
  autoDeadline, buildCancelBody, buildCreateBodies, buildEditBody, canEditVisit, charCount, checkCreate, checkEdit,
  deadlineText, editFormFrom, isPast, kioskPreview, orderedMemberCount, PLACE_MAX, REASON_MAX, TIME_SOFT, weekdayText,
} from '../visitForm';
import { Choice, VisitStatusBadge } from './marketParts';

/** 게시판으로 돌아가기 — 방문을 알면 그 방문, 모르면 가장 가까운 방문 */
const backToBoard = (visitId) => navigate(visitId ? `/admin/market/visits/${visitId}` : '/admin/market');

export default function VisitEditScreen({ visitId = null }) {
  const { perms, villages, notify } = useAdmin();
  const isNew = !visitId;

  // 방문 목록 1번 — 만들기: 마트 이름·같은 날 방문 확인 / 고치기: 그 방문 찾기 + 주문한 주민 수
  const data = useAsync(async () => {
    const { visits = [] } = await listMarketVisits();
    if (isNew) return { visits, visit: null, members: 0 };
    const visit = visits.find((v) => v.visit_id === visitId) ?? null;
    // 주문한 주민 수는 안내 띠에만 쓴다 — 못 불러와도 화면은 연다
    const pick = visit ? await getPickupList(visitId).catch(() => null) : null;
    return { visits, visit, members: orderedMemberCount(pick?.residents ?? []) };
  }, [visitId]);

  if (!can(perms, 'market_visit_manage')) {
    return <p className="adm-state">이 계정으로는 방문 일정을 만들거나 고칠 수 없어요. 마트 담당 계정으로 로그인해 주세요.</p>;
  }
  if (data.loading && !data.data) return <p className="adm-state">방문 일정을 불러오는 중…</p>;
  if (data.error) {
    return (
      <div className="adm-state adm-state--error">
        <p>방문 일정을 불러오지 못했어요.</p>
        <Button tone="ghost" small onClick={data.reload}>다시 시도</Button>
      </div>
    );
  }
  if (isNew) {
    return <CreateForm perms={perms} villages={villages} visits={data.data.visits} notify={notify} />;
  }
  const visit = data.data.visit;
  if (!visit) {
    return (
      <div className="adm-stack">
        <p className="adm-state">이 방문을 찾을 수 없어요.</p>
        <div><Button tone="ghost" onClick={() => backToBoard()}>게시판으로</Button></div>
      </div>
    );
  }
  if (!canEditVisit(visit)) {
    return (
      <div className="adm-stack">
        <p className="adm-state">{`${visit.status?.label ?? '끝난'} 방문은 고칠 수 없어요.`}</p>
        <div><Button tone="ghost" onClick={() => backToBoard(visit.visit_id)}>게시판으로</Button></div>
      </div>
    );
  }
  return <EditForm visit={visit} members={data.data.members} villages={villages} notify={notify} />;
}

// ── 공통 조각 ────────────────────────────────────────────────────────────────

/** 제목 줄 — 제목 + 작은 상태 글자 + [게시판으로] */
function TitleRow({ title, status, onBack }) {
  return (
    <div className="adm-title-row">
      <h1 className="adm-page-title">{title}</h1>
      {status}
      <span className="adm-grow" />
      <Button tone="soft" onClick={onBack}>게시판으로</Button>
    </div>
  );
}

/** 칸 이름표 — 굵은 이름 + 작은 회색 설명 (개발용 영어 이름은 쓰지 않는다 · 11/10 손질 규칙) */
function Label({ children, sub }) {
  return (
    <span className="adm-vf__label">
      {children}
      {sub && <span className="adm-vf__label-sub">{sub}</span>}
    </span>
  );
}

/** 칸 아래 한 줄 — 왼쪽 도움말/오류, 오른쪽 글자 수 */
function Below({ error, warn, help, count }) {
  const cls = error ? ' is-error' : warn ? ' is-warn' : '';
  return (
    <span className={`adm-vf__below${cls}`}>
      <span>{error ?? warn ?? help ?? ''}</span>
      {count && <span className="adm-vf__count">{count}</span>}
    </span>
  );
}

/** 마감 고르기 — 위: 자동(또는 지금 마감 그대로) / 아래: 직접 정하기(날짜·시각) */
function DeadlinePicker({ form, setForm, firstLabel, firstSub, firstMode, error }) {
  const manual = form.deadlineMode === 'manual';
  const pick = (mode) => setForm((f) => ({ ...f, deadlineMode: mode }));
  return (
    <div className="adm-vf__deadline" role="radiogroup" aria-label="요청 마감">
      <button type="button" role="radio" aria-checked={!manual}
        className={`adm-vf__radio${!manual ? ' is-on' : ''}${!manual && error ? ' is-error' : ''}`}
        onClick={() => pick(firstMode)}>
        <span className="adm-vf__dot" aria-hidden="true" />
        <span className="adm-vf__radio-text"><strong>{firstLabel}</strong><small>{firstSub}</small></span>
      </button>
      <div className={`adm-vf__radio${manual ? ' is-on' : ''}${manual && error ? ' is-error' : ''}`}>
        <button type="button" role="radio" aria-checked={manual} className="adm-vf__radio-btn" onClick={() => pick('manual')}>
          <span className="adm-vf__dot" aria-hidden="true" />
          <span className="adm-vf__radio-text"><strong>직접 정하기</strong><small>날짜와 시각을 직접 넣어요</small></span>
        </button>
        {manual && (
          <span className="adm-vf__manual">
            <input className="adm-input" type="date" aria-label="마감 날짜" value={form.deadlineDate}
              onChange={(e) => setForm((f) => ({ ...f, deadlineDate: e.target.value }))} />
            <input className="adm-input" type="time" aria-label="마감 시각" value={form.deadlineTime}
              onChange={(e) => setForm((f) => ({ ...f, deadlineTime: e.target.value }))} />
          </span>
        )}
      </div>
      {error && <span className="adm-vf__below is-error"><span>{error}</span></span>}
    </div>
  );
}

/** 오른쪽 카드 — 키오스크에 이렇게 보여요 (마을마다 한 장) */
function KioskPreview({ title, rows, deadline }) {
  return (
    <section className="adm-card adm-vf__side">
      <h2 className="adm-vf__side-title">{title}</h2>
      {rows.map((r) => (
        <div key={r.key} className="adm-vf__pv-wrap">
          {r.name && <span className="adm-vf__pv-name">{r.name}</span>}
          <div className={`adm-vf__pv${r.preview.long ? ' is-long' : ''}`}>
            <strong>{r.preview.title}</strong>
            <span>{r.preview.sub}</span>
          </div>
        </div>
      ))}
      {rows.some((r) => r.preview.long)
        ? <p className="adm-vf__side-note is-error">한 줄을 넘어서 키오스크에서 잘려 보여요. 받는 곳과 시간을 짧게 적어 주세요.</p>
        : <p className="adm-vf__side-note">받는 곳·시간은 키오스크 한 줄(약 21자)에 들어가요.</p>}
      {deadline && <p className="adm-vf__side-note">{`마감 ${deadline} 이후 담는 물건은 다음 방문으로 들어가요.`}</p>}
    </section>
  );
}

// ── MB-05 만들기 ─────────────────────────────────────────────────────────────

function CreateForm({ perms, villages, visits, notify }) {
  const today = todaySeoul();
  const martId = perms?.scope?.mart_id ?? null;
  // 마트 이름은 권한 응답에 없어서, 같은 마트의 기존 방문 이름을 그대로 쓴다(없으면 비움 — 서버가 null 허용)
  const martName = visits.find((v) => v.mart_name)?.mart_name ?? null;

  const [form, setForm] = useState(() => ({
    villageIds: villages.length === 1 ? [villages[0].village_id] : [],   // 마을이 한 곳뿐이면 미리 고름
    visitDate: '', places: {}, times: {}, deadlineMode: 'auto', deadlineDate: '', deadlineTime: '18:00',
  }));
  const [done, setDone] = useState([]);        // 이미 만들어진 마을(중간에 실패했을 때 다시 보내지 않게)
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [touched, setTouched] = useState(false);   // 처음 열었을 때는 빨간 글을 숨긴다 — 한 번 고치거나 누르면 보임

  const sameDay = useMemo(() => visits.filter((v) => v.visit_date === form.visitDate && v.status?.code !== 'CANCELLED'),
    [visits, form.visitDate]);
  const check = checkCreate(form, { today, sameDayVisits: sameDay });
  const show = (k) => (touched ? check.errors[k] : null);
  const picked = villages.filter((v) => form.villageIds.includes(v.village_id));
  const deadlineIso = form.deadlineMode === 'manual'
    ? (form.deadlineDate ? `${form.deadlineDate}T${form.deadlineTime}:00+09:00` : null) : autoDeadline(form.visitDate);

  const edit = (patch) => { setTouched(true); setFormError(null); setForm((f) => ({ ...f, ...patch })); };
  const toggleVillage = (vid) => edit({
    villageIds: form.villageIds.includes(vid) ? form.villageIds.filter((x) => x !== vid) : [...form.villageIds, vid],
  });
  const setPlace = (vid, v) => edit({ places: { ...form.places, [vid]: v } });
  const setTime = (vid, v) => edit({ times: { ...form.times, [vid]: v } });

  async function submit() {
    setTouched(true);
    if (check.count || !martId) return;
    setBusy(true); setFormError(null);
    const bodies = buildCreateBodies(form, { martId, martName }).filter((b) => !done.includes(b.village_ids[0]));
    const made = [...done];
    let firstId = null;
    try {
      // 마을마다 한 번씩 — 하나가 실패하면 거기서 멈추고, 만들어진 마을은 기억해 다시 보내지 않는다
      for (const body of bodies) {
        const out = await createMarketVisit(body);
        firstId = firstId ?? out?.visits?.[0]?.visit_id ?? null;
        made.push(body.village_ids[0]);
        setDone([...made]);
      }
      notify(`방문 일정 ${made.length}개를 만들었어요 · 키오스크 공동구매에 바로 보여요`);
      backToBoard(firstId);
    } catch (err) {
      const madeNames = villages.filter((v) => made.includes(v.village_id)).map((v) => v.village_name);
      const msg = err.code === 'VALIDATION_FAILED' && err.status === 422
        ? '마감 시각이 이미 지났어요. 방문일을 늦추거나 마감을 직접 정해 주세요.'
        : err.status === 403 ? '이 계정으로는 이 마트의 방문을 만들 수 없어요.'
          : err.text || '방문 일정을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.';
      setFormError(madeNames.length ? `${madeNames.join(' · ')}은(는) 만들어졌어요. ${msg}` : msg);
    } finally {
      setBusy(false);
    }
  }

  const left = form.villageIds.filter((vid) => !done.includes(vid));
  return (
    <div className="adm-stack adm-vf">
      <TitleRow title="방문 일정 만들기" status={<span className="adm-vf__state">새 방문</span>} onBack={() => backToBoard()} />
      {touched && check.count > 0 ? (
        <div className="adm-vf__alert is-error" role="alert">{`고칠 곳이 ${check.count}곳 있어요. 빨간 칸을 고치면 [방문 일정 만들기]가 켜져요.`}</div>
      ) : (
        <div className="adm-mb-guide">방문 일정을 만들면 키오스크 공동구매에 바로 열려요. 받는 곳과 시간은 칸을 나눠 짧게 적어 주세요.</div>
      )}
      {!martId && <div className="adm-vf__alert is-error" role="alert">이 계정에는 마트가 정해져 있지 않아 방문을 만들 수 없어요. 마트 담당 계정으로 로그인해 주세요.</div>}

      <div className="adm-vf__grid">
        <section className="adm-card adm-vf__card">
          {/* 마트 — 로그인한 마트(고칠 수 없음) */}
          <div className="adm-vf__field">
            <Label sub="로그인한 마트">마트</Label>
            <div className="adm-vf__fixed">{martDisplayName(martName) || '내 마트'}</div>
          </div>

          {/* 방문 마을 — 여러 곳 체크 */}
          <div className="adm-vf__field">
            <Label sub="여러 곳 고를 수 있어요">방문 마을</Label>
            <div className="adm-vf__villages">
              {villages.map((v) => (
                <Choice key={v.village_id} on={form.villageIds.includes(v.village_id)} disabled={done.includes(v.village_id)}
                  onClick={() => toggleVillage(v.village_id)}>
                  <span className="adm-vf__check" aria-hidden="true">{form.villageIds.includes(v.village_id) ? '✓' : ''}</span>
                  {v.village_name}
                </Choice>
              ))}
              {!villages.length && <span className="adm-muted">담당 마을이 없어요. 관리자에게 마을을 받아 주세요.</span>}
            </div>
            <Below error={show('villages')}
              help={form.villageIds.length > 1
                ? `고른 마을마다 방문이 하나씩 만들어져요 — ${form.villageIds.length}곳을 고르면 같은 날 방문 ${form.villageIds.length}개 · 마감도 마을마다 같이 정해져요`
                : '1곳만 고르면 받는 곳 · 시간 칸이 하나로 보여요.'} />
          </div>

          {/* 방문일 */}
          <div className="adm-vf__field">
            <Label>방문일</Label>
            <span className={`adm-vf__date${show('visitDate') ? ' is-error' : ''}`}>
              <input className="adm-input" type="date" min={today} value={form.visitDate} aria-label="방문일"
                onChange={(e) => edit({ visitDate: e.target.value })} />
              <span className="adm-vf__date-day">{weekdayText(form.visitDate)}</span>
            </span>
            <Below error={show('visitDate')} warn={check.warns.visitDate} help="오늘보다 3일 이상 뒤로 고르면 자동 마감이 맞아요" />
          </div>

          {/* 받는 곳 · 시간 — 마을이 2곳 이상이면 마을별 표, 1곳이면 두 칸 */}
          {picked.length > 1 ? (
            <div className="adm-vf__field">
              <Label sub="마을마다 따로 적어요">마을별 받는 곳 · 시간</Label>
              <div className="adm-vf__table">
                <span className="adm-vf__th">마을</span>
                <span className="adm-vf__th">{`받는 곳 (${PLACE_MAX}자까지)`}</span>
                <span className="adm-vf__th">{`시간 (짧게 · ${TIME_SOFT}자 안쪽)`}</span>
                {picked.map((v) => (
                  <PlaceTimeRow key={v.village_id} name={v.village_name} done={done.includes(v.village_id)}
                    place={form.places[v.village_id] ?? ''} time={form.times[v.village_id] ?? ''}
                    placeError={show(`place:${v.village_id}`)} timeWarn={check.warns[`time:${v.village_id}`]}
                    onPlace={(x) => setPlace(v.village_id, x)} onTime={(x) => setTime(v.village_id, x)} />
                ))}
              </div>
              <Below help="마을마다 받는 곳이 달라요. 시간은 트럭이 그 마을에 닿는 시각을 적어 주세요. 예: 오전 10시쯤 · 오후 2시부터" />
            </div>
          ) : picked.length === 1 ? (
            <SinglePlaceTime vid={picked[0].village_id} form={form} check={check} show={show}
              onPlace={(x) => setPlace(picked[0].village_id, x)} onTime={(x) => setTime(picked[0].village_id, x)} />
          ) : null}

          {/* 요청 마감 */}
          <div className="adm-vf__field">
            <Label sub="비워 두면 자동">요청 마감</Label>
            <DeadlinePicker form={form} setForm={(fn) => { setTouched(true); setForm(fn); }} firstMode="auto"
              firstLabel="자동 · 방문 2일 전 저녁 6시"
              firstSub={!form.visitDate ? '방문일을 고르면 마감 시각이 보여요'
                : isPast(autoDeadline(form.visitDate)) ? `${deadlineText(autoDeadline(form.visitDate))} — 이미 지났어요`   // MB-05b
                  : `${deadlineText(autoDeadline(form.visitDate))} 에 마감돼요`}
              error={show('deadline')} />
          </div>
        </section>

        <KioskPreview
          title="마을 키오스크마다 이렇게 보여요"
          deadline={deadlineText(deadlineIso)}
          rows={(picked.length ? picked : [{ village_id: '_', village_name: '' }]).map((v) => ({
            key: v.village_id, name: v.village_name ? `${v.village_name} 키오스크` : '',
            preview: kioskPreview(form.visitDate, form.places[v.village_id], form.times[v.village_id]),
          }))} />
      </div>

      {formError && <p className="adm-error-line" role="alert">{formError}</p>}
      <div className="adm-vf__foot">
        <span className={`adm-vf__foot-note${touched && check.count ? ' is-error' : ''}`}>
          {touched && check.count ? `빨간 칸 ${check.count}곳을 고쳐 주세요` : ''}
        </span>
        <Button tone="soft" onClick={() => backToBoard()}>그만두기</Button>
        <Button onClick={submit} disabled={busy || !martId || (touched && check.count > 0)} data-log="MB-05_만들기_버튼" /* [로그] 11/21 */>
          {busy ? '만드는 중…' : done.length && left.length ? `남은 ${left.length}곳 만들기` : '방문 일정 만들기'}
        </Button>
      </div>
    </div>
  );
}

/** 마을 1곳일 때 — 받는 곳 · 시간 두 칸 (MB-05b 모양) */
function SinglePlaceTime({ vid, form, check, show, onPlace, onTime }) {
  const place = form.places[vid] ?? '';
  const time = form.times[vid] ?? '';
  return (
    <>
      <div className="adm-vf__field">
        <Label>받는 곳</Label>
        <textarea className={`adm-input adm-vf__place${show(`place:${vid}`) ? ' is-error' : ''}`} rows={1} value={place}
          placeholder="예: 마을회관 앞" aria-label="받는 곳" onChange={(e) => onPlace(e.target.value)} />
        <Below error={show(`place:${vid}`)} help="짧게 장소만 적어 주세요" count={`${charCount(place)} / ${PLACE_MAX}자`} />
      </div>
      <div className="adm-vf__field">
        <Label>시간</Label>
        <input className="adm-input" value={time} placeholder="예: 오전 10시쯤" aria-label="시간" onChange={(e) => onTime(e.target.value)} />
        <Below warn={check.warns[`time:${vid}`]} help="시간만 짧게 · 예: 오전 10시쯤, 오후 2시부터"
          count={`${charCount(time)}자 · ${TIME_SOFT}자 안쪽 권장`} />
      </div>
    </>
  );
}

/** 마을이 2곳 이상일 때 표 한 줄 */
function PlaceTimeRow({ name, done, place, time, placeError, timeWarn, onPlace, onTime }) {
  return (
    <>
      <span className="adm-vf__td-name">{name}{done && <small> · 만들어짐</small>}</span>
      <span className="adm-vf__td">
        <input className={`adm-input${placeError ? ' is-error' : ''}`} value={place} disabled={done} placeholder="예: 마을회관 앞"
          aria-label={`${name} 받는 곳`} onChange={(e) => onPlace(e.target.value)} />
        {placeError && <span className="adm-vf__below is-error"><span>{placeError}</span></span>}
      </span>
      <span className="adm-vf__td">
        <input className="adm-input" value={time} disabled={done} placeholder="예: 오전 10시쯤"
          aria-label={`${name} 시간`} onChange={(e) => onTime(e.target.value)} />
        {timeWarn && <span className="adm-vf__below is-warn"><span>조금 길어요</span></span>}
      </span>
    </>
  );
}

// ── MB-06 고치기 + 방문 취소 ─────────────────────────────────────────────────

function EditForm({ visit, members, villages, notify }) {
  const [form, setForm] = useState(() => editFormFrom(visit));
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const check = checkEdit(form, visit);
  const nowDeadline = deadlineText(visit.order_deadline_at);
  // 방문 목록 응답에 마을이 없어(BE 요청 예정) 마을 이름은 서버가 주면 쓰고, 담당 마을이 한 곳뿐이면 그 이름
  const villageName = visit.village_name ?? (villages.length === 1 ? villages[0].village_name : null);
  const oldPlace = String(visit.pickup_place ?? '').trim();
  const shownDeadline = form.deadlineMode === 'manual' && form.deadlineDate
    ? deadlineText(`${form.deadlineDate}T${form.deadlineTime}:00+09:00`) : nowDeadline;

  const set = (k) => (e) => { setFormError(null); setForm((f) => ({ ...f, [k]: e.target.value })); };

  async function save() {
    if (check.count || !check.changed.length) return;
    setBusy(true); setFormError(null);
    try {
      await updateMarketVisit(visit.visit_id, buildEditBody(form, visit));
      notify(`${shortDate(visit.visit_date)} 방문을 고쳤어요 · 키오스크에 바로 보여요`);
      backToBoard(visit.visit_id);
    } catch (err) {
      setFormError(err.code === 'VALIDATION_FAILED' ? '마감 시각을 다시 확인해 주세요. 지금보다 뒤여야 해요.'
        : err.status === 403 ? '이 계정으로는 이 방문을 고칠 수 없어요.'
          : err.text || '고친 내용을 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-stack adm-vf">
      <TitleRow title={`${shortDate(visit.visit_date)} ${martDisplayName(visit.mart_name)} 방문 · 일정 고치기`}
        status={<VisitStatusBadge status={visit.status} />} onBack={() => backToBoard(visit.visit_id)} />
      <div className="adm-mb-guide">방문 날짜와 마을은 고칠 수 없어요. 날짜가 바뀌면 이 방문을 취소하고 새로 만들어 주세요.</div>
      {members > 0 && (
        <div className="adm-mb-late">{`이미 주문한 주민 ${members}명의 키오스크 공동구매 화면에도 바뀐 받는 곳·시간이 바로 보여요.`}</div>
      )}

      <div className="adm-vf__grid">
        <section className="adm-card adm-vf__card">
          <div className="adm-vf__field">
            <Label sub="로그인한 마트">마트</Label>
            <div className="adm-vf__fixed">{martDisplayName(visit.mart_name) || '내 마트'}</div>
          </div>
          {villageName && (
            <div className="adm-vf__field">
              <Label>방문 마을</Label>
              <div className="adm-vf__fixed"><span>{villageName}</span><small>고칠 수 없어요</small></div>
            </div>
          )}
          <div className="adm-vf__field">
            <Label>방문일</Label>
            <div className="adm-vf__fixed"><span>{visit.visit_date}</span><small>{`${weekdayText(visit.visit_date)} · 고칠 수 없어요`}</small></div>
          </div>
          <div className="adm-vf__field">
            <Label>받는 곳</Label>
            <input className={`adm-input${check.errors.place ? ' is-error' : ''}`} value={form.place} aria-label="받는 곳"
              placeholder="예: 마을회관 앞" onChange={set('place')} />
            <Below error={check.errors.place}
              help={oldPlace && oldPlace !== form.place.trim() ? `전에는 「${oldPlace}」 이었어요` : '짧게 장소만 적어 주세요'}
              count={`${charCount(form.place)} / ${PLACE_MAX}자`} />
          </div>
          <div className="adm-vf__field">
            <Label>시간</Label>
            <input className="adm-input" value={form.time} aria-label="시간" placeholder="예: 오전 10시쯤" onChange={set('time')} />
            <Below warn={check.warns.time} help="시간만 짧게 · 예: 오전 10시쯤, 오후 2시부터"
              count={`${charCount(form.time)}자 · ${TIME_SOFT}자 안쪽 권장`} />
          </div>
          <div className="adm-vf__field">
            <Label sub="바꿀 때만 직접 정하기">요청 마감</Label>
            <DeadlinePicker form={form} setForm={setForm} firstMode="keep"
              firstLabel={`지금 마감 · ${nowDeadline || '—'}`}
              firstSub={visit.status?.code === 'CLOSED' ? '이미 마감됐어요 · 다시 열려면 직접 정하기' : '그대로 둬요'}
              error={check.errors.deadline} />
          </div>
        </section>

        <KioskPreview title="키오스크 공동구매에 이렇게 보여요" deadline={shownDeadline}
          rows={[{ key: visit.visit_id, name: villageName ? `${villageName} 키오스크` : '',
            preview: kioskPreview(visit.visit_date, form.place, form.time) }]} />
      </div>

      {formError && <p className="adm-error-line" role="alert">{formError}</p>}
      <div className="adm-vf__foot">
        {/* 방문 취소 — 왼쪽 끝 빨간 글자 버튼 (실수로 누르지 않게 저장 버튼과 떨어뜨림) */}
        <button type="button" className="adm-vf__cancel" data-log="MB-06_방문취소열기_버튼" onClick={() => setCancelOpen(true)}>이 방문 취소하기</button>
        <span className="adm-vf__foot-note">{check.changed.length ? `바뀐 칸: ${check.changed.join(' · ')}` : '바뀐 칸이 없어요'}</span>
        <Button tone="soft" onClick={() => backToBoard(visit.visit_id)}>그만두기</Button>
        <Button onClick={save} disabled={busy || check.count > 0 || !check.changed.length} data-log="MB-06_저장_버튼" /* [로그] 11/21 */>{busy ? '저장하는 중…' : '고친 내용 저장'}</Button>
      </div>

      {cancelOpen && <CancelModal visit={visit} members={members} notify={notify} onClose={() => setCancelOpen(false)} />}
    </div>
  );
}

/**
 * 방문 취소 확인 팝업 — 이유 필수(서버 규칙)
 *   취소하면 키오스크 「다음 트럭」 목록에서 빠지고 더 주문을 받지 않는다(서버 market.py list_visits).
 *   이미 들어온 주문을 주민에게 알리는 기능은 없다 → 사장님이 따로 알리도록 안내한다.
 */
function CancelModal({ visit, members, notify, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ok = reason.trim().length > 0;

  async function confirm() {
    if (!ok) { setError('취소 이유를 적어 주세요.'); return; }
    setBusy(true); setError(null);
    try {
      await updateMarketVisit(visit.visit_id, buildCancelBody(reason));
      notify(`${shortDate(visit.visit_date)} 방문을 취소했어요`);
      navigate('/admin/market/list');   // 취소한 방문은 게시판 칩에서 빠지므로 목록으로
    } catch (err) {
      setError(err.status === 403 ? '이 계정으로는 이 방문을 취소할 수 없어요.' : err.text || '취소하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      setBusy(false);
    }
  }

  return (
    <Modal title="이 방문을 취소할까요?" onClose={busy ? undefined : onClose} width={560}>
      <p className="adm-vf__modal-lead">{`${shortDate(visit.visit_date)} ${martDisplayName(visit.mart_name)} 방문을 취소해요.`}</p>
      <ul className="adm-vf__modal-list">
        <li>키오스크 공동구매에서 이 방문이 빠지고, 더 주문을 받지 않아요.</li>
        {members > 0
          ? <li className="is-warn">{`이미 주문한 주민이 ${members}명 있어요. 키오스크가 따로 알려 주지 않으니 받는 날 전에 직접 알려 주세요.`}</li>
          : <li>아직 주문한 주민은 없어요.</li>}
      </ul>
      <label className="adm-vf__field">
        <Label sub="꼭 적어 주세요">취소 이유</Label>
        <textarea className={`adm-input adm-vf__reason${error && !ok ? ' is-error' : ''}`} rows={2} maxLength={REASON_MAX}
          value={reason} placeholder="예: 트럭 고장으로 이날은 못 가요" onChange={(e) => { setError(null); setReason(e.target.value); }} />
        <Below error={error} count={`${charCount(reason)} / ${REASON_MAX}자`} />
      </label>
      <div className="adm-modal__buttons">
        <Button tone="soft" block onClick={onClose} disabled={busy}>그만두기</Button>
        <Button tone="danger" block onClick={confirm} disabled={busy} data-log="MB-06c_방문취소확정_버튼" /* [로그] 11/21 취소 이유 글은 안 남김 */>{busy ? '취소하는 중…' : '방문 취소하기'}</Button>
      </div>
    </Modal>
  );
}
