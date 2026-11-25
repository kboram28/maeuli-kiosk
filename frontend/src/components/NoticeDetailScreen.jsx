import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { addNoticeInterest, getMyApplications, getNotice, removeNoticeInterest } from '../api/kiosk';
import { isMember, isSessionEnded, needsIdentity, openIdentityHere } from '../guestAccess';
import {
  NOTICE_ID_KEY,
  NOTICE_QUESTION_KEY,
  NOTICE_VERSION_KEY,
} from '../kioskSession';
import { getScreenFromUrl, goBack, goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { NEWS_SAVED, on } from '../kiosk/events'; // 11/25 말로 저장·저장 빼기 → 버튼 글자 맞추기
import HelpPress from './HelpPress';
import IconButton from './IconButton';
import NoticeChangedPopup, { NoticeAlert } from './NoticeChangedPopup';
// RUN052 상세 머리 심볼(문서·돋보기 154) · 버튼 아이콘 56
import iconOriginal from '../assets/photo/icon-open-original.svg';
import iconBookmark from '../assets/photo/icon-bookmark.svg';
import NoticeShell from './NoticeShell';
import PagedText from './PagedText';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서
import { deadlineLine, noticeDetailFields } from '../kiosk/detailText';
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
  // 처음에는 언제·어디 항목. 「요약 보기」를 누르면 쉬운 말로 바꾼다.
  const [showSummary, setShowSummary] = useState(false);
  // 「소식 저장」 — 11/25 서버 저장 API(POST /api/notices/{id}/interest)로 저장한다. 회원만 쓸 수 있다.
  // 왜(11/25): 예전에는 API 없이 글자만 「저장했어요」로 바꿔서, 비회원이 눌러도 저장된 것처럼 보였다.
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  // 저장 연타 잠금. [새 내용 보기] 잠금(isSubmittingRef)과 따로 둔다.
  const saveLockRef = useRef(false);
  const [failed, setFailed] = useState(false);
  const [changedOpen, setChangedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // setState 보다 먼저 연타가 들어온다. 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const loadRef = useRef(null);
  // 공지 본문은 버튼으로만 읽는다. 불러오기 실패 문장만 소리로 읽는다.
  useSpokenLines(failed && mode !== 'relay', ['공지를 불러오지 못했어요. 목록에서 다시 골라 주세요.']);
  useSpokenLines(saveError, ['저장하지 못했어요. 다시 눌러 주세요.']);
  const stored = readStoredQuestion();

  // 왜(11/25 AI 654d671): 말로 「저장해 줘」(SAVE_NEWS)·「저장 취소해 줘」(UNSAVE_NEWS).
  //   AI 는 안내 말만 하고 서버 저장은 하지 않는다(654d671 TODO 「저장 API 연결 전: 안내만」).
  //   그래서 화면이 버튼과 같은 API 로 실제 저장·삭제하고, 성공하면 버튼 글자를 맞춘다.
  //   두 API 는 BE 에서 두 번 불러도 같은 결과라, 나중에 AI 가 직접 불러도 겹쳐서 문제 되지 않는다.
  useEffect(() => {
    let alive = true;
    const off = on(NEWS_SAVED, async (event) => {
      const want = event.detail?.saved; // true = 저장, false = 저장 취소
      if (typeof want !== 'boolean') return;
      const noticeId = window.sessionStorage.getItem(NOTICE_ID_KEY);
      if (!noticeId || saveLockRef.current) return; // 버튼을 누르는 중이면 그쪽에 맡긴다
      saveLockRef.current = true;
      setSaveError(false);
      try {
        const res = want ? await addNoticeInterest(noticeId) : await removeNoticeInterest(noticeId);
        if (!alive) return;
        if (res?.interested !== want) throw new Error('NOTICE_VOICE_SAVE_FAILED');
        setSaved(want); // 저장 → 「저장했어요」, 저장 취소 → 「소식 저장」
      } catch (err) {
        if (!alive) return;
        if (needsIdentity(err)) { openIdentityHere(); return; } // 회원 확인이 풀렸으면 버튼처럼 다시 로그인
        if (isSessionEnded(err)) return;
        if (want) setSaveError(true); // 저장 실패는 버튼 실패와 같은 문구
        else console.warn('[소식 저장] 말로 한 저장 취소 실패', err); // 취소 실패는 글자를 그대로 둔다(아직 저장된 상태)
      } finally {
        saveLockRef.current = false;
      }
    });
    return () => { alive = false; off(); };
  }, []);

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
    // 회원이면 이미 저장한 공지인지 확인해 버튼을 「저장했어요」로 둔다. 못 읽어도 「소식 저장」 그대로.
    if (mode === 'detail' && isMember()) {
      ensureSession()
        .then(() => getMyApplications())
        .then((data) => {
          if (!alive) return;
          const rows = Array.isArray(data?.notice) ? data.notice : [];
          if (rows.some((row) => String(row?.item_id) === String(noticeId))) setSaved(true);
        })
        .catch(() => {});
    }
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

  // [소식 저장] — 비회원은 「로그인 후 이용」 안내를 읽고 로그인 화면으로 보낸다.
  // 로그인을 마치면 openIdentityHere 가 적어 둔 이 화면(C-02)으로 돌아온다. 취소하면 이 화면으로 돌아온다.
  const saveInterest = async () => {
    if (saved || saveLockRef.current) return;
    saveLockRef.current = true;
    setSaveError(false);
    try {
      if (!isMember()) {
        await announce(['소식 저장은 로그인 후에 이용할 수 있어요.', '로그인 화면으로 갈게요.'], { listenAfter: false });
        // 안내를 읽는 사이 다른 화면으로 갔으면 끌고 가지 않는다.
        if (getScreenFromUrl() === 'C-02') openIdentityHere();
        return;
      }
      const noticeId = window.sessionStorage.getItem(NOTICE_ID_KEY);
      const res = await addNoticeInterest(noticeId);
      if (res?.interested !== true) throw new Error('NOTICE_SAVE_FAILED');
      setSaved(true);
      announce(['저장했어요. 내 정보의 저장한 소식에서 다시 볼 수 있어요.'], { caption: false, listenAfter: false });
    } catch (err) {
      // 회원 표시는 있는데 서버가 본인 확인이 안 됐다고 하면(시간 지남 등) 다시 로그인으로.
      if (needsIdentity(err)) {
        openIdentityHere();
        return;
      }
      if (isSessionEnded(err)) return;
      setSaveError(true);
    } finally {
      saveLockRef.current = false;
    }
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
  const due = deadlineLine(fields.application_deadline);
  // 배지는 작성 주체(origin). 주제 분류 LOCAL(지역별 소식)은 이장님 공지가 아니다.
  const groupLabel = isVillageNotice(notice) ? '이장 공지' : '지자체 공지';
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
      tone="sheet"
      overlay={(
        <>
          <NoticeChangedPopup open={changedOpen && mode === 'detail'} busy={busy} onList={onList} onReload={onReload} />
          {/* RUN060 P-06 게시가 끝난 공지 */}
          {unavailable ? (
            <NoticeAlert
              title="지금은 볼 수 없는 공지예요"
              lines={['게시가 끝났거나 중단된 공지예요.', '다른 공지를 보여드릴게요.']}
              actions={[{ label: '공지 목록 보기', onActivate: () => goToScreen('C-01') }]}
            />
          ) : null}
        </>
      )}
    >
      {failed && mode !== 'relay' ? (
        <AccessibleText className="notice-empty">공지를 불러오지 못했어요. 목록에서 다시 골라 주세요.</AccessibleText>
      ) : null}

      {/* RUN063 이장님께 전달 */}
      {mode === 'relay' ? (
        <section className="nt-card nt-card--qa">
          <AccessibleText className="nt-title">이장님께 전해 둘게요</AccessibleText>
          <AccessibleText className="nt-strong">전달 예정</AccessibleText>
          <AccessibleText className="nt-text">{'확인한 뒤에 알려 드립니다.\n공지에 없는 내용은 지어내지 않아요.'}</AccessibleText>
          <AccessibleText className="nt-label">질문</AccessibleText>
          <AccessibleText className="nt-text">{stored?.label || '물어본 내용'}</AccessibleText>
          <TextButton className="nt-btn" label="확인" onActivate={() => goToScreen('C-01')} />
        </section>
      ) : null}

      {/* RUN061 찾은 답 */}
      {mode === 'answer' && notice ? (
        <section className="nt-card nt-card--qa">
          <AccessibleText className="nt-title">찾은 답</AccessibleText>
          <AccessibleText className="nt-label">질문</AccessibleText>
          <AccessibleText className="nt-text">{stored?.label || '질문'}</AccessibleText>
          <AccessibleText className="nt-label">답</AccessibleText>
          <AccessibleText className="nt-text">{stored?.sentences?.join('\n') || '안내한 내용을 확인해 주세요.'}</AccessibleText>
          <TextButton className="nt-btn" label="공지 목록" onActivate={() => { if (!goBack()) goToScreen('C-01'); }} />
        </section>
      ) : null}

      {/* RUN062 안내 없음 */}
      {mode === 'no_answer' && notice ? (
        <section className="nt-card nt-card--qa">
          <AccessibleText className="nt-title">안내 없음</AccessibleText>
          <AccessibleText className="nt-label">질문</AccessibleText>
          <AccessibleText className="nt-text">{stored?.label || '질문'}</AccessibleText>
          <AccessibleText className="nt-label">안내</AccessibleText>
          <AccessibleText className="nt-text">{stored?.sentences?.join('\n') || '그 내용은 공지에 안 적혀 있어요.'}</AccessibleText>
          <TextButton className="nt-btn" label="관리자에게 물어보기" onActivate={() => goToScreen('C-05')} />
          <TextButton className="nt-btn" label="공지 목록" onActivate={() => { if (!goBack()) goToScreen('C-01'); }} />
        </section>
      ) : null}

      {/* RUN052 공지 자세히 보기 — 흰 카드 64,520 · 952×1081 · 안쪽 32/40 · 사이 20 */}
      {mode === 'detail' && notice ? (
        <section className="nt-card nt-card--detail">
          <AccessibleText className="nt-title">{notice.title}</AccessibleText>
          {due ? <AccessibleText className="nt-deadline">{due}</AccessibleText> : null}
          <AccessibleText className="nt-kicker">{groupLabel}</AccessibleText>
          {showSummary ? (
            <>
              <AccessibleText className="nt-label">내용 요약</AccessibleText>
              <PagedText text={notice.easy_description || '안내 없음'} />
            </>
          ) : (
            <dl className="nt-fields">
              {noticeDetailFields(fields, when).map((row) => (
                <div className="nt-field" key={row.label}>
                  <dt><AccessibleText as="span">{row.label}</AccessibleText></dt>
                  <dd><AccessibleText as="span">{row.value}</AccessibleText></dd>
                </div>
              ))}
            </dl>
          )}
          {/* 저장 실패 문구는 공지 기준 자리에 보여 준다(복지 상세 W-02와 같다) — 아래 버튼과 겹치지 않게 */}
          {saveError ? (
            <AccessibleText className="nt-text welfare-save-error">저장하지 못했어요. 다시 눌러 주세요.</AccessibleText>
          ) : asOf ? <AccessibleText className="nt-text">{`공지 기준  ${asOf}`}</AccessibleText> : null}
          <div className="nt-actions">
            <IconButton icon={iconOriginal} label={showSummary ? '요약 닫기' : '요약 보기'} onActivate={() => setShowSummary((open) => !open)} />
            <IconButton icon={iconBookmark} label={saved ? '저장했어요' : '소식 저장'} onActivate={saveInterest} />
          </div>
        </section>
      ) : null}

      {!notice && !failed && mode !== 'relay' ? (
        <AccessibleText className="notice-empty">잠시만요…</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
