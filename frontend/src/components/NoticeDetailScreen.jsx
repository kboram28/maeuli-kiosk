import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { getNotice } from '../api/kiosk';
import {
  NOTICE_ID_KEY,
  NOTICE_QUESTION_KEY,
  NOTICE_VERSION_KEY,
} from '../kioskSession';
import { goBack, goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import NoticeChangedPopup from './NoticeChangedPopup';
import NoticeShell from './NoticeShell';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서
import { isVillageNotice } from '../kiosk/notice/noticeOrigin';


function dateOnly(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

function weekdayFromIso(isoDate) {
  const iso = dateOnly(isoDate);
  if (!iso) return '';
  const day = new Date(`${iso}T00:00:00+09:00`).getDay();
  return ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][day];
}

function toKoreanDate(isoDate) {
  if (!isoDate || isoDate === 'not_stated') return '';
  const iso = dateOnly(isoDate);
  if (!iso) return '';
  const [, m, d] = iso.split('-');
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
  const [unavailable, setUnavailable] = useState(false); // 410 은 목록 위 안내(P-06)
  const [showOriginal, setShowOriginal] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changedOpen, setChangedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // setState 보다 먼저 연타가 들어온다. 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const loadRef = useRef(null);
  // 공지 본문은 버튼으로만 읽는다. 불러오기 실패 문장만 소리로 읽는다.
  useSpokenLines(failed && mode !== 'relay', ['공지를 불러오지 못했어요. 목록에서 다시 골라 주세요.']);
  const stored = readStoredQuestion();

  useEffect(() => {
    const noticeId = window.sessionStorage.getItem(NOTICE_ID_KEY);
    const versionNo = window.sessionStorage.getItem(NOTICE_VERSION_KEY);
    if (!noticeId || !versionNo) {
      goToScreen('C-01');
      return undefined;
    }

    let alive = true;
    // 처음 불러오기와 [새 내용 보기]가 같은 함수를 쓴다.
    const load = (nextVersion) => ensureSession()
      .then(() => getNotice(noticeId, { versionNo: nextVersion }))
      .then((data) => {
        if (!alive) return null;
        setNotice(data);
        setFailed(false);
        setUnavailable(false);
        // 질문 답 화면은 이미 그 버전으로 답했다 — 상세 화면에서만 알린다.
        // changed 가 없으면 구버전 서버라 띄우지 않는다.
        if (mode === 'detail' && data?.changed === true) setChangedOpen(true);
        return data;
      })
      .catch((error) => {
        if (!alive) return null;
        setNotice(null);
        setChangedOpen(false);
        // 게시가 끝난 공지는 다시 불러오기 없이 목록으로 돌려보낸다.
        if (error instanceof ApiError && error.code === 'NOTICE_UNAVAILABLE') {
          setUnavailable(true);
          setFailed(false);
        } else {
          setUnavailable(false);
          setFailed(true);
        }
        return null;
      });
    loadRef.current = load;
    load(versionNo);
    return () => {
      alive = false;
      loadRef.current = null;
    };
  }, [mode]);

  const onReload = async () => {
    if (isSubmittingRef.current) return;
    const latest = notice?.latest_version_no;
    if (typeof latest !== 'number' || !Number.isFinite(latest)) {
      setChangedOpen(false);
      setNotice(null);
      setFailed(true);
      return;
    }
    isSubmittingRef.current = true;
    setBusy(true);
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(latest));
    const data = await loadRef.current?.(latest);
    isSubmittingRef.current = false;
    setBusy(false);
    if (data) setChangedOpen(false);
  };

  const onList = () => {
    if (isSubmittingRef.current) return;
    setChangedOpen(false);
    // 뒤로 가면 같은 옛 공지로 돌아올 수 있어 목록(C-01)으로 간다.
    goToScreen('C-01');
  };

  const fields = notice?.fields ?? {};
  const when = dateWithWeekday(fields.event_date);
  const asOf = dateWithWeekday(notice?.as_of);
  // 배지는 작성 주체(origin). 주제 분류 LOCAL(지역별 소식)은 이장님 공지가 아니다.
  const groupLabel = isVillageNotice(notice) ? '마을 이장 공지' : '지자체 공지';
  const screen = mode === 'detail' ? 'C-02' : mode === 'answer' ? 'C-03' : mode === 'no_answer' ? 'C-04' : 'C-05';

  const heading = mode === 'relay'
    ? '이장님께 전달'
    : mode === 'detail'
      ? '공지 자세히 보기'
      : '공지 질문';
  const guide = mode === 'relay'
    ? '마을의 소식을 확인해요.'
    : mode === 'detail'
      ? '우리 지역의 소식을 확인해요.'
      : (notice?.title || '공지에서 답을 찾아 드려요.');

  return (
    <NoticeShell
      screen={screen}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title={heading}
      guide={guide}
      tone="paper"
      overlay={<NoticeChangedPopup open={changedOpen && mode === 'detail'} busy={busy} onList={onList} onReload={onReload} />}
    >
      {unavailable ? (
        <div className="notice-state">
          <AccessibleText className="notice-state-title">지금은 볼 수 없는 공지예요</AccessibleText>
          <AccessibleText className="notice-state-body">게시가 끝났거나 중단된 공지예요. 다른 공지를 보여드릴게요.</AccessibleText>
          <HelpPress className="notice-primary" label="공지 목록 보기" onActivate={() => goToScreen('C-01')} />
        </div>
      ) : null}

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
            <TextButton className="notice-ghost" label="공지 목록" onActivate={() => { if (!goBack()) goToScreen('C-01'); }} />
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
            <TextButton className="notice-ghost" label="공지 목록" onActivate={() => { if (!goBack()) goToScreen('C-01'); }} />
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
            <AccessibleText className="notice-note-label">내용요약</AccessibleText>
            <AccessibleText className="notice-note">{notice.easy_description || notice.original_text}</AccessibleText>
          </section>

          {asOf ? (
            <AccessibleText className="notice-asof">공지 기준 {asOf}</AccessibleText>
          ) : null}
          {showOriginal && notice.original_text ? (
            <AccessibleText className="notice-note">{notice.original_text}</AccessibleText>
          ) : null}
          <div className="photo-notice-actions">
            <HelpPress className="notice-ghost" label="원문 보기" onActivate={() => setShowOriginal((open) => !open)} />
          </div>
        </div>
      ) : null}

      {!notice && !failed && mode !== 'relay' ? (
        <AccessibleText className="notice-empty">잠시만요…</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
