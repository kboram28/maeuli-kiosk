import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { askNotice, getNotice } from '../api/kiosk';
import {
  NOTICE_ID_KEY,
  NOTICE_QUESTION_KEY,
  NOTICE_VERSION_KEY,
} from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import NoticeShell from './NoticeShell';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서


const QUICK_QUESTIONS = [
  { topic: 'preparation', label: '무엇을 가져가나요?' },
  { topic: 'when', label: '몇 시까지 가면 되나요?' },
];


function weekdayFromIso(isoDate) {
  if (!isoDate) return '';
  const day = new Date(`${isoDate}T00:00:00+09:00`).getDay();
  return ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][day];
}

function toKoreanDate(isoDate) {
  if (!isoDate || isoDate === 'not_stated') return '';
  const [, m, d] = String(isoDate).split('-');
  if (!m || !d) return isoDate;
  return `${Number(m)}월 ${Number(d)}일`;
}

function dateWithWeekday(isoDate) {
  const date = toKoreanDate(isoDate);
  const weekday = weekdayFromIso(isoDate);
  return [date, weekday].filter(Boolean).join(' ');
}

function fieldText(value) {
  if (!value || value === 'not_stated') return '안내 없음';
  return value;
}

function ChipButton({ label, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`notice-chip${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

function TextButton({ className, label, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`${className}${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

function readStoredQuestion() {
  try {
    return JSON.parse(window.sessionStorage.getItem(NOTICE_QUESTION_KEY) || 'null');
  } catch {
    return null;
  }
}

export default function NoticeDetailScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [notice, setNotice] = useState(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const stored = readStoredQuestion();

  useEffect(() => {
    const noticeId = window.sessionStorage.getItem(NOTICE_ID_KEY);
    const versionNo = window.sessionStorage.getItem(NOTICE_VERSION_KEY);
    if (!noticeId || !versionNo) {
      goToScreen('C-01');
      return undefined;
    }

    let alive = true;
    ensureSession()
      .then(() => getNotice(noticeId, { versionNo }))
      .then((data) => {
        if (!alive) return;
        setNotice(data);
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, []);

  const ask = async (question) => {
    if (asking) return;
    const noticeId = window.sessionStorage.getItem(NOTICE_ID_KEY);
    const versionNo = window.sessionStorage.getItem(NOTICE_VERSION_KEY);
    if (!noticeId || !versionNo) {
      goToScreen('C-01');
      return;
    }

    setAsking(true);
    try {
      await ensureSession();
      const res = await askNotice(noticeId, { versionNo, topic: question.topic });
      window.sessionStorage.setItem(NOTICE_QUESTION_KEY, JSON.stringify({
        label: question.label,
        result_type: res?.result_type,
        sentences: res?.answer_sentences ?? [],
      }));
      goToScreen(res?.result_type === 'answered' ? 'C-03' : 'C-04');
    } catch {
      window.sessionStorage.setItem(NOTICE_QUESTION_KEY, JSON.stringify({
        label: question.label,
        result_type: 'no_answer',
        sentences: ['그 내용은 공지에 안 적혀 있어요.'],
      }));
      goToScreen('C-04');
    } finally {
      setAsking(false);
    }
  };

  const fields = notice?.fields ?? {};
  const when = dateWithWeekday(fields.event_date);
  const asOf = dateWithWeekday(notice?.as_of);
  const groupLabel = notice?.category?.code === 'LOCAL' ? '마을이장 공지' : '지자체 공지';
  const screen = mode === 'detail' ? 'C-02' : mode === 'answer' ? 'C-03' : mode === 'no_answer' ? 'C-04' : 'C-05';
  const label = mode === 'detail' ? '공지 상세' : mode === 'answer' ? '공지 답변' : mode === 'no_answer' ? '공지 안내 없음' : '이장님께 전달';

  return (
    <NoticeShell
      screen={screen}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={label}
      captions={[
        notice?.easy_description || notice?.title
          ? { role: 'ai', text: notice.easy_description || notice.title }
          : { role: 'ai', text: '공지 내용을 확인해 주세요.' },
        stored?.label ? { role: 'user', text: stored.label } : null,
        stored?.sentences?.length ? { role: 'ai', text: stored.sentences.join(' ') } : null,
      ].filter(Boolean)}
    >
      {failed && mode !== 'relay' ? (
        <AccessibleText className="notice-empty">공지를 불러오지 못했어요. 목록에서 다시 골라 주세요.</AccessibleText>
      ) : null}

      {mode === 'relay' ? (
        <div className="notice-detail notice-result">
          <div className="notice-detail-head">
            <AccessibleText className="notice-detail-title">이장님께 전해 둘게요</AccessibleText>
            <span className="notice-badge notice-badge--relay">전달 예정</span>
          </div>
          <section className="notice-note-box">
            <AccessibleText className="notice-note-label">안내</AccessibleText>
            <AccessibleText className="notice-note">확인한 뒤에 알려 드립니다. 공지에 없는 내용은 지어내지 않아요.</AccessibleText>
          </section>
          <dl className="notice-fields">
            <div className="notice-field">
              <dt><AccessibleText as="span">질문</AccessibleText></dt>
              <dd><AccessibleText as="span">{stored?.label || '물어본 내용'}</AccessibleText></dd>
            </div>
          </dl>
          <div className="notice-result-actions notice-result-actions--single">
            <TextButton className="notice-primary" label="확인" onActivate={() => goToScreen('C-01')} />
          </div>
        </div>
      ) : null}

      {mode === 'answer' && notice ? (
        <div className="notice-detail notice-result">
          <div className="notice-detail-head">
            <AccessibleText className="notice-detail-title">{notice.title}</AccessibleText>
            <span className="notice-badge notice-badge--done">찾은 답</span>
          </div>
          <dl className="notice-fields">
            <div className="notice-field">
              <dt><AccessibleText as="span">질문</AccessibleText></dt>
              <dd><AccessibleText as="span">{stored?.label || '질문'}</AccessibleText></dd>
            </div>
          </dl>
          <section className="notice-note-box">
            <AccessibleText className="notice-note-label">답</AccessibleText>
            <AccessibleText className="notice-note">{stored?.sentences?.join(' ') || '안내한 내용을 확인해 주세요.'}</AccessibleText>
          </section>
          <div className="notice-result-actions notice-result-actions--single">
            <TextButton className="notice-ghost" label="공지 목록" onActivate={() => goToScreen('C-01')} />
          </div>
        </div>
      ) : null}

      {mode === 'no_answer' && notice ? (
        <div className="notice-detail notice-result">
          <div className="notice-detail-head">
            <AccessibleText className="notice-detail-title">{notice.title}</AccessibleText>
            <span className="notice-badge notice-badge--warn">안내 없음</span>
          </div>
          <dl className="notice-fields">
            <div className="notice-field">
              <dt><AccessibleText as="span">질문</AccessibleText></dt>
              <dd><AccessibleText as="span">{stored?.label || '질문'}</AccessibleText></dd>
            </div>
          </dl>
          <section className="notice-note-box notice-note-box--warn">
            <AccessibleText className="notice-note-label">안내</AccessibleText>
            <AccessibleText className="notice-note">{stored?.sentences?.join(' ') || '그 내용은 공지에 안 적혀 있어요.'}</AccessibleText>
          </section>
          <div className="notice-result-actions">
            <TextButton className="notice-secondary" label="관리자에게 물어봐" onActivate={() => goToScreen('C-05')} />
            <TextButton className="notice-ghost" label="공지 목록" onActivate={() => goToScreen('C-01')} />
          </div>
        </div>
      ) : null}

      {mode === 'detail' && notice ? (
        <div className="notice-detail">
          <div className="notice-detail-head">
            <AccessibleText className="notice-detail-title">{notice.title}</AccessibleText>
            <span className="notice-badge">{groupLabel}</span>
          </div>

          <dl className="notice-fields">
            <div className="notice-field">
              <dt><AccessibleText as="span">언제</AccessibleText></dt>
              <dd><AccessibleText as="span">{fieldText(when)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">어디</AccessibleText></dt>
              <dd><AccessibleText as="span">{fieldText(fields.event_place)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">대상</AccessibleText></dt>
              <dd><AccessibleText as="span">{fieldText(fields.target_conditions)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">준비</AccessibleText></dt>
              <dd><AccessibleText as="span">{fieldText(fields.preparation)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">신청</AccessibleText></dt>
              <dd><AccessibleText as="span">{fieldText(fields.how_to_apply)}</AccessibleText></dd>
            </div>
          </dl>

          <section className="notice-note-box">
            <AccessibleText className="notice-note-label">준비사항</AccessibleText>
            <AccessibleText className="notice-note">{notice.easy_description || notice.original_text}</AccessibleText>
          </section>

          <AccessibleText className="notice-section-label">소리로 확인</AccessibleText>
          <div className="notice-audio">
            <TextButton className="notice-ghost" label="읽어주기" onActivate={() => {}} />
            <TextButton className="notice-ghost" label="잠깐 멈춤" onActivate={() => {}} />
            <TextButton className="notice-ghost" label="다시 듣기" onActivate={() => {}} />
          </div>

          <AccessibleText className="notice-section-label">빠른 질문</AccessibleText>
          <div className="notice-chips">
            {QUICK_QUESTIONS.map((question) => (
              <ChipButton
                key={question.topic}
                label={question.label}
                onActivate={() => ask(question)}
              />
            ))}
          </div>

          {asOf ? (
            <AccessibleText className="notice-asof">공지 기준 {asOf}</AccessibleText>
          ) : null}
        </div>
      ) : null}

      {!notice && !failed && mode !== 'relay' ? (
        <AccessibleText className="notice-empty">잠시만요…</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
