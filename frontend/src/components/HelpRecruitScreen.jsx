import { useMemo, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { createHelpRequest } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { dateWithWeekday, isoPlus, slotLabel } from '../helpFormat';
import { HELP_DRAFT_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpCalendar from './HelpCalendar';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';

const TASKS = ['마을회관 주변 제초', '고추 따기', '짐 나르기', '벼 말리기'];
const PLACES = ['마을회관 앞', '마을회관 앞 밭', '느티나무 옆 창고', '경로당'];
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

function FieldChips({ label, options, value, onChange }) {
  return (
    <div className="help-field">
      <AccessibleText className="help-field-label">{label}</AccessibleText>
      <div className="help-chips">
        {options.map((option) => {
          const selected = value === option;
          return (
            <HelpPress
              key={option}
              className={`help-choice${selected ? ' is-selected' : ''}`}
              label={option}
              onActivate={() => onChange(option)}
            />
          );
        })}
      </div>
    </div>
  );
}

function OverlayCard({ title, note, children, actions }) {
  return (
    <div className="help-overlay">
      <div className="help-modal" data-geometry-lock>
        <AccessibleText className="help-modal-title">{title}</AccessibleText>
        {note ? <AccessibleText className="help-modal-note">{note}</AccessibleText> : null}
        {children}
        <div className="help-modal-actions">{actions}</div>
      </div>
    </div>
  );
}

export default function HelpRecruitScreen({ step, extraOverlay = null, fontSizeMode, onToggleFontSize }) {
  const [draft, setDraft] = useState(readDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const update = (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    saveDraft(next);
    setError('');
  };

  const screen = step === 1 ? 'E-02' : step === 2 ? 'E-03' : step === 'confirm' ? 'E-04' : 'E-05';
  const label = step === 1 ? '모집 신청 1' : step === 2 ? '모집 신청 2' : step === 'confirm' ? '모집 최종 확인' : '모집 완료';

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await ensureSession();
      await createHelpRequest({
        task: draft.task,
        taskType: 'ETC',
        workDate: draft.workDate,
        timeSlot: draft.timeSlot,
        place: draft.place,
        headcount: draft.headcount,
        equipment: draft.equipment,
      });
      goToScreen('E-05');
    } catch (err) {
      setError(err?.sentences?.[0] || '모집을 올리지 못했어요. 본인 확인 뒤 다시 해 주세요.');
    } finally {
      setSaving(false);
    }
  };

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
      {step === 1 || step === 2 ? (
        <>
          <AccessibleText className="help-section-title">모집 내용 입력</AccessibleText>
          {step === 1 ? (
            <>
              <FieldChips label="할 일" options={TASKS} value={draft.task} onChange={(task) => update({ task })} />
              <FieldChips label="시간" options={TIMES.map((item) => item.label)} value={slotLabel(draft.timeSlot)} onChange={(labelValue) => update({ timeSlot: TIMES.find((item) => item.label === labelValue)?.code })} />
              <FieldChips label="장소" options={PLACES} value={draft.place} onChange={(place) => update({ place })} />
              <HelpCalendar
                selectedDate={draft.workDate}
                onSelectDate={(workDate) => update({ workDate })}
              />
              <HelpPress className="notice-primary" label="다음" onActivate={() => goToScreen('E-03')} />
            </>
          ) : (
            <>
              <FieldChips label="모집" options={COUNTS.map((count) => `${count}명`)} value={`${draft.headcount}명`} onChange={(value) => update({ headcount: Number(value.replace('명', '')) })} />
              <FieldChips label="준비물" options={GEAR} value={draft.equipment} onChange={(equipment) => update({ equipment })} />
              <HelpPress className="notice-primary" label="확인" onActivate={() => goToScreen('E-04')} />
            </>
          )}
        </>
      ) : null}

      {step === 'confirm' ? (
        <OverlayCard
          title="모집 내용을 확인해주세요"
          note="잘못된 내용은 다시 고칠 수 있습니다"
          actions={(
            <>
              <HelpPress className="notice-ghost" label="고칠래요" onActivate={() => goToScreen('E-02')} />
              <HelpPress className="notice-primary" label="확인" disabled={saving} onActivate={submit} />
            </>
          )}
        >
          <dl className="notice-fields">
            {summary.map(([name, value]) => (
              <div className="notice-field" key={name}>
                <dt><AccessibleText as="span">{name}</AccessibleText></dt>
                <dd><AccessibleText as="span">{value}</AccessibleText></dd>
              </div>
            ))}
          </dl>
          <AccessibleText className="help-hint">바로 ‘모집 중’으로 표시됩니다</AccessibleText>
          {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
        </OverlayCard>
      ) : null}

      {step === 'done' ? (
        <OverlayCard
          title="모집이 올라갔어요"
          note="함께할 분이 신청하면 알려 드립니다"
          actions={<HelpPress className="notice-primary" label="확인" onActivate={() => goToScreen('E-01')} />}
        />
      ) : null}
    </NoticeShell>
  );
}
