import { useMemo, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { createHelpRequest } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { dateWithWeekday, isoPlus, slotLabel } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_DRAFT_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpCalendar from './HelpCalendar';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import { HelpBoard } from './HelpHomeScreen';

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

function nextOption(options, current) {
  const index = options.indexOf(current);
  return options[(index + 1) % options.length];
}

function OptionRow({ label, value, onActivate }) {
  const Tag = onActivate ? 'button' : 'div';
  return (
    <Tag type={onActivate ? 'button' : undefined} className="help-option" onClick={onActivate}>
      <span className="help-option-chip">{label}</span>
      <AccessibleText as="span" className="help-option-value">{value}</AccessibleText>
      <span className="help-option-radio" aria-hidden="true" />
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
  const [saving, setSaving] = useState(false);
  // setState 는 비동기라 연타가 saving 보다 먼저 들어온다. 본인 확인과 같이 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const [error, setError] = useState('');

  const update = (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    saveDraft(next);
    setError('');
  };

  const screen = step === 1 ? 'E-02' : step === 2 ? 'E-03' : step === 'confirm' ? 'E-04' : 'E-05';
  const label = step === 1 ? '모집 신청 1' : step === 2 ? '모집 신청 2' : step === 'confirm' ? '모집 최종 확인' : '모집 완료';
  const popup = step === 'confirm' || step === 'done';

  const submit = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      await ensureSession();
      const created = await createHelpRequest({
        task: draft.task,
        taskType: 'ETC',
        workDate: draft.workDate,
        timeSlot: draft.timeSlot,
        place: draft.place,
        headcount: draft.headcount,
        equipment: draft.equipment,
      });
      if (created?.help_request_id) {
        let ids = [];
        try {
          ids = JSON.parse(window.sessionStorage.getItem(HELP_CREATED_KEY) || '[]');
        } catch {
          ids = [];
        }
        window.sessionStorage.setItem(
          HELP_CREATED_KEY,
          JSON.stringify([...(Array.isArray(ids) ? ids : []), created.help_request_id]),
        );
      }
      goToScreen('E-05');
    } catch (err) {
      isSubmittingRef.current = false;
      setSaving(false);
      setError(err?.sentences?.[0] || '모집을 올리지 못했어요. 본인 확인 뒤 다시 해 주세요.');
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
      <div className={`help-screen${popup ? ' is-covered' : ''}`}>
        {popup ? <HelpBoard /> : null}

        {step === 1 ? (
          <>
            <section className="help-form">
              <div className="help-form-head">
                <AccessibleText className="help-form-title">품앗이 모집 신청</AccessibleText>
                <span className="notice-badge">1 / 2</span>
              </div>
              <AccessibleText className="help-form-guide">어떤 도움을, 언제 받을지 먼저 알려주세요</AccessibleText>
              <OptionRow label="할 일" value={draft.task} onActivate={() => update({ task: nextOption(TASKS, draft.task) })} />
              <OptionRow label="날짜" value={dateWithWeekday(draft.workDate)} />
              <OptionRow
                label="시간"
                value={slotLabel(draft.timeSlot)}
                onActivate={() => update({
                  timeSlot: nextOption(TIMES.map((item) => item.code), draft.timeSlot),
                })}
              />
              <div className="help-form-actions">
                <HelpPress className="notice-ghost" label="취소" onActivate={() => goToScreen('E-01')} />
                <HelpPress className="notice-primary" label="다음" onActivate={() => goToScreen('E-03')} />
              </div>
            </section>
            <HelpCalendar selectedDate={draft.workDate} onSelectDate={(workDate) => update({ workDate })} />
          </>
        ) : null}

        {step === 2 ? (
          <>
            <section className="help-form">
              <div className="help-form-head">
                <AccessibleText className="help-form-title">품앗이 모집 신청</AccessibleText>
                <span className="notice-badge">2 / 2</span>
              </div>
              <AccessibleText className="help-form-guide">장소와 필요한 인원을 확인해주세요</AccessibleText>
              <OptionRow label="장소" value={draft.place} onActivate={() => update({ place: nextOption(PLACES, draft.place) })} />
              <OptionRow
                label="인원"
                value={`${draft.headcount}명`}
                onActivate={() => update({ headcount: nextOption(COUNTS, draft.headcount) })}
              />
              <OptionRow label="준비물" value={draft.equipment} onActivate={() => update({ equipment: nextOption(GEAR, draft.equipment) })} />
              <div className="help-form-actions">
                <HelpPress className="notice-ghost" label="이전" onActivate={() => goToScreen('E-02')} />
                <HelpPress className="notice-primary" label="신청 확인" onActivate={() => goToScreen('E-04')} />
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
                  <div className="notice-field" key={name}>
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

        {step === 'done' ? (
          <div className="help-scrim">
            <div className="help-popup help-popup--center" data-geometry-lock>
              <IconCheck />
              <AccessibleText className="help-modal-title">품앗이 모집을 시작했습니다</AccessibleText>
              <AccessibleText className="help-modal-note">
                {dateWithWeekday(draft.workDate)} {slotLabel(draft.timeSlot)} · {draft.place}
              </AccessibleText>
              <span className="help-status">현재 상태 모집 중</span>
              <div className="help-modal-actions">
                <HelpPress className="notice-ghost" label="내역 확인" onActivate={() => goToScreen('E-10')} />
                <HelpPress className="notice-primary" label="이용 종료" onActivate={() => goToScreen('F-03')} />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </NoticeShell>
  );
}
