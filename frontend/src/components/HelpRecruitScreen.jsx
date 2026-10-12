import { useEffect, useMemo, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { createHelpRequest, getMyHelpRequest, getMyHelpRequests } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, findRecruitOverlap, isFutureWorkDate, isoPlus, slotLabel } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_DRAFT_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import HelpCalendar from './HelpCalendar';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';
import { HelpBoard } from './HelpHomeScreen';

const TASKS = ['마을회관 주변 제초', '고추 따기', '짐 나르기', '벼 말리기'];
const PLACES = ['마을회관 앞', '마을회관 앞 밭', '느티나무 옆 창고', '경로당'];
// 목록 맨 아래 항목. 고르면 그 줄이 입력칸으로 바뀌어 직접 적는다 (10/12).
const OTHER = '기타 (직접 쓰기)';
// 기타로 골라 놓고 비워 둔 채 넘어가려 할 때 보여 주고 읽는 문장 (10/12 · Figma S-10e · S-11e)
const MISSING_TEXT = { task: '할 일을 입력해 주세요', place: '장소를 입력해 주세요' };
const TIMES = [
  { code: 'MORNING', label: '오전' },
  { code: 'AFTERNOON', label: '오후' },
  { code: 'ALL_DAY', label: '하루' },
];
const COUNTS = [2, 3, 5, 10];
const GEAR = ['장갑, 모자', '장갑', '모자', '없음'];

const DEFAULT_DRAFT = {
  task: TASKS[0],
  workDate: isoPlus(7),
  timeSlot: 'MORNING',
  place: PLACES[0],
  headcount: 10,
  equipment: '장갑, 모자',
};

function readDraft() {
  try {
    return { ...DEFAULT_DRAFT, ...JSON.parse(window.sessionStorage.getItem(HELP_DRAFT_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_DRAFT };
  }
}

function saveDraft(draft) {
  window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(draft));
}

// 저장 실패 뒤 내 모집에서 같은 모집을 찾는다. 날짜·시간대·할 일이 같고 취소되지 않은 것.
function findSavedRecruit(mine, payload) {
  const rows = mine?.items ?? mine?.requests ?? [];
  return rows.find((row) => (
    String(row.work_date || '').slice(0, 10) === payload.workDate
    && (row.time_slot?.code ?? row.time_slot) === payload.timeSlot
    && row.task === payload.task
    && row.status?.code !== 'CANCELLED'
  )) || null;
}

function nextOption(options, current) {
  const index = options.indexOf(current);
  return options[(index + 1) % options.length];
}

/**
 * 할 일·장소 고르기 — 줄을 누르면 아래로 목록이 펼쳐진다 (10/12 · Figma S-10s · S-11s).
 * 목록에 없는 값(기타로 직접 쓴 값 · 음성으로 채운 값)은 「기타」로 보고 그 줄을 입력칸으로 보여 준다.
 */
function SelectRow({ label, value, options, placeholder, filled, invalid, onChange }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(() => Boolean(value) && !options.includes(value));
  const boxRef = useRef(null);
  const inputRef = useRef(null);

  // 음성(AI)이 목록 밖 값을 채우면 기타로 바꿔 보여 준다.
  useEffect(() => {
    if (value && !options.includes(value)) setCustom(true);
  }, [value, options]);

  // 목록 밖을 누르면 닫는다.
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [open]);

  const pick = (option) => {
    setOpen(false);
    if (option === OTHER) {
      setCustom(true);
      onChange('');
      // 입력칸이 그려진 뒤에 커서를 넣는다 (터치 키보드가 뜨게).
      window.setTimeout(() => inputRef.current?.focus(), 0);
      return;
    }
    setCustom(false);
    onChange(option);
  };

  // 빈 칸으로 넘어가려 하면 입력칸에 커서를 다시 넣는다.
  useEffect(() => {
    if (invalid && custom) inputRef.current?.focus();
  }, [invalid, custom]);

  const selected = custom ? OTHER : value;

  return (
    <div className="help-select" ref={boxRef}>
      <div
        className={`help-option help-select-row${open ? ' is-open' : ''}${invalid ? ' is-missing' : ''}${filled ? ' help-field--ai-filled' : ''}`}
        onClick={(event) => {
          // 입력칸을 누를 때는 목록을 열지 않는다.
          if (event.target.closest('input')) return;
          setOpen((current) => !current);
        }}
      >
        <span className="help-option-chip">{label}</span>
        {custom ? (
          <input
            ref={inputRef}
            className="help-select-input"
            type="text"
            value={value}
            maxLength={20}
            placeholder={placeholder}
            aria-label={`${label} 직접 쓰기`}
            aria-invalid={invalid || undefined}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <span className="help-option-value">
            <AccessibleText as="span">{value}</AccessibleText>
          </span>
        )}
        <button
          type="button"
          className="help-select-arrow"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`${label} 목록 ${open ? '닫기' : '열기'}`}
        />
      </div>
      {open ? (
        <ul className="help-select-list" role="listbox" aria-label={`${label} 고르기`}>
          {[...options, OTHER].map((option) => (
            <li key={option}>
              <button
                type="button"
                role="option"
                aria-selected={option === selected}
                className={`help-select-item${option === selected ? ' is-selected' : ''}${option === OTHER ? ' is-other' : ''}`}
                onClick={() => pick(option)}
              >
                {option}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OptionRow({ label, value, hint, invalid, filled, onActivate }) {
  const Tag = onActivate ? 'button' : 'div';
  return (
    <Tag
      type={onActivate ? 'button' : undefined}
      className={`help-option${invalid ? ' is-invalid' : ''}${filled ? ' help-field--ai-filled' : ''}`}
      onClick={onActivate}
    >
      <span className="help-option-chip">{label}</span>
      <span className="help-option-value">
        <AccessibleText as="span">{value}</AccessibleText>
        {hint ? <AccessibleText as="span" className="help-option-hint">{hint}</AccessibleText> : null}
        {invalid ? <span className="help-option-radio" aria-hidden="true" /> : null}
      </span>
      {invalid ? null : <span className="help-option-radio" aria-hidden="true" />}
    </Tag>
  );
}

function IconCheck() {
  return (
    <svg className="help-check" viewBox="0 0 180 180" aria-hidden="true">
      <circle cx="90" cy="90" r="78" fill="none" stroke="currentColor" strokeWidth="8" />
      <path d="M52 92l26 26 50-54" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function HelpRecruitScreen({ step, extraOverlay = null, fontSizeMode, onToggleFontSize }) {
  const [draft, setDraft] = useState(readDraft);
  // 음성으로 방금 채워진 칸만 잠깐 표시한다.
  const [filledKeys, setFilledKeys] = useState(() => readDraft().aiFilled || []);
  const [saving, setSaving] = useState(false);
  const [serverRecruit, setServerRecruit] = useState(null);
  // setState 는 비동기라 연타가 saving 보다 먼저 들어온다. 본인 확인과 같이 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const [error, setError] = useState('');
  // 기타로 비워 둔 칸 — 'task' · 'place' · ''
  const [missing, setMissing] = useState('');
  // 빈 칸이면 빨간 테두리·안내 문장을 켜고, 누를 때마다 소리로도 알린다. 채워져 있으면 true.
  const requireFilled = (key) => {
    if (String(draft[key] || '').trim()) return true;
    setMissing(key);
    announce([MISSING_TEXT[key]], { caption: false, listenAfter: false });
    return false;
  };
  useSpokenError(error);
  const [duplicate, setDuplicate] = useState(null);
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 다시 보낼 때 처음 보낸 내용을 그대로 쓴다.
  const pendingRef = useRef(null);

  const update = (patch) => {
    if (missing && String(patch[missing] || '').trim()) setMissing('');
    const next = { ...draft, ...patch };
    delete next.aiFilled;
    setDraft(next);
    saveDraft(next);
    setError('');
  };

  useEffect(() => {
    if (!filledKeys.length) return undefined;
    const timer = window.setTimeout(() => setFilledKeys([]), 1500);
    return () => window.clearTimeout(timer);
  }, [filledKeys]);

  useEffect(() => {
    // 같은 화면이면 이동하지 않고 초안만 다시 읽는다.
    const onDraft = () => {
      const next = readDraft();
      setDraft(next);
      setFilledKeys(Array.isArray(next.aiFilled) ? next.aiFilled : []);
    };
    window.addEventListener('kiosk-help-draft', onDraft);
    return () => window.removeEventListener('kiosk-help-draft', onDraft);
  }, []);

  const screen = step === 1 ? 'E-02' : step === 2 ? 'E-03' : step === 'confirm' ? 'E-04' : 'E-05';
  const label = step === 1 ? '모집 신청 1' : step === 2 ? '모집 신청 2' : step === 'confirm' ? '모집 최종 확인' : '모집 완료';
  const popup = step === 'confirm' || step === 'done';

  const guardDuplicate = async () => {
    await ensureSession();
    const mine = await getMyHelpRequests({ limit: 50 });
    const overlap = findRecruitOverlap(mine?.items ?? mine?.requests ?? [], {
      workDate: draft.workDate,
      timeSlot: draft.timeSlot,
    });
    if (!overlap) return false;
    setDuplicate(overlap);
    return true;
  };

  // 모집이 저장된 뒤의 처리. 처음 저장과 저장 실패 뒤 확인이 같이 쓴다.
  const finishCreated = (helpRequestId) => {
    if (helpRequestId) {
      let ids = [];
      try {
        ids = JSON.parse(window.sessionStorage.getItem(HELP_CREATED_KEY) || '[]');
      } catch {
        ids = [];
      }
      window.sessionStorage.setItem(
        HELP_CREATED_KEY,
        JSON.stringify([...(Array.isArray(ids) ? ids : []), helpRequestId]),
      );
    }
    goToScreen('E-05');
  };

  // 저장 실패 팝업을 빼고 남은 기존 오류 처리.
  const showCreateError = (err) => {
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (isSessionEnded(err)) return;
    if (err?.code === 'INVALID_WORK_DATE') {
      setError('내일부터 고를 수 있어요');
      goToScreen('E-02');
      return;
    }
    if (err?.code === 'SLOT_DUPLICATE_REQUEST' || /겹|중복/.test((err?.sentences || []).join(' '))) {
      setDuplicate({ task: draft.task, work_date: draft.workDate, time_slot: { code: draft.timeSlot } });
      return;
    }
    if (needsIdentity(err)) {
      reopenIdentity('E-04');
      return;
    }
    setError(err?.sentences?.[0] || '모집을 올리지 못했어요. 본인 확인 뒤 다시 해 주세요.');
  };

  const submit = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    const payload = {
      task: String(draft.task || '').trim(), // 기타로 직접 쓴 값의 앞뒤 빈칸 제거
      taskType: 'ETC',
      workDate: draft.workDate,
      timeSlot: draft.timeSlot,
      place: String(draft.place || '').trim(),
      headcount: draft.headcount,
      equipment: draft.equipment,
    };
    // 저장 요청을 보낸 뒤의 실패만 저장 실패 팝업으로 본다. 앞의 조회 실패는 저장과 상관없다.
    let posted = false;
    try {
      if (await guardDuplicate()) {
        isSubmittingRef.current = false;
        setSaving(false);
        return;
      }
      posted = true;
      const created = await createHelpRequest(payload);
      finishCreated(created?.help_request_id);
    } catch (err) {
      isSubmittingRef.current = false;
      setSaving(false);
      if (posted && isSaveUnknown(err)) {
        pendingRef.current = payload;
        setSaveFail({ checking: false });
        return;
      }
      showCreateError(err);
    }
  };

  // [다시 확인하기]. 같은 모집이 보이면 절대 다시 보내지 않는다(실서버에 시간 겹침 차단이 없다).
  const recheckCreate = async () => {
    const payload = pendingRef.current;
    if (isSubmittingRef.current || !payload) return;
    isSubmittingRef.current = true;
    setSaveFail({ checking: true });
    const out = await recheckSave({
      check: async () => findSavedRecruit(await getMyHelpRequests({ limit: 100 }), payload),
      resend: () => createHelpRequest(payload),
    });
    isSubmittingRef.current = false;
    if (out.kind === 'unknown') {
      setSaveFail({ checking: false });
      return;
    }
    setSaveFail(null);
    pendingRef.current = null;
    if (out.kind === 'saved') finishCreated(out.found.help_request_id);
    else if (out.kind === 'sent') finishCreated(out.res?.help_request_id);
    else showCreateError(out.error);
  };

  const dateOk = isFutureWorkDate(draft.workDate);

  // AI가 이미 저장한 모집이면, 화면에 남은 초안 대신 서버 값을 다시 읽는다.
  useEffect(() => {
    if (step !== 'done') return undefined;
    const handoff = readAiHandoff();
    if (handoff?.load !== 'helpCreated' || !handoff.id) return undefined;
    let alive = true;
    getMyHelpRequest(handoff.id)
      .then((data) => {
        if (!alive) return;
        const row = data?.help_request_id ? data : (data?.item || data?.request || null);
        if (!row) {
          goToScreen('E-10');
          return;
        }
        clearAiHandoff();
        setServerRecruit(row);
      })
      .catch((err) => {
        if (!alive || isSessionEnded(err)) return;
        if (needsIdentity(err)) reopenIdentity('E-05');
        else goToScreen('E-10');
      });
    return () => { alive = false; };
  }, [step]);

  // 확인·겹침·완료 팝업이 열릴 때 제목과 안내만 읽는다.
  useSpokenLines(step === 'confirm', ['모집 내용을 확인해주세요', '잘못된 내용은 다시 고칠 수 있습니다']);
  useSpokenLines(Boolean(duplicate), [
    '같은 시간에 모집한 일이 있어요',
    '같은 날 같은 시간에는 모집을 한 번만 할 수 있어요',
    duplicate ? [duplicate.task, dateWithWeekday(duplicate.work_date), slotLabel(duplicate.time_slot?.code)].filter(Boolean).join(' · ') : '',
  ]);
  const doneWhen = serverRecruit
    ? `${dateWithWeekday(serverRecruit.work_date)} ${slotLabel(serverRecruit.time_slot?.code || serverRecruit.time_slot)} · ${serverRecruit.place || ''}`
    : `${dateWithWeekday(draft.workDate)} ${slotLabel(draft.timeSlot)} · ${draft.place}`;
  useSpokenLines(step === 'done', ['품앗이 모집을 시작했습니다', doneWhen]);

  const summary = useMemo(() => ([
    ['할 일', draft.task],
    ['날짜', dateWithWeekday(draft.workDate)],
    ['시간', slotLabel(draft.timeSlot)],
    ['장소', draft.place],
    ['모집', `${draft.headcount}명`],
    ['준비물', draft.equipment],
  ]), [draft]);

  return (
    <NoticeShell
      screen={screen}
      brand="품앗이"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={label}
      extraOverlay={extraOverlay}
    >
      <div className={`help-screen${popup ? ' is-covered' : ''}`}>
        {popup ? <HelpBoard /> : null}

        {step === 1 ? (
          <>
            <section className="help-form" data-geometry-lock>
              <div className="help-form-head">
                <AccessibleText className="help-form-title">품앗이 모집 신청</AccessibleText>
                <span className="notice-badge">1 / 2</span>
              </div>
              <AccessibleText className={`help-form-guide${dateOk && missing !== 'task' ? '' : ' is-error'}`}>
                {missing === 'task'
                  ? MISSING_TEXT.task
                  : dateOk
                    ? '어떤 도움을, 언제 받을지 먼저 알려주세요'
                    : '오늘이나 지난 날짜는 고를 수 없어요. 내일 이후로 골라 주세요.'}
              </AccessibleText>
              <SelectRow label="할 일" value={draft.task} options={TASKS} placeholder="할 일을 적어 주세요" filled={filledKeys.includes('task')} invalid={missing === 'task'} onChange={(task) => update({ task })} />
              <OptionRow
                label="날짜"
                value={dateWithWeekday(draft.workDate)}
                invalid={!dateOk}
                filled={filledKeys.includes('workDate')}
                hint={dateOk ? '' : '내일부터 고를 수 있어요'}
              />
              <div className={`help-option help-option--time${filledKeys.includes('timeSlot') ? ' help-field--ai-filled' : ''}`}>
                <span className="help-option-chip">시간</span>
                <div className="help-time-row">
                  {TIMES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      className={`help-time${draft.timeSlot === item.code ? ' is-selected' : ''}`}
                      onClick={() => update({ timeSlot: item.code })}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="help-form-actions">
                <HelpPress className="notice-ghost" label="닫기" onActivate={() => goToScreen('E-01')} />
                <HelpPress className="notice-primary" label="다음" disabled={!dateOk} onActivate={() => { if (requireFilled('task')) goToScreen('E-03'); }} /> {/* 할 일이 비어 있으면 넘어가지 않고 알려 준다 */}
              </div>
            </section>
            <HelpCalendar selectedDate={draft.workDate} onSelectDate={(workDate) => update({ workDate })} />
          </>
        ) : null}

        {step === 2 ? (
          <>
            <section className="help-form" data-geometry-lock>
              <div className="help-form-head">
                <AccessibleText className="help-form-title">품앗이 모집 신청</AccessibleText>
                <span className="notice-badge">2 / 2</span>
              </div>
              <AccessibleText className={`help-form-guide${missing === 'place' ? ' is-error' : ''}`}>
                {missing === 'place' ? MISSING_TEXT.place : '장소와 필요한 인원을 확인해주세요'}
              </AccessibleText>
              {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
              <SelectRow label="장소" value={draft.place} options={PLACES} placeholder="장소를 적어 주세요" filled={filledKeys.includes('place')} invalid={missing === 'place'} onChange={(place) => update({ place })} />
              <OptionRow
                label="인원"
                value={`${draft.headcount}명`}
                filled={filledKeys.includes('headcount')}
                onActivate={() => update({ headcount: nextOption(COUNTS, draft.headcount) })}
              />
              <OptionRow label="준비물" value={draft.equipment} filled={filledKeys.includes('equipment')} onActivate={() => update({ equipment: nextOption(GEAR, draft.equipment) })} />
              <div className="help-form-actions">
                <HelpPress className="notice-ghost" label="이전" onActivate={() => goToScreen('E-02')} />
                <HelpPress
                  className="notice-primary"
                  label="신청 확인"
                  onActivate={async () => {
                    if (!requireFilled('place')) return; // 장소가 비어 있으면 넘어가지 않고 알려 준다
                    try {
                      if (await guardDuplicate()) return;
                      goToScreen('E-04');
                    } catch (err) {
                      if (isSessionEnded(err)) return;
                      if (needsIdentity(err)) reopenIdentity('E-03');
                      else setError(err?.sentences?.[0] || '모집 내역을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
                    }
                  }}
                />
              </div>
            </section>
            <HelpCalendar selectedDate={draft.workDate} />
          </>
        ) : null}

        {step === 'confirm' ? (
          <div className="help-scrim">
            <div className="help-popup" data-geometry-lock>
              <AccessibleText className="help-modal-title">모집 내용을 확인해주세요</AccessibleText>
              <AccessibleText className="help-modal-note">잘못된 내용은 다시 고칠 수 있습니다</AccessibleText>
              <dl className="notice-fields">
                {summary.map(([name, value]) => (
                  <div className={`notice-field${filledKeys.includes({ '할 일': 'task', 날짜: 'workDate', 시간: 'timeSlot', 장소: 'place', 모집: 'headcount', 준비물: 'equipment' }[name]) ? ' help-field--ai-filled' : ''}`} key={name}>
                    <dt><AccessibleText as="span">{name}</AccessibleText></dt>
                    <dd><AccessibleText as="span">{value}</AccessibleText></dd>
                  </div>
                ))}
              </dl>
              <AccessibleText className="help-hint">등록하면 바로 ‘모집 중’으로 표시됩니다</AccessibleText>
              {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
              <div className="help-modal-actions">
                <HelpPress className="notice-ghost" label="다시 고치기" onActivate={() => goToScreen('E-02')} />
                <HelpPress className="notice-primary" label="모집 시작" disabled={saving} onActivate={submit} />
              </div>
            </div>
          </div>
        ) : null}

        {duplicate ? (
          <div className="help-scrim">
            <div className="help-popup help-popup--center" data-geometry-lock role="dialog" aria-modal="true">
              <AccessibleText className="help-modal-title">같은 시간에 모집한 일이 있어요</AccessibleText>
              <AccessibleText className="help-modal-note">같은 날 같은 시간에는 모집을 한 번만 할 수 있어요</AccessibleText>
              <AccessibleText className="help-modal-note">
                {[duplicate.task, dateWithWeekday(duplicate.work_date), slotLabel(duplicate.time_slot?.code)].filter(Boolean).join(' · ')}
              </AccessibleText>
              <div className="help-modal-actions">
                <HelpPress className="notice-primary" label="날짜 다시 고르기" onActivate={() => { setDuplicate(null); goToScreen('E-02'); }} />
              </div>
            </div>
          </div>
        ) : null}

        {step === 'done' ? (
          <div className="help-scrim">
            <div className="help-popup help-popup--center" data-geometry-lock>
              <IconCheck />
              <AccessibleText className="help-modal-title">품앗이 모집을 시작했습니다</AccessibleText>
              <AccessibleText className="help-modal-note">{doneWhen}</AccessibleText>
              <span className="help-status">현재 상태 모집 중</span>
              <div className="help-modal-actions">
                <HelpPress className="notice-ghost" label="내역 확인" onActivate={() => goToScreen('E-10')} />
                {/* 모집을 마치면 세션은 두고 품앗이 홈으로 돌아간다. */}
                <HelpPress className="notice-primary" label="이용 종료" onActivate={() => goToScreen('E-01')} />
              </div>
            </div>
          </div>
        ) : null}

        {/* [나중에 하기]는 팝업만 닫는다. 확인 단계와 초안은 그대로 둔다. */}
        <SaveFailedPopup
          open={Boolean(saveFail)}
          checking={Boolean(saveFail?.checking)}
          onCheck={recheckCreate}
          onLater={() => {
            setSaveFail(null);
            pendingRef.current = null;
          }}
        />
      </div>
    </NoticeShell>
  );
}
