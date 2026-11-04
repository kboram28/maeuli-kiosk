import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import fieldDate from '../assets/photo/field-date.svg';
import fieldGear from '../assets/photo/field-gear.svg';
import fieldPeople from '../assets/photo/field-people.svg';
import fieldPlace from '../assets/photo/field-place.svg';
import fieldTask from '../assets/photo/field-task.svg';
import fieldTime from '../assets/photo/field-time.svg';
import stepDoneCheck from '../assets/photo/step-done-check.svg';
import doneRoundCheck from '../assets/photo/done-round-check.svg';
import AccessibleText from '../AccessibleText';
import { cancelHelpRequest, createHelpRequest, getMyHelpRequest, getMyHelpRequests } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, findRecruitOverlap, isFutureWorkDate, isoPlus, slotLabel } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_DRAFT_KEY, MEMBER_NAME_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import { MonthDatePicker } from './HelpCalendar';
import RecruitPickPopup, { RecruitTimePopup } from './RecruitPickPopup';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';
// RUN074·075·077 단계 표시. 칸 240 · 화살표 72 · 칸 240 · 화살표 72 · 칸 240 (사이 6)
// 완료 단계는 흐린 번호 원(35%·블러4) 위에 큰 체크를 겹친다. 시안은 ✓ 글자가 아니라 번호를 남긴다.
function RecruitSteps({ current }) {
  const items = ['일·날짜', '시간·장소', '인원·준비물'];
  return (
    <ol className="recruit-steps" aria-label="모집 단계">
      {items.map((label, index) => {
        const number = index + 1;
        const state = number < current ? 'done' : number === current ? 'now' : 'wait';
        return (
          <Fragment key={label}>
            {index > 0 ? <li className="recruit-step-arrow" aria-hidden="true">→</li> : null}
            <li className={`recruit-step is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="recruit-step-mark" aria-hidden="true">
                <span className="recruit-step-num">{number}</span>
                {state === 'done' ? <img className="recruit-step-check" src={stepDoneCheck} alt="" /> : null}
              </span>
              <span className="recruit-step-label">{label}</span>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

// 항목 심볼 64×64 — Figma '항목 심볼과 이름'의 심볼을 그대로 내보낸 SVG
const FIELD_ICONS = { task: fieldTask, date: fieldDate, time: fieldTime, place: fieldPlace, people: fieldPeople, gear: fieldGear };

function FieldMark({ kind }) {
  return <img className="recruit-field-icon" src={FIELD_ICONS[kind]} alt="" />;
}


// RUN078 할 일 6칸. 칸 안 작은 글은 고른 값에 넣지 않는다. (S-10s 2041:12238)
const TASKS = ['심기', '밭 갈기', '풀 뽑기', '거두기', '나르기', '고치기'];
const TASK_HINTS = {
  심기: '모종·파종',
  '밭 갈기': '로터리·두둑',
  '풀 뽑기': '제초·김매기',
  거두기: '고추·감자',
  나르기: '수확물 옮기기',
  고치기: '하우스·시설',
};
// RUN080 장소 3칸. 「말로 하기」는 입력칸을 연다.
const PLACES = ['경로당 앞', '우리 집 앞', '말로 하기'];
// 목록 맨 아래 항목. 고르면 그 줄이 입력칸으로 바뀌어 직접 적는다 (10/12).
const OTHER = '기타 (직접 쓰기)';
// 기타로 골라 놓고 비워 둔 채 넘어가려 할 때 보여 주고 읽는 문장 (10/12 · Figma S-10e · S-11e)
const MISSING_TEXT = { task: '할 일을 입력해 주세요', place: '장소를 입력해 주세요' };
// RUN075 시간 칸. 코드 값은 서버 시간대 그대로 두고, 보이는 범위만 시안에 맞춘다.
const TIMES = [
  { code: 'MORNING', label: '오전', hint: '7시~12시' },
  { code: 'AFTERNOON', label: '오후', hint: '1시~5시' },
  { code: 'ALL_DAY', label: '하루', hint: '7시~5시' },
];

function timeText(code) {
  const item = TIMES.find((row) => row.code === code);
  return item ? `${item.label} ${item.hint}` : slotLabel(code);
}
const COUNTS = [2, 3, 5, 10];
// RUN082 준비물 6칸 — 여러 개 고르면 ", "로 이어 붙인다 (예: 장갑, 모자)
const GEAR = ['장갑', '모자', '장화', '수건', '물병', '호미'];

const DEFAULT_DRAFT = {
  task: TASKS[0],
  workDate: isoPlus(7),
  timeSlot: 'MORNING',
  place: PLACES[0],
  headcount: 2, // 시안 예시 인원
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

function ChoiceList({ options, selected, onPick }) {
  return (
    <ul className="recruit-choices" role="listbox">
      {[...options, options === GEAR ? null : OTHER].filter(Boolean).map((option) => (
        <li key={option}>
          <button type="button" role="option" aria-selected={option === selected} onClick={() => onPick(option)}>
            {option}
          </button>
        </li>
      ))}
    </ul>
  );
}

// 항목 한 줄 (RUN074) — 제목 줄(심볼 64 + 56 Bold) 아래 값 칸 584 + 고르기 버튼 280
// direct=true 이면 값 칸이 글자 입력칸이 된다 (팝업의 「직접 입력하기」).
function PickField({ kind, label, value, placeholder, action, invalid, direct, tall, onOpen, onType }) {
  return (
    <div className={`recruit-field${invalid ? ' is-missing' : ''}${tall ? ' is-tall' : ''}`}>
      <span className="recruit-field-label"><FieldMark kind={kind} />{label}</span>
      <div className="recruit-field-row">
        {direct ? (
          <input
            className="recruit-field-value recruit-field-input"
            value={value}
            placeholder={placeholder}
            aria-label={`${label} 직접 입력`}
            autoFocus
            maxLength={40}
            onChange={(event) => onType(event.target.value)}
          />
        ) : (
          <div className={`recruit-field-value${value ? '' : ' is-empty'}`}>{value || placeholder}</div>
        )}
        <button type="button" className="recruit-pick" onClick={onOpen}>{action}</button>
      </div>
    </div>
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
  const [dateOpen, setDateOpen] = useState(false);
  // 열린 고르기 팝업 — 'task' · 'place' · 'gear' · 'time' · ''
  const [picker, setPicker] = useState('');
  // 「직접 입력하기」로 입력칸이 된 항목들
  const [direct, setDirect] = useState(() => ({
    task: Boolean(readDraft().task) && !TASKS.includes(readDraft().task),
    place: Boolean(readDraft().place) && !PLACES.includes(readDraft().place),
    gear: false,
  }));
  const openDirect = (key, field) => { setDirect((d) => ({ ...d, [key]: true })); update({ [field]: '' }); setPicker(''); };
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

  const screen = step === 1 ? 'E-02' : step === 2 ? 'E-03' : step === 3 ? 'E-03a' : step === 'confirm' ? 'E-04' : 'E-05';
  // RUN083 완료 화면도 머리글은 확인 화면(RUN076)과 같다
  const shellTitle = step === 'confirm' || step === 'done'
    ? '모집 내용을 확인해주세요'
    : '품앗이 모집 신청';
  const shellGuide = step === 1
    ? '할 일과 날짜를 알려주세요.'
    : step === 2
      ? '시간과 장소를 알려주세요.'
      : step === 3
        ? '필요한 인원과 준비물을 알려주세요.'
        : step === 'confirm'
          ? '잘못된 내용은 다시 고칠 수 있어요.'
          : step === 'done'
            ? '잘못된 내용은 다시 고칠 수 있어요.'
            : '';

  // 왜: RUN092처럼 기존 모집·새 모집을 나란히 보여 고르게 한다.
  const buildDuplicate = (existing) => ({
    existing: existing || null,
    next: {
      task: draft.task,
      work_date: draft.workDate,
      time_slot: { code: draft.timeSlot },
    },
  });

  const guardDuplicate = async () => {
    await ensureSession();
    const mine = await getMyHelpRequests({ limit: 50 });
    const overlap = findRecruitOverlap(mine?.items ?? mine?.requests ?? [], {
      workDate: draft.workDate,
      timeSlot: draft.timeSlot,
    });
    if (!overlap) return false;
    setDuplicate(buildDuplicate(overlap));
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
  const showCreateError = async (err) => {
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (isSessionEnded(err)) return;
    if (err?.code === 'INVALID_WORK_DATE') {
      // 왜: 날짜를 비우면 dateOk 가 false 가 되어 빨간 안내가 반드시 한 번 보인다
      update({ workDate: '' });
      // 왜: 날짜 단계의 빨간 안내(758줄) 하나로 충분하다. 같은 뜻 문장을 두 번 보이지 않는다(11/04)
      goToScreen('E-02');
      return;
    }
    if (err?.code === 'SLOT_DUPLICATE_REQUEST' || /겹|중복/.test((err?.sentences || []).join(' '))) {
      let existing = null;
      try {
        const mine = await getMyHelpRequests({ limit: 50 });
        existing = findRecruitOverlap(mine?.items ?? mine?.requests ?? [], {
          workDate: draft.workDate,
          timeSlot: draft.timeSlot,
        });
      } catch {
        existing = null;
      }
      setDuplicate(buildDuplicate(existing));
      return;
    }
    if (needsIdentity(err)) {
      reopenIdentity('E-04');
      return;
    }
    setError(err?.sentences?.[0] || '모집을 올리지 못했어요. 본인 확인 뒤 다시 해 주세요.');
  };

  // 왜: 시안 「이걸로 바꿀래요」— 기존 모집을 취소한 뒤 새 모집을 올린다.
  const replaceWithNew = async () => {
    if (isSubmittingRef.current || !duplicate) return;
    const existing = duplicate.existing;
    if (!existing?.help_request_id) {
      setDuplicate(null);
      goToScreen('E-02');
      return;
    }
    isSubmittingRef.current = true;
    setSaving(true);
    const payload = {
      task: String(draft.task || '').trim(),
      taskType: 'ETC',
      workDate: draft.workDate,
      timeSlot: draft.timeSlot,
      place: String(draft.place || '').trim(),
      headcount: draft.headcount,
      equipment: draft.equipment,
    };
    let posted = false;
    try {
      await cancelHelpRequest(existing.help_request_id, {
        expectedVersion: existing.request_version || existing.version || 1,
      });
      posted = true;
      const created = await createHelpRequest(payload);
      setDuplicate(null);
      finishCreated(created?.help_request_id);
    } catch (err) {
      isSubmittingRef.current = false;
      setSaving(false);
      if (posted && isSaveUnknown(err)) {
        pendingRef.current = payload;
        setDuplicate(null);
        setSaveFail({ checking: false });
        return;
      }
      await showCreateError(err);
    }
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
    '두 품앗이 중 하나를 골라주세요.',
  ]);
  const doneWhen = serverRecruit
    ? `${dateWithWeekday(serverRecruit.work_date)} ${slotLabel(serverRecruit.time_slot?.code || serverRecruit.time_slot)} · ${serverRecruit.place || ''}`
    : `${dateWithWeekday(draft.workDate)} ${timeText(draft.timeSlot)} · ${draft.place}`;
  // 완료 카드 2줄: 「10월 7일 수요일 · 오전 7시~12시」 ⏎ 「마을회관 앞」
  const doneLines = serverRecruit
    ? `${dateWithWeekday(serverRecruit.work_date)} · ${timeText(serverRecruit.time_slot?.code || serverRecruit.time_slot)}\n${serverRecruit.place || ''}`
    : `${dateWithWeekday(draft.workDate)} · ${timeText(draft.timeSlot)}\n${draft.place}`;
  useSpokenLines(step === 'done', ['품앗이 모집을 시작했습니다', doneWhen]);

  const summary = useMemo(() => ([
    ['할 일', draft.task],
    ['날짜', dateWithWeekday(draft.workDate)],
    ['시간', timeText(draft.timeSlot)],
    ['장소', draft.place],
    ['모집', `${draft.headcount}명`],
    ['준비물', draft.equipment],
  ]), [draft]);

  return (
    <NoticeShell
      screen={screen}
      // RUN074~077 흰 카드(recruit). RUN076 확인은 같은 흰 카드에 높이만 800 (recruit-confirm)
      tone={step === 1 || step === 2 || step === 3 ? 'recruit' : step === 'confirm' || step === 'done' ? 'recruit photo-notice--recruit-confirm' : 'board'}
      title={shellTitle}
      guide={shellGuide}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      overlay={(
        <>
          {/* S-10d 날짜 고르기. 오늘 이전은 흐리고, [선택 완료]로 이 화면(E-02)에 남긴다 */}
          {dateOpen ? (
            <div className="recruit-popup-scrim" onPointerDown={(event) => { if (event.target === event.currentTarget) setDateOpen(false); }}>
              <div className="recruit-popup recruit-popup--date" data-geometry-lock role="dialog" aria-modal="true" aria-label="날짜를 골라주세요">
                <p className="recruit-popup-title">날짜를 골라주세요</p>
                <MonthDatePicker
                  selectedDate={draft.workDate}
                  onSelectDate={(workDate) => update({ workDate })}
                  caption={draft.workDate ? `선택한 날짜 · ${dateWithWeekday(draft.workDate)}` : '날짜를 눌러 골라주세요'}
                />
                <div className="recruit-popup-actions is-two">
                  <HelpPress
                    className="recruit-popup-btn is-light"
                    label="직접 입력하기"
                    onActivate={() => { setDirect((d) => ({ ...d, date: true })); setDateOpen(false); }}
                  />
                  <HelpPress className="recruit-popup-btn" label="선택 완료" disabled={!dateOk} onActivate={() => setDateOpen(false)} />
                </div>
              </div>
            </div>
          ) : null}
          {picker === 'task' ? (
            <RecruitPickPopup
              title="할 일을 골라주세요"
              note="하실 일을 하나 골라주세요."
              options={TASKS}
              hints={TASK_HINTS}
              selected={draft.task}
              onPick={(task) => { update({ task }); setDirect((d) => ({ ...d, task: false })); setPicker(''); }}
              onDirect={() => openDirect('task', 'task')}
              onClose={() => setPicker('')}
            />
          ) : null}
          {picker === 'place' ? (
            <RecruitPickPopup
              title="장소를 골라주세요"
              note="목록에 없으면 말로 하세요."
              options={PLACES}
              cards
              selected={draft.place}
              onPick={(place) => {
                if (place === '말로 하기') { openDirect('place', 'place'); return; } // 말로 하기는 입력칸
                update({ place });
                setDirect((d) => ({ ...d, place: false }));
                setPicker('');
              }}
              onDirect={() => openDirect('place', 'place')}
              onClose={() => setPicker('')}
            />
          ) : null}
          {picker === 'gear' ? (
            <RecruitPickPopup
              multi
              cards
              title="준비물을 골라주세요"
              note="필요한 물건을 여러 개 골라주세요."
              options={GEAR}
              selected={draft.equipment}
              onPick={(equipment) => { update({ equipment: equipment || '없음' }); setDirect((d) => ({ ...d, gear: false })); setPicker(''); }}
              onDirect={() => openDirect('gear', 'equipment')}
              onClose={() => setPicker('')}
            />
          ) : null}
          {picker === 'time' ? (
            <RecruitTimePopup
              slot={draft.timeSlot}
              onPick={(timeSlot) => { update({ timeSlot }); setPicker(''); }}
              onClose={() => setPicker('')}
            />
          ) : null}
          {/* RUN092 시간겹침선택(1523:10491). 모집은 신청 문구를 모집 문구로 바꾼다. */}
          {duplicate ? (
            <div className="recruit-popup-scrim tg-popup-scrim">
              <div className="tg-popup tg-popup--conflict" data-geometry-lock role="dialog" aria-modal="true" aria-label="같은 시간에 모집한 일이 있어요">
                <AccessibleText className="tg-popup-title">같은 시간에 모집한 일이 있어요</AccessibleText>
                <AccessibleText className="tg-popup-desc">두 품앗이 중 하나를 골라주세요.</AccessibleText>
                <article className="tg-conflict-card">
                  <AccessibleText className="tg-conflict-label">지금 모집한 일</AccessibleText>
                  <AccessibleText className="tg-conflict-task">{duplicate.existing?.task || '품앗이'}</AccessibleText>
                  <AccessibleText className="tg-conflict-when">
                    {[
                      duplicate.existing?.work_date ? dateWithWeekday(duplicate.existing.work_date) : '',
                      duplicate.existing?.time_slot?.code ? timeText(duplicate.existing.time_slot.code) : '',
                    ].filter(Boolean).join(' · ')}
                  </AccessibleText>
                </article>
                <article className="tg-conflict-card">
                  <AccessibleText className="tg-conflict-label">새로 모집할 일</AccessibleText>
                  <AccessibleText className="tg-conflict-task">{duplicate.next?.task || draft.task || '품앗이'}</AccessibleText>
                  <AccessibleText className="tg-conflict-when">
                    {[
                      dateWithWeekday(duplicate.next?.work_date || draft.workDate),
                      timeText(duplicate.next?.time_slot?.code || draft.timeSlot),
                    ].filter(Boolean).join(' · ')}
                  </AccessibleText>
                </article>
                <div className="tg-actions tg-actions--pair">
                  <HelpPress
                    className="tg-btn is-light"
                    label="그대로 둘래요"
                    onActivate={() => { setDuplicate(null); goToScreen('E-10'); }}
                  />
                  <HelpPress
                    className="tg-btn"
                    label="이걸로 바꿀래요"
                    disabled={saving}
                    onActivate={replaceWithNew}
                  />
                </div>
              </div>
            </div>
          ) : null}
          {extraOverlay}
        </>
      )}
    >
      <div className="help-screen">
        {/* 단계 표시는 각 단계 카드 안 첫 줄에 둔다 — 시안처럼 카드 안 요소들을 같은 간격으로 벌리기 위해 */}

        {step === 1 ? (
          <section className="help-form recruit-form" data-geometry-lock>
            <RecruitSteps current={1} />
            <PickField
              kind="task"
              label="할 일"
              value={draft.task}
              placeholder="할 일을 적어 주세요"
              action="할 일 고르기"
              direct={direct.task}
              invalid={missing === 'task'}
              onOpen={() => setPicker('task')}
              onType={(task) => update({ task })}
            />
            {/* 왜: 예시가 지난 날짜면 바로 아래 「날짜는 내일부터 고를 수 있어요.」와 어긋난다(11/04 시험) */}
            <PickField
              kind="date"
              label="날짜"
              value={direct.date ? draft.workDate : dateWithWeekday(draft.workDate)}
              placeholder={`예: ${isoPlus(1)}`}
              action="날짜 고르기"
              direct={direct.date}
              invalid={!dateOk}
              onOpen={() => setDateOpen(true)}
              onType={(text) => {
                const digits = String(text).replace(/\D/g, '');
                // 숫자 8자면 YYYY-MM-DD 로 맞춘다
                const workDate = digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : text;
                update({ workDate });
              }}
            />
            {missing === 'task' || !dateOk ? (
              <AccessibleText className="recruit-note is-error">
                {missing === 'task' ? MISSING_TEXT.task : '날짜는 내일부터 고를 수 있어요.'}
              </AccessibleText>
            ) : null}
            <HelpPress className="recruit-next" label="다음" disabled={!dateOk} onActivate={() => { if (requireFilled('task')) goToScreen('E-03'); }} />
          </section>
        ) : null}

        {step === 2 ? (
          <section className="help-form recruit-form" data-geometry-lock>
            <RecruitSteps current={2} />
            {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
            <div className="recruit-field">
              <div className="recruit-field-head">
                <span className="recruit-field-label"><FieldMark kind="time" />시간</span>
              </div>
              <div className="recruit-times">
                {TIMES.map((item) => (
                  <div className="recruit-time-col" key={item.code}>
                    <button
                      type="button"
                      className={`recruit-time${draft.timeSlot === item.code ? ' is-selected' : ''}`}
                      aria-pressed={draft.timeSlot === item.code}
                      onClick={() => update({ timeSlot: item.code })}
                    >
                      {item.label}
                    </button>
                    {/* 시안: 시간 범위는 버튼 밑에 따로 쓴다 */}
                    <span className="recruit-time-hint">{item.hint}</span>
                  </div>
                ))}
                {/* 네 번째 칸. 글자는 두 줄, 연두색. (S-11 1847:11861 · RUN075) */}
                <div className="recruit-time-col">
                  <button type="button" className="recruit-chip" onClick={() => setPicker('time')}>{'시간\n정하기'}</button>
                </div>
              </div>
            </div>
            <PickField
              kind="place"
              label="장소"
              value={draft.place}
              placeholder="장소를 적어 주세요"
              action="장소 고르기"
              direct={direct.place}
              invalid={missing === 'place'}
              onOpen={() => setPicker('place')}
              onType={(place) => update({ place })}
            />
            {missing === 'place' ? <AccessibleText className="recruit-note is-error">{MISSING_TEXT.place}</AccessibleText> : null}
            <HelpPress className="recruit-next" label="다음" onActivate={() => { if (requireFilled('place')) goToScreen('E-03a'); }} />
          </section>
        ) : null}

        {step === 3 ? (
          <section className="help-form recruit-form" data-geometry-lock>
            <RecruitSteps current={3} />
            {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
            <div className="recruit-field">
              <span className="recruit-field-label"><FieldMark kind="people" />인원</span>
              <div className="recruit-count">
                <button type="button" aria-label="인원 1명 줄이기" disabled={Number(draft.headcount) <= 1} onClick={() => update({ headcount: Math.max(1, Number(draft.headcount) - 1) })}>−</button>
                <span>{draft.headcount}명</span>
                <button type="button" aria-label="인원 1명 늘리기" disabled={Number(draft.headcount) >= 30} onClick={() => update({ headcount: Math.min(30, Number(draft.headcount) + 1) })}>+</button>
              </div>
            </div>
            <PickField
              kind="gear"
              label="준비물"
              value={draft.equipment === '없음' ? '' : draft.equipment}
              placeholder="없음"
              action="준비물 고르기"
              direct={direct.gear}
              tall
              onOpen={() => setPicker('gear')}
              onType={(equipment) => update({ equipment })}
            />
            <HelpPress
              className="recruit-next"
              label="신청 확인"
              onActivate={async () => {
                try {
                  if (await guardDuplicate()) return;
                  goToScreen('E-04');
                } catch (err) {
                  if (isSessionEnded(err)) return;
                  if (needsIdentity(err)) reopenIdentity('E-03a');
                  else setError(err?.sentences?.[0] || '모집 내역을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
                }
              }}
            />
          </section>
        ) : null}

        {step === 'confirm' ? <AccessibleText className="recruit-almost">거의 다 됐어요</AccessibleText> : null}
        {step === 'confirm' ? (
          // RUN076 모집 확인 — 이름 칸 88, 줄 높이 56 · 사이 30, 안내 2줄, 버튼 432×120 두 개
          <section className="help-form recruit-form recruit-confirm" data-geometry-lock>
            <AccessibleText className="recruit-who">{`${window.sessionStorage.getItem(MEMBER_NAME_KEY) || '회원'}님의 품앗이`}</AccessibleText>
            <dl className="recruit-summary">
              {summary.map(([name, value]) => (
                <div className={`recruit-summary-row${filledKeys.includes({ '할 일': 'task', 날짜: 'workDate', 시간: 'timeSlot', 장소: 'place', 모집: 'headcount', 준비물: 'equipment' }[name]) ? ' help-field--ai-filled' : ''}`} key={name}>
                  <dt><AccessibleText as="span">{name}</AccessibleText></dt>
                  <dd><AccessibleText as="span">{value}</AccessibleText></dd>
                </div>
              ))}
            </dl>
            <AccessibleText className="recruit-confirm-note">{'등록하면 바로\n‘모집 중’으로 표시됩니다.'}</AccessibleText>
            {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
            <div className="recruit-confirm-actions">
              <HelpPress className="recruit-next" label="다시 고치기" onActivate={() => goToScreen('E-02')} />
              <HelpPress className="recruit-next" label="모집 시작" disabled={saving} onActivate={submit} />
            </div>
          </section>
        ) : null}

        {step === 'done' ? (
          // RUN083 모집 완료 — 둥근 체크 176 · 제목 · 할 일 · 언제/어디 2줄 · 상태 알약 · 버튼 2개
          <section className="help-form recruit-form recruit-done" data-geometry-lock>
            <img className="recruit-done-icon" src={doneRoundCheck} alt="" />
            <AccessibleText className="recruit-done-title">품앗이 모집을 시작했어요</AccessibleText>
            <AccessibleText className="recruit-done-task">{serverRecruit?.task || draft.task}</AccessibleText>
            <AccessibleText className="recruit-done-when">{doneLines}</AccessibleText>
            <span className="recruit-done-status">현재 상태  모집 중</span>
            <div className="recruit-confirm-actions">
              <HelpPress className="recruit-next" label="내역 확인" onActivate={() => goToScreen('E-10')} />
              {/* 모집을 마치면 세션은 두고 품앗이 홈으로 돌아간다. */}
              <HelpPress className="recruit-next" label="이용 종료" onActivate={() => goToScreen('E-01')} />
            </div>
          </section>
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
