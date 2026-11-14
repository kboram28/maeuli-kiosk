import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMyHelpRequest, reportHelpCompletion } from '../api/kiosk';
import { dateWithWeekday, helpTimeText, toKoreanDate } from '../helpFormat';
import { pageWindow } from '../kiosk/market/marketLine';
import {
  firstMissingPage,
  otherPageMissingNote,
  resultStatusText,
} from '../kiosk/help/resultStatus';
import { goToScreen } from '../screenFlow';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import { StatusPopup, TogetherHero } from './HelpTogetherScreen';
import SaveFailedPopup from './SaveFailedPopup';
import { readApplicants, sameReportSaved } from '../kiosk/help/reportSaved';

const PAGE_SIZE = 4;

/** 온 사람 수. 서버 수 → results[] → 옛 counted[] → 화면에서 고른 수. */
function attendedFromResponse(res, results) {
  if (typeof res?.attended_count === 'number') return res.attended_count;
  if (Array.isArray(res?.results) && res.results.length) {
    return res.results.filter((item) => item.attended).length;
  }
  if (Array.isArray(res?.counted)) return res.counted.length;
  return results.filter((item) => item.attended).length;
}

function reportedDayOf(detail, request) {
  return toKoreanDate(
    detail?.reported_at
    || detail?.completed_at
    || detail?.result_reported_at
    || request?.reported_at
    || request?.completed_at
    || request?.result_reported_at,
  );
}

// 11/13 큰글씨 (Figma ⑦ S-18-R·S-18-Rv·N17·Rs·Ra·N18·correct·N19·Rp): 내 품앗이 목록 대신 전체 화면으로 연다.
// onReload: [현재 상태 보기]·[내 품앗이로]처럼 목록을 다시 받아야 할 때
export default function HelpResultReport({ request, correcting, onClose, onSaved, onReload, fontSizeMode, onToggleFontSize }) {
  const [detail, setDetail] = useState(request);
  const [choices, setChoices] = useState({});
  const [original, setOriginal] = useState({});
  const [page, setPage] = useState(0);
  const [step, setStep] = useState('pick');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [missingAsk, setMissingAsk] = useState(false);
  const [attendedCount, setAttendedCount] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  // 알릴 수 없는 모집(OWNER_MISMATCH·NOT_A_PARTY) · 이미 처리됨(ALREADY_PROCESSED)은 안내 팝업으로 연다 (Figma S-18-Ra·S-18-Rp)
  const [blocked, setBlocked] = useState('');
  // S-18-Rs 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 다시 보낼 때 처음 보낸 results·mode 를 그대로 쓴다.
  const pendingRef = useRef(null);
  // setState 는 비동기라 연타가 busy 보다 먼저 들어온다. 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    getMyHelpRequest(request.help_request_id)
      .then((data) => {
        if (!alive || !data) return;
        setDetail(data);
        const next = {};
        readApplicants(data).forEach((item) => {
          if (item.attended !== null) next[item.applicationId] = item.attended;
        });
        if (Object.keys(next).length) {
          setChoices(next);
          setOriginal(next);
        }
      })
      .catch(() => {
        if (!alive) return;
        if (!readApplicants(request).length) setLoadFailed(true);
      });
    return () => { alive = false; };
  }, [request]);

  const people = readApplicants(detail).length ? readApplicants(detail) : readApplicants(request);
  const pageView = pageWindow(people, page, PAGE_SIZE);
  const visible = pageView.items;
  const remaining = people.filter((item) => choices[item.applicationId] === undefined).length;
  const ready = people.length > 0 && remaining === 0;
  const yesCount = people.filter((item) => choices[item.applicationId] === true).length;
  const noCount = people.filter((item) => choices[item.applicationId] === false).length;
  const changedCount = people.filter((item) => (
    original[item.applicationId] !== undefined
    && choices[item.applicationId] !== undefined
    && choices[item.applicationId] !== original[item.applicationId]
  )).length;
  const reportedDay = reportedDayOf(detail, request);
  // 왜: 알린 날짜가 응답에 없으면 예전 안내를 유지한다(보고용).
  const pickNote = correcting
    ? (reportedDay ? `${reportedDay}에 알린 결과예요 · 바꿀 줄만 누르세요` : '바꿀 줄만 눌러 주세요')
    : '오신 분과 못 오신 분을 골라 주세요';
  const pickTitle = correcting ? '품앗이 결과 고치기' : '품앗이 결과 알리기';
  const confirmTitle = correcting ? '이대로 고칠까요?' : '이대로 알릴까요?';
  const confirmSlot = helpTimeText(request);
  const confirmWhen = [toKoreanDate(request?.work_date), confirmSlot].filter(Boolean).join(' ');
  const confirmLine1 = [request?.task, confirmWhen].filter(Boolean).join(' · ');
  const confirmLine3 = correcting ? '고친 결과로 바뀌어요' : '알린 뒤 7일 안에는 고칠 수 있어요';
  // 왜: 읽어 주기는 줄 단위 요소와 같은 문장 순서를 쓴다.
  const confirmSpeak = [
    confirmLine1,
    `왔어요 ${yesCount}분 · 못 왔어요 ${noCount}분`,
    confirmLine3,
  ];
  const status = resultStatusText({
    highlightMissing,
    remaining,
    yesCount,
    noCount,
    correcting,
    changedCount,
    otherNote: otherPageMissingNote(people, choices, pageView.page, PAGE_SIZE),
  });

  useSpokenLines(step === 'pick' && !missingAsk, [pickTitle, pickNote]);
  useSpokenLines(step === 'confirm', [confirmTitle, ...confirmSpeak]);
  useSpokenLines(step === 'done', ['알려 주셔서 고마워요', `${attendedCount}분이 오셨어요`]);
  useSpokenLines(missingAsk, ['빠진 분이 있어요', '표시된 줄을 골라 주세요.']);
  useSpokenError(error);
  useSpokenLines(loadFailed, ['지원한 분을 불러오지 못했어요.']);
  useSpokenLines(blocked === 'processed', ['이미 처리된 일이에요', '완료된 내용은 다시 처리할 수 없어요.']);
  useSpokenLines(blocked === 'owner', ['알릴 수 없는 모집이에요', '직접 모집한 품앗이만 결과를 알릴 수 있어요.']);
  // 왜: 11/02 PM 확정: 결과 알리기도 저장 여부를 모를 때는 공용 팝업과 같은 제목·음성·버튼

  const choose = (applicationId, attended) => {
    setChoices((current) => ({ ...current, [applicationId]: attended }));
    setHighlightMissing(false);
    setError('');
  };

  // 왜: 다 안 골랐을 때도 [결과 알리기]를 눌러 빠진 분 팝업으로 보낸다(disabled={!ready} 제거).
  const askConfirm = () => {
    if (!ready) {
      setMissingAsk(true);
      setHighlightMissing(true);
      return;
    }
    setStep('confirm');
  };

  const confirmMissing = () => {
    setMissingAsk(false);
    const nextPage = firstMissingPage(people, choices, PAGE_SIZE);
    if (nextPage >= 0) setPage(nextPage);
    setHighlightMissing(true);
  };

  // 결과가 저장된 뒤의 처리. 처음 보내기와 [다시 보내기]가 같이 쓴다.
  const finishReport = (res, results) => {
    setAttendedCount(attendedFromResponse(res, results));
    setStep('done');
    onSaved?.({
      help_request_id: request.help_request_id,
      correctable_until: res?.correctable_until ?? null,
    });
  };

  // 저장 실패 팝업을 빼고 남은 기존 오류 처리.
  const showReportError = (err) => {
    const code = err?.code;
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (code === 'SESSION_INVALID') return;
    if (code === 'VALIDATION_FAILED') {
      setHighlightMissing(true);
      setMissingAsk(true);
      setError('');
    } else if (code === 'ALREADY_PROCESSED') {
      setBlocked('processed');
      setError('');
    } else if (code === 'OWNER_MISMATCH' || code === 'NOT_A_PARTY') {
      setBlocked('owner');
      setError('');
    } else {
      setError(err?.sentences?.[0] || '결과가 아직 전달되지 않았어요.');
    }
    setStep('pick');
  };

  // 왜: [나중에 하기]로 닫아 둔 결과 알리기는, 다시 보내기 전에 이미 저장됐는지 먼저 본다.
  const checkPendingFirst = async (pending) => {
    setSaveFail({ checking: true });
    try {
      const detail = await getMyHelpRequest(request.help_request_id);
      if (sameReportSaved(detail, pending.results)) {
        setSaveFail(null);
        pendingRef.current = null;
        finishReport(null, pending.results);
        return 'saved';
      }
      setSaveFail(null);
      pendingRef.current = null;
      return 'clear';
    } catch {
      setSaveFail({ checking: false });
      return 'unknown';
    }
  };

  const submit = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    if (pendingRef.current) {
      const first = await checkPendingFirst(pendingRef.current);
      if (first !== 'clear') {
        isSubmittingRef.current = false;
        setBusy(false);
        return;
      }
    }
    const results = people.map((item) => ({
      application_id: item.applicationId,
      attended: choices[item.applicationId],
    }));
    const mode = correcting ? 'correct' : 'report';
    try {
      const res = await reportHelpCompletion(request.help_request_id, { results, mode });
      finishReport(res, results);
    } catch (err) {
      if (isSaveUnknown(err)) {
        // 고른 참석 여부(choices)는 그대로 두고 팝업만 연다.
        pendingRef.current = { results, mode };
        setStep('pick');
        setSaveFail({ checking: false });
        return;
      }
      showReportError(err);
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  // 왜: 예전 [다시 보내기]는 조회 없이 먼저 보냈다. 이미 저장됐거나 계속 모르면 다시 보내지 않는다.
  const resend = async () => {
    const pending = pendingRef.current;
    if (isSubmittingRef.current || !pending) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setSaveFail({ checking: true });
    try {
      const out = await recheckSave({
        check: async () => (sameReportSaved(await getMyHelpRequest(request.help_request_id), pending.results) ? pending : null),
        resend: () => reportHelpCompletion(request.help_request_id, pending),
      });
      if (out.kind === 'unknown') {
        setSaveFail({ checking: false });
        return;
      }
      setSaveFail(null);
      pendingRef.current = null;
      if (out.kind === 'saved') finishReport(null, pending.results);
      else if (out.kind === 'sent') finishReport(out.res, pending.results);
      else showReportError(out.error);
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  // [나중에 하기]. 팝업만 닫고, 저장됐는지 모르는 결과는 남겨 둔다.
  const closeSaveFail = () => {
    setSaveFail(null);
  };

  const whenLine = [dateWithWeekday(String(request?.work_date || '').slice(0, 10)), helpTimeText(request)].filter(Boolean).join(' · ');
  const leave = () => (onReload || onClose)();

  // ── S-18-R_N18 결과 알림 완료 (⑥ S-17 완료와 같은 틀) ──
  if (step === 'done') {
    return (
      <NoticeShell
        screen="E-10"
        tone="together"
        title="결과 알림 완료"
        guide="알린 결과는 7일 안에 고칠 수 있어요."
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      >
        <section className="tg-card tg-card--done tg-big" data-geometry-lock>
          <svg className="tg-big-check" width="168" height="168" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#E4F33F" />
            <path d="m6.8 12.4 3.4 3.4 7-7.4" stroke="#064B57" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <AccessibleText className="tg-done-title">알려 주셔서 고마워요</AccessibleText>
          <TogetherHero
            item={request}
            showLeft={false}
            extra={<AccessibleText className="tg-big-hero-place">{`${attendedCount}분이 오셨어요`}</AccessibleText>}
          />
          <span className="tg-done-status">알림 완료</span>
          <div className="tg-actions tg-actions--pair is-done">
            <HelpPress className="tg-btn is-light" label="내 품앗이 보기" onActivate={onClose} />
            <HelpPress className="tg-btn" label="처음으로" onActivate={() => goToScreen('A-05')} />
          </div>
        </section>
      </NoticeShell>
    );
  }

  // ── S-18-R 고르기 (1쪽 4분) · correct 고치기 ──
  return (
    <NoticeShell
      screen="E-10"
      tone="together"
      title={pickTitle}
      guide={pickNote.replace(' · ', '. ')}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      overlay={(
        <>
          {/* S-18-Rv 빠진 분이 있어요 */}
          {missingAsk ? (
            <StatusPopup
              title="빠진 분이 있어요"
              desc="표시된 줄을 골라 주세요."
              actions={[{ label: '확인', onActivate: confirmMissing }]}
            />
          ) : null}
          {/* N17 이대로 알릴까요? · N19 이대로 고칠까요? */}
          {step === 'confirm' && !saveFail ? (
            <StatusPopup
              mark={false}
              title={confirmTitle}
              desc={confirmSpeak.join('\n')}
              actions={[
                { label: '아니요', light: true, onActivate: () => setStep('pick') },
                { label: correcting ? '네, 고칠게요' : '네, 알릴게요', disabled: busy, onActivate: submit },
              ]}
            />
          ) : null}
          {/* S-18-Ra 알릴 수 없는 모집 · S-18-Rp 이미 처리 */}
          {blocked ? (
            <StatusPopup
              title={blocked === 'owner' ? '알릴 수 없는 모집이에요' : '이미 처리된 일이에요'}
              desc={blocked === 'owner'
                ? '직접 모집한 품앗이만\n결과를 알릴 수 있어요.'
                : '완료된 내용은 다시 처리할 수 없어요.\n현재 상태를 확인해 주세요.'}
              actions={[{ label: blocked === 'owner' ? '내 품앗이로' : '현재 상태 보기', onActivate: () => { setBlocked(''); leave(); } }]}
            />
          ) : null}
          {/* S-18-Rs 저장 확인 — 다른 화면과 같은 큰글씨 저장 확인 카드. 읽어 주기도 SaveFailedPopup 이 맡는다 */}
          <SaveFailedPopup
            open={Boolean(saveFail)}
            checking={Boolean(saveFail?.checking)}
            onCheck={resend}
            onLater={closeSaveFail}
          />
        </>
      )}
    >
      {/* 청록 칸 888×196 · 줄 888×112 한 쪽 4분 · 쪽 넘김 88 · 상태 한 줄 36 · [닫기][결과 알리기] 110 */}
      <section className="tg-card tg-big rp-big" data-geometry-lock>
        <div className="rp-hero">
          <AccessibleText className="rp-hero-task">{request.task}</AccessibleText>
          <AccessibleText className="rp-hero-when">{whenLine}</AccessibleText>
        </div>
        {loadFailed ? (
          <AccessibleText className="rp-load-error">지원한 분을 불러오지 못했어요.</AccessibleText>
        ) : null}
        <ul className="rp-rows">
          {visible.map((item) => {
            const picked = choices[item.applicationId];
            const unmarked = highlightMissing && picked === undefined;
            const changed = correcting && original[item.applicationId] !== undefined
              && picked !== undefined && picked !== original[item.applicationId];
            return (
              <li className={`rp-row${unmarked ? ' is-missing' : ''}`} key={item.applicationId}>
                <span className="rp-name">{item.name}</span>
                {unmarked ? <span className="rp-tag">골라 주세요</span> : null}
                {changed ? <span className="rp-tag">바뀜</span> : null}
                <HelpPress
                  className={`tg-btn rp-choice is-yes${picked === true ? ' is-on' : ' is-light'}`}
                  label="왔어요"
                  onActivate={() => choose(item.applicationId, true)}
                />
                <HelpPress
                  className={`tg-btn rp-choice is-no${picked === false ? ' is-on' : ' is-light'}`}
                  label="못 왔어요"
                  onActivate={() => choose(item.applicationId, false)}
                />
              </li>
            );
          })}
        </ul>
        <div className="rp-pager">
          <HelpPress className="tg-btn is-light" label="◀ 앞 쪽" disabled={pageView.page <= 0} onActivate={() => setPage(pageView.page - 1)} />
          <AccessibleText className="rp-page">{`${pageView.page + 1} / ${Math.max(1, pageView.count)}쪽`}</AccessibleText>
          <HelpPress className="tg-btn is-light" label="다음 쪽 ▶" disabled={pageView.page >= pageView.count - 1} onActivate={() => setPage(pageView.page + 1)} />
        </div>
        <AccessibleText className={`rp-status is-${error ? 'missing' : status.kind}`}>{error || status.text}</AccessibleText>
        <div className="tg-actions rp-actions">
          <HelpPress className="tg-btn is-light" label="닫기" onActivate={onClose} />
          <HelpPress
            className="tg-btn"
            label={correcting ? '고친 결과 알리기' : '결과 알리기'}
            disabled={busy}
            onActivate={askConfirm}
          />
        </div>
      </section>
    </NoticeShell>
  );
}
