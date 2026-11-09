import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import doneRoundCheck from '../assets/photo/done-round-check.svg';
import AccessibleText from '../AccessibleText';
import StepProgress from './StepProgress';
import { cancelHelpRequest, createHelpRequest, getMyHelpRequest, getMyHelpRequests } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, findRecruitOverlap, isFutureWorkDate, isoPlus, slotLabel } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_DRAFT_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import { MonthDatePicker } from './HelpCalendar';
import { RECRUIT_STEPS, recruitStepScreen } from '../recruitSteps';
import { SLOT_RANGE, clockText, hour12, isPm, isValidRange, periodLabel, rangeText, slotForRange, stepHour, stepMinute } from '../recruitTime';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';

// 완료 카드 둥근 체크 크기 — 보통 156px, 글이 넘치면 96px까지 줄이고, 글자까지 줄인 때(tight)는 80px까지
const DONE_ICON_MAX = 156;
const DONE_ICON_MIN = 96;
const DONE_ICON_TIGHT_MIN = 80;
const DONE_BLOCK = 380; // 체크 156 + 할 일 1줄 56 + 날짜·시간·장소 3줄 168
// 모집 6단계 표시 (11/09 · Figma 3120:23391) — 번호 원 70 · 이름 32 Bold, 칸 148 × 6
// 지금 단계는 진한 원 + 흰 번호, 끝난 단계는 연한 원, 남은 단계는 흰 원
// 단계 표시 — 공통 부품 StepProgress(대기·현재·완료). 지나간 단계는 회색 + 체크 (11/09 Figma 「단계 개별 부품」)
// 자리(위치·6칸 폭)는 photo.css 의 .recruit-steps6 가 그대로 정한다
function RecruitSteps({ current }) {
  return <StepProgress steps={RECRUIT_STEPS} current={current} ariaLabel="모집 단계" className="recruit-steps6" />;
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
// 서버에서 시간대(time_slot)만 온 모집을 보여 줄 때 쓰는 범위 글자. 모집 화면의 버튼은 11/09 지움
const TIMES = [
  { code: 'MORNING', label: '오전', hint: '7시~12시' },
  { code: 'AFTERNOON', label: '오후', hint: '1시~5시' },
  { code: 'ALL_DAY', label: '하루', hint: '7시~5시' },
];

function timeText(code) {
  const item = TIMES.find((row) => row.code === code);
  return item ? `${item.label} ${item.hint}` : slotLabel(code);
}
// 6단계 화면마다 카드 안 안내 한 줄과 질문 (Figma 3120:23391)
// 03 시간: 오전·오후·하루 버튼은 지움 — 시작·끝 시간만 ▲▼로 맞춘다 (11/09 회의: 애매한 시간·밤 작업)
const STEP_TEXT = {
  1: { hint: '말로 답하거나 아래에서 골라주세요.', question: '어떤 일을 함께 할까요?' },
  2: { hint: '달력에서 고르거나 날짜를 말씀해주세요.', question: '언제 함께 할까요?' },
  3: { hint: '시작 시간과 끝 시간을 맞추거나 말씀해주세요.', question: '몇 시부터 몇 시까지 할까요?' },
  4: { hint: '거의 다 왔어요. 장소를 알려주세요.', question: '어디에서 만날까요?' },
  5: { hint: '이제 인원과 준비물만 남았어요.', question: '몇 분의 도움이 필요하세요?' },
  6: { hint: '마지막 단계예요. 여러 개 골라도 돼요.', question: '무엇을 가져오면 될까요?' },
};
// RUN082 준비물 6칸 — 여러 개 고르면 ", "로 이어 붙인다 (예: 장갑, 모자)
const GEAR = ['장갑', '모자', '장화', '수건', '물병', '호미'];

function gearList(equipment) {
  const text = String(equipment || '').trim();
  if (!text || text === '없음') return [];
  return text.split(',').map((item) => item.trim()).filter(Boolean);
}

const DEFAULT_DRAFT = {
  task: TASKS[0],
  workDate: isoPlus(7),
  timeSlot: 'MORNING', // 서버가 아직 받는 시간대 — 시작·끝 시간으로 계산해 둔다
  startTime: SLOT_RANGE.MORNING[0], // 07:00
  endTime: SLOT_RANGE.MORNING[1], // 12:00
  place: PLACES[0],
  headcount: 2, // 시안 예시 인원
  equipment: '장갑, 모자',
};

function readDraft() {
  let saved = {};
  try {
    saved = JSON.parse(window.sessionStorage.getItem(HELP_DRAFT_KEY) || '{}');
  } catch {
    saved = {};
  }
  // 시간대만 있는 예전 초안이면 그 시간대 범위로 시작·끝 시간을 채운다
  if (saved.timeSlot && !(saved.startTime && saved.endTime) && SLOT_RANGE[saved.timeSlot]) {
    [saved.startTime, saved.endTime] = SLOT_RANGE[saved.timeSlot];
  }
  return { ...DEFAULT_DRAFT, ...saved };
}

// 화면에 보이는 시간: 시작·끝이 있으면 「오전 7시 ~ 낮 12시」, 서버에서 시간대만 온 모집은 「오전 7시~12시」
function draftTimeText(draft) {
  return rangeText(draft.startTime, draft.endTime) || timeText(draft.timeSlot);
}
function rowTimeText(row) {
  return rangeText(row?.start_time, row?.end_time) || timeText(row?.time_slot?.code || row?.time_slot);
}

// 시작·끝 시간 상자 하나 (Figma 03 · 03b)
//  · 제목 옆 오전 AM / 오후 PM 알약 — 「다음 날」 표시·날짜는 넣지 않음 (11/09: 시작이 오후 늦고 끝이 오전이면 다음 날인 게 보임)
//  · 12시간 숫자 · 시 ▲▼ 1시간 · 분 ▲▼ 10분 · 아래에 「오전 7시」
function TimeBox({ title, value, invalid, onChange }) {
  const minute = String(value || '00:00').slice(3, 5);
  return (
    <div className={`recruit-six-timebox${invalid ? ' is-missing' : ''}`} role="group" aria-label={title}>
      {/* 제목 줄: 「시작 시간」 + 옆에 오전 AM(연노랑) / 오후 PM(진한 청록) — 12시를 넘으면 저절로 바뀜 */}
      <span className="recruit-six-timebox-head">
        <span className="recruit-six-timebox-title">{title}</span>
        <span className={`recruit-six-timebox-period${isPm(value) ? ' is-pm' : ''}`}>{periodLabel(value)}</span>
      </span>
      <button type="button" className="recruit-six-btn is-light is-up-h" aria-label={`${title} 한 시간 늦추기`} onClick={() => onChange(stepHour(value, 1))}>▲</button>
      <button type="button" className="recruit-six-btn is-light is-up-m" aria-label={`${title} 10분 늦추기`} onClick={() => onChange(stepMinute(value, 1))}>▲</button>
      <span className="recruit-six-timebox-num is-h">{hour12(value)}</span>
      <span className="recruit-six-timebox-colon">:</span>
      <span className="recruit-six-timebox-num is-m">{minute}</span>
      <button type="button" className="recruit-six-btn is-light is-down-h" aria-label={`${title} 한 시간 당기기`} onClick={() => onChange(stepHour(value, -1))}>▼</button>
      <button type="button" className="recruit-six-btn is-light is-down-m" aria-label={`${title} 10분 당기기`} onClick={() => onChange(stepMinute(value, -1))}>▼</button>
      <span className="recruit-six-timebox-caption">{clockText(value)}</span>
    </div>
  );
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
  // 「직접 쓰기」로 입력칸이 된 항목. 목록 밖 값(말로 채운 값)이면 처음부터 입력칸으로 보여 준다.
  const [direct, setDirect] = useState(() => ({
    task: Boolean(readDraft().task) && !TASKS.includes(readDraft().task),
    place: Boolean(readDraft().place) && !PLACES.includes(readDraft().place),
  }));
  // 말로 목록 밖 값이 들어오면 입력칸으로 바꿔 보여 준다
  useEffect(() => {
    setDirect((d) => ({
      task: d.task || (Boolean(draft.task) && !TASKS.includes(draft.task)),
      place: d.place || (Boolean(draft.place) && !PLACES.includes(draft.place)),
    }));
  }, [draft.task, draft.place]);
  const openDirect = (key) => { setDirect((d) => ({ ...d, [key]: true })); update({ [key]: '' }); };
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

  // 입력 단계(1~6)는 recruitSteps.js 표로, 확인·완료는 E-04·E-05
  const isInput = typeof step === 'number';
  const screen = isInput ? recruitStepScreen(step) : step === 'confirm' ? 'E-04' : 'E-05';
  const goNext = () => goToScreen(recruitStepScreen(step + 1));
  // 확인(E-04)은 11/09 새 시안 「품앗이 모집 확인」(Figma 3121:24073). 완료(RUN083)는 예전 머리글 그대로
  const shellTitle = step === 'confirm'
    ? '품앗이 모집 확인'
    : step === 'done'
      ? '모집 내용을 확인해주세요'
      : '품앗이 모집 신청';
  const shellGuide = isInput
    ? '하나씩 차례로 알려주세요.'
    : step === 'confirm'
      ? '이 내용으로 모집할까요?'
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
      // 왜: 날짜 단계(E-02d)의 빨간 안내 하나로 충분하다. 같은 뜻 문장을 두 번 보이지 않는다(11/04)
      goToScreen('E-02d');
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
      startTime: draft.startTime,
      endTime: draft.endTime,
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
      startTime: draft.startTime,
      endTime: draft.endTime,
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
  const timeOk = isValidRange(draft.startTime, draft.endTime);
  // 끝 시간이 시작보다 이르면 다음 날 끝나는 밤 일 (Figma 03b)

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
  useSpokenLines(step === 'confirm', ['품앗이 모집 확인', '이 내용으로 모집할까요?']);
  useSpokenLines(Boolean(duplicate), [
    '같은 시간에 모집한 일이 있어요',
    '두 품앗이 중 하나를 골라주세요.',
  ]);
  const doneWhen = serverRecruit
    ? `${dateWithWeekday(serverRecruit.work_date)} ${rowTimeText(serverRecruit)} · ${serverRecruit.place || ''}`
    : `${dateWithWeekday(draft.workDate)} ${draftTimeText(draft)} · ${draft.place}`;
  // 완료 카드 3줄 (11/09 시안): 「10월 7일 수요일」 ⏎ 「오전 7시 ~ 낮 12시」 ⏎ 「마을회관 앞」
  // 날짜·시간·장소를 한 줄씩 둬서 「오후 11시 ~ 다음 날 오전 4시」처럼 긴 시간도 한 줄에 들어가게 한다.
  const doneLines = serverRecruit
    ? `${dateWithWeekday(serverRecruit.work_date)}\n${rowTimeText(serverRecruit)}\n${serverRecruit.place || ''}`
    : `${dateWithWeekday(draft.workDate)}\n${draftTimeText(draft)}\n${draft.place}`;
  useSpokenLines(step === 'done', ['품앗이 모집을 시작했습니다', doneWhen]);

  // 완료 카드가 넘치면 위의 둥근 체크를 줄인다 (11/09 결정).
  // 체크 + 할 일 + 날짜·시간·장소가 쓰는 높이는 늘 380px (보통: 체크 156 + 할 일 1줄 56 + 3줄 168).
  // 글이 길어 줄이 늘면 늘어난 만큼 체크를 줄이고(최소 96), 그래도 모자라면 글자를 한 단계 작게(tight) 한다.
  const doneRef = useRef(null);
  const [doneIcon, setDoneIcon] = useState(DONE_ICON_MAX);
  // tight는 「어떤 글」에서 줄였는지로 기억한다 — 글이 바뀌면 저절로 보통 크기부터 다시 잰다
  const [tightFor, setTightFor] = useState(null);
  const doneTight = tightFor === `${doneLines}|${serverRecruit?.task || draft.task}`;
  useLayoutEffect(() => {
    if (step !== 'done' || !doneRef.current) return;
    const task = doneRef.current.querySelector('.recruit-done-task');
    const when = doneRef.current.querySelector('.recruit-done-when');
    if (!task || !when) return;
    // scrollHeight가 아니라 칸 높이(clientHeight)로 잰다 — 48px 글자는 56px 줄보다 살짝 커서 scrollHeight가 63이 됨
    const room = DONE_BLOCK - task.clientHeight - when.clientHeight;
    if (room < DONE_ICON_MIN && !doneTight) { setTightFor(`${doneLines}|${serverRecruit?.task || draft.task}`); return; } // 글자를 줄인 뒤 다시 잰다
    setDoneIcon(Math.min(DONE_ICON_MAX, Math.max(DONE_ICON_TIGHT_MIN, room)));
  }, [step, doneLines, doneTight, serverRecruit?.task, draft.task]);


  return (
    <NoticeShell
      screen={screen}
      // RUN074~077 흰 카드(recruit). RUN076 확인은 같은 흰 카드에 높이만 800 (recruit-confirm)
      tone={isInput || step === 'confirm' ? 'recruit' : step === 'done' ? 'recruit photo-notice--recruit-confirm' : 'board'}
      title={shellTitle}
      guide={shellGuide}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      overlay={(
        <>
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
                      duplicate.existing ? rowTimeText(duplicate.existing) : '',
                    ].filter(Boolean).join(' · ')}
                  </AccessibleText>
                </article>
                <article className="tg-conflict-card">
                  <AccessibleText className="tg-conflict-label">새로 모집할 일</AccessibleText>
                  <AccessibleText className="tg-conflict-task">{duplicate.next?.task || draft.task || '품앗이'}</AccessibleText>
                  <AccessibleText className="tg-conflict-when">
                    {[
                      dateWithWeekday(duplicate.next?.work_date || draft.workDate),
                      draftTimeText(draft),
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

        {isInput ? (
          // 6단계 공통 틀 (Figma 3120:23391): 단계 표시 · 안내 한 줄 · 질문 · 고르는 칸 · [다음]
          <section className={`help-form recruit-form recruit-six is-step${step}`} data-geometry-lock>
            <RecruitSteps current={step} />
            {/* 오류·빠진 칸 안내는 안내 한 줄 자리에 빨갛게 바꿔 보여 준다 */}
            {error ? <AccessibleText className="recruit-six-hint is-error">{error}</AccessibleText>
              : missing ? <AccessibleText className="recruit-six-hint is-error">{MISSING_TEXT[missing]}</AccessibleText>
                : step === 2 && !dateOk ? <AccessibleText className="recruit-six-hint is-error">날짜는 내일부터 고를 수 있어요.</AccessibleText>
                  : step === 3 && !timeOk ? <AccessibleText className="recruit-six-hint is-error">{draft.startTime === draft.endTime ? '시작 시간과 끝 시간이 같아요.' : '다음 날까지는 저녁 6시 이후에 시작하는 일만 돼요.'}</AccessibleText>
                  : <AccessibleText className="recruit-six-hint">{STEP_TEXT[step].hint}</AccessibleText>}
            <AccessibleText className="recruit-six-question">{STEP_TEXT[step].question}</AccessibleText>

            <div className="recruit-six-body">
              {step === 1 ? (
                // 1 할 일 — 2열 3줄 + 직접 쓰기 (Figma 01)
                <>
                  <div className="recruit-six-grid">
                    {TASKS.map((task) => {
                      const on = !direct.task && draft.task === task;
                      return (
                        <button key={task} type="button" className={`recruit-six-btn${on ? ' is-selected' : ''}${filledKeys.includes('task') && on ? ' help-field--ai-filled' : ''}`} aria-pressed={on} onClick={() => { setDirect((d) => ({ ...d, task: false })); update({ task }); }}>
                          <span className="recruit-six-btn-label">{on ? `✓ ${task}` : task}</span>
                          <span className="recruit-six-btn-hint">{TASK_HINTS[task]}</span>
                        </button>
                      );
                    })}
                  </div>
                  {direct.task ? (
                    <input className={`recruit-six-input${missing === 'task' ? ' is-missing' : ''}`} value={draft.task} placeholder="할 일을 적어 주세요" aria-label="할 일 직접 쓰기" autoFocus maxLength={40} onChange={(event) => update({ task: event.target.value })} />
                  ) : (
                    <button type="button" className="recruit-six-btn is-light recruit-six-wide" onClick={() => openDirect('task')}>직접 쓰기</button>
                  )}
                </>
              ) : null}

              {step === 2 ? (
                // 2 날짜 — 고른 날짜 + 두 주씩 보이는 달력 (Figma 02 · 02a · 02b)
                <>
                  <div className={`recruit-six-value${dateOk ? '' : ' is-missing'}${filledKeys.includes('workDate') ? ' help-field--ai-filled' : ''}`}>
                    {draft.workDate ? dateWithWeekday(draft.workDate) : '날짜를 골라주세요'}
                  </div>
                  <MonthDatePicker selectedDate={draft.workDate} onSelectDate={(workDate) => update({ workDate })} />
                </>
              ) : null}

              {step === 3 ? (
                // 3 시간 — 시작·끝 시간만 (Figma 03 · 11/09 오전·오후·하루 버튼 삭제)
                // 바꿀 때마다 서버가 아직 받는 시간대(time_slot)도 같이 계산해 둔다
                <div className={`recruit-six-times${filledKeys.includes('startTime') ? ' help-field--ai-filled' : ''}`}>
                  <TimeBox
                    title="시작 시간"
                    value={draft.startTime}
                    invalid={!timeOk}
                    onChange={(startTime) => update({ startTime, timeSlot: slotForRange(startTime, draft.endTime) || draft.timeSlot })}
                  />
                  <TimeBox
                    title="끝 시간"
                    value={draft.endTime}
                    invalid={!timeOk}
                    onChange={(endTime) => update({ endTime, timeSlot: slotForRange(draft.startTime, endTime) || draft.timeSlot })}
                  />
                </div>
              ) : null}

              {step === 4 ? (
                // 4 장소 — 고른 장소 + 세 칸 + 직접 입력하기 (Figma 04). 「말로 하기」도 입력칸을 연다
                <>
                  {direct.place ? (
                    <input className={`recruit-six-value recruit-six-input${missing === 'place' ? ' is-missing' : ''}`} value={draft.place} placeholder="장소를 적어 주세요" aria-label="장소 직접 쓰기" autoFocus maxLength={40} onChange={(event) => update({ place: event.target.value })} />
                  ) : (
                    <div className={`recruit-six-value${filledKeys.includes('place') ? ' help-field--ai-filled' : ''}`}>{draft.place || '장소를 골라주세요'}</div>
                  )}
                  <div className="recruit-six-row is-three is-cards">
                    {PLACES.map((place) => {
                      const on = !direct.place && draft.place === place;
                      return (
                        <button key={place} type="button" className={`recruit-six-btn is-card${on ? ' is-selected' : ''}`} aria-pressed={on} onClick={() => {
                          if (place === '말로 하기') { openDirect('place'); return; }
                          setDirect((d) => ({ ...d, place: false }));
                          update({ place });
                        }}>
                          <span className="recruit-six-btn-label">{on ? `✓ ${place}` : place}</span>
                        </button>
                      );
                    })}
                  </div>
                  <AccessibleText className="recruit-six-note">목록에 없는 장소도 말씀하실 수 있어요.</AccessibleText>
                  <button type="button" className="recruit-six-btn is-light recruit-six-wide" onClick={() => openDirect('place')}>직접 입력하기</button>
                </>
              ) : null}

              {step === 5 ? (
                // 5 인원 — −/+ 220 (Figma 05). 1~30명
                <>
                  <div className={`recruit-six-count${filledKeys.includes('headcount') ? ' help-field--ai-filled' : ''}`}>
                    <button type="button" className="recruit-six-btn is-light" aria-label="인원 1명 줄이기" disabled={Number(draft.headcount) <= 1} onClick={() => update({ headcount: Math.max(1, Number(draft.headcount) - 1) })}>−</button>
                    <span>{draft.headcount}명</span>
                    <button type="button" className="recruit-six-btn is-light" aria-label="인원 1명 늘리기" disabled={Number(draft.headcount) >= 30} onClick={() => update({ headcount: Math.min(30, Number(draft.headcount) + 1) })}>+</button>
                  </div>
                  <AccessibleText className="recruit-six-note is-center">필요한 인원을 말씀하셔도 돼요.</AccessibleText>
                </>
              ) : null}

              {step === 6 ? (
                // 6 준비물 — 여러 개 고름 + 「준비물 필요 없어요」 (Figma 06 · 06a). 목록 밖 물건(말로 채운 값)은 남겨 둔다
                (() => {
                  const picked = gearList(draft.equipment);
                  const none = picked.length === 0;
                  const toggle = (item) => {
                    const next = picked.includes(item) ? picked.filter((g) => g !== item) : [...picked, item];
                    update({ equipment: next.length ? next.join(', ') : '없음' });
                  };
                  return (
                    <>
                      <div className="recruit-six-grid is-gear">
                        {GEAR.map((item) => {
                          const on = picked.includes(item);
                          return (
                            <button key={item} type="button" className={`recruit-six-btn${on ? ' is-selected' : ''}`} aria-pressed={on} onClick={() => toggle(item)}>
                              <span className="recruit-six-btn-label">{on ? `✓ ${item}` : item}</span>
                            </button>
                          );
                        })}
                      </div>
                      <button type="button" className={`recruit-six-btn is-light recruit-six-wide${none ? ' is-selected' : ''}`} aria-pressed={none} onClick={() => update({ equipment: '없음' })}>
                        <span className="recruit-six-btn-label">{none ? '✓ 준비물 필요 없어요' : '준비물 필요 없어요'}</span>
                      </button>
                    </>
                  );
                })()
              ) : null}
            </div>

            {step < 6 ? (
              <HelpPress
                className="recruit-next"
                label="다음"
                disabled={(step === 2 && !dateOk) || (step === 3 && !timeOk)}
                onActivate={() => {
                  // 직접 쓰기로 비워 둔 할 일·장소는 넘어가지 않는다
                  if (step === 1 && !requireFilled('task')) return;
                  if (step === 4 && !requireFilled('place')) return;
                  goNext();
                }}
              />
            ) : (
              <HelpPress
                className="recruit-next"
                label="입력 마치기"
                onActivate={async () => {
                  try {
                    if (await guardDuplicate()) return;
                    goToScreen('E-04');
                  } catch (err) {
                    if (isSessionEnded(err)) return;
                    if (needsIdentity(err)) reopenIdentity(screen);
                    else setError(err?.sentences?.[0] || '모집 내역을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
                  }
                }}
              />
            )}
          </section>
        ) : null}

        {step === 'confirm' ? (
          // 모집 확인 (11/09 · Figma 3121:24073 「할 일과 날짜 크게」)
          //  · 진한 카드 888×498: 할 일 106 · 날짜 73(라임) · 시간 52 · 구분선 · 「N명 모집」 55
          //  · 아래 줄 2개(장소·준비물) 888×92 · 안내 한 줄 · [다시 고치기] [모집 시작] 434×118
          // 긴 값은 글자를 줄여 한 줄에 넣는다 (어르신이 끝까지 읽을 수 있게 — 말줄임 대신)
          (() => {
            const filled = (key) => (filledKeys.includes(key) ? ' help-field--ai-filled' : '');
            const fit = (text, steps) => steps.find(([max]) => String(text || '').length <= max)?.[1] || steps[steps.length - 1][1];
            const timeLine = draftTimeText(draft);
            return (
              <section className="help-form recruit-form recruit-confirm2" data-geometry-lock>
                <div className="recruit-confirm2-card">
                  <AccessibleText className={`recruit-confirm2-task is-${fit(draft.task, [[6, 'xl'], [10, 'l'], [99, 'm']])}${filled('task')}`}>{draft.task}</AccessibleText>
                  <AccessibleText className={`recruit-confirm2-date${filled('workDate')}`}>{dateWithWeekday(draft.workDate)}</AccessibleText>
                  <AccessibleText className={`recruit-confirm2-time${timeLine.length > 14 ? ' is-long' : ''}${filled('startTime')}`}>{timeLine}</AccessibleText>
                  <span className="recruit-confirm2-line" aria-hidden="true" />
                  <AccessibleText className={`recruit-confirm2-count${filled('headcount')}`}>{`${draft.headcount}명 모집`}</AccessibleText>
                </div>
                {[['장소', draft.place, 'place', 'is-place'], ['준비물', draft.equipment, 'equipment', 'is-gear']].map(([name, value, key, cls]) => (
                  <div className={`recruit-confirm2-row ${cls}${filled(key)}`} key={key}>
                    <AccessibleText as="span" className="recruit-confirm2-row-name">{name}</AccessibleText>
                    <AccessibleText as="span" className={`recruit-confirm2-row-value is-${fit(value, [[12, 'l'], [99, 'm']])}`}>{value}</AccessibleText>
                  </div>
                ))}
                {error
                  ? <AccessibleText className="recruit-confirm2-note is-error">{error}</AccessibleText>
                  : <AccessibleText className="recruit-confirm2-note">모집을 시작하면 ‘모집 중’으로 표시돼요.</AccessibleText>}
                <div className="recruit-confirm2-actions">
                  <HelpPress className="recruit-next is-light" label="다시 고치기" onActivate={() => goToScreen('E-02')} />
                  <HelpPress className="recruit-next" label="모집 시작" disabled={saving} onActivate={submit} />
                </div>
              </section>
            );
          })()
        ) : null}

        {step === 'done' ? (
          // 11/09 완료 시안 — 둥근 체크 156 · 제목 · 할 일 · 날짜/시간/장소 3줄 · 상태 알약 · 버튼 2개
          <section ref={doneRef} className={`help-form recruit-form recruit-done${doneTight ? ' is-tight' : ''}`} data-geometry-lock>
            {/* 글이 길어 줄이 늘면 늘어난 높이만큼 체크가 작아져서, 상태 알약·버튼 자리는 그대로다 */}
            <img
              className="recruit-done-icon"
              src={doneRoundCheck}
              alt=""
              style={{ width: doneIcon, height: doneIcon }}
            />
            <AccessibleText className="recruit-done-title">품앗이 모집을 시작했어요</AccessibleText>
            <AccessibleText className="recruit-done-task">{serverRecruit?.task || draft.task}</AccessibleText>
            <AccessibleText className="recruit-done-when">{doneLines}</AccessibleText>
            <span className="recruit-done-status">현재 상태  모집 중</span>
            <div className="recruit-confirm-actions">
              <HelpPress className="recruit-next" label="내역 확인" onActivate={() => goToScreen('E-10')} />
              {/* 모집을 마치면 세션은 두고 품앗이 홈으로 돌아간다. */}
              {/* 11/09: 세션은 끝내지 않고 품앗이 첫 화면으로 간다 — 「이용 종료」라고 하면 어르신이 끝난 줄 알고 자리를 뜰 수 있어 글자를 바꿈 */}
              <HelpPress className="recruit-next" label="품앗이 처음으로" onActivate={() => goToScreen('E-01')} />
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
