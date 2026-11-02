import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMyHelpRequest, reportHelpCompletion } from '../api/kiosk';
import { slotLabel, toKoreanDate } from '../helpFormat';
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
import ListPager from './ListPager';
import { SAVE_UNKNOWN_TITLE } from './SaveFailedPopup';

const PAGE_SIZE = 4;

function readApplicants(source) {
  const list = source?.applicants || source?.applications || [];
  return list
    .map((item) => ({
      applicationId: item.application_id,
      name: item.display_name || item.member_name || item.name || '이름 없음',
      attended: typeof item.attended === 'boolean' ? item.attended : null,
    }))
    .filter((item) => item.applicationId);
}

/** 온 사람 수. 서버 수 → results[] → 옛 counted[] → 화면에서 고른 수. */
function attendedFromResponse(res, results) {
  if (typeof res?.attended_count === 'number') return res.attended_count;
  if (Array.isArray(res?.results) && res.results.length) {
    return res.results.filter((item) => item.attended).length;
  }
  if (Array.isArray(res?.counted)) return res.counted.length;
  return results.filter((item) => item.attended).length;
}

// 이미 처리됐다는 답을 받았을 때. 모집이 완료이고, 서버가 참석 여부를 주면 보낸 값과 같아야 저장된 것으로 본다.
function sameReportSaved(detail, results) {
  if (detail?.status?.code !== 'COMPLETED') return false;
  const known = new Map(readApplicants(detail)
    .filter((item) => item.attended !== null)
    .map((item) => [item.applicationId, item.attended]));
  return results.every((row) => !known.has(row.application_id) || known.get(row.application_id) === row.attended);
}

function summaryLine(request) {
  const slot = request?.time_slot?.label || (request?.time_slot?.code ? slotLabel(request.time_slot.code) : '');
  const place = typeof request?.place === 'string' ? request.place : '';
  return [toKoreanDate(request?.work_date), slot].filter(Boolean).join(' ')
    + (place ? ` · ${place}` : '');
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

export default function HelpResultReport({ request, correcting, onClose, onSaved }) {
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
  const confirmSlot = request?.time_slot?.label || (request?.time_slot?.code ? slotLabel(request.time_slot.code) : '');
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
  // 왜: 11/02 PM 확정: 결과 알리기도 저장 여부를 모를 때는 공용 팝업과 같은 제목·음성·버튼
  useSpokenLines(Boolean(saveFail) && !saveFail.checking, [SAVE_UNKNOWN_TITLE, '다시 확인해 주세요.']);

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
      setError(err?.sentences?.[0] || '이미 처리된 일이에요.');
    } else if (code === 'OWNER_MISMATCH') {
      setError(err?.sentences?.[0] || '내가 모집한 일만 알릴 수 있어요.');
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

  // S-18-Rs. 고르기 화면도 대화창이라 겹치지 않게 이 팝업만 그린다. 닫으면 고르기 화면이 그대로 보인다.
  // data-allow-idle: 이 팝업이 떠 있어도 무응답 시간을 센다 (SessionTimeout).
  if (saveFail) {
    return (
      <div className="help-dialog-layer" role="presentation">
        <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="help-result-failed-title">
          <AccessibleText id="help-result-failed-title" className="home-modal-title">{SAVE_UNKNOWN_TITLE}</AccessibleText>
          <AccessibleText className="home-modal-guide">{saveFail.checking ? '확인하고 있어요' : '다시 확인해 주세요.'}</AccessibleText>
          <div className="common-modal-actions">
            <HelpPress className="notice-ghost common-outline" label="나중에 하기" disabled={saveFail.checking} onActivate={closeSaveFail} />
            <HelpPress className="notice-primary" label="다시 확인하기" disabled={saveFail.checking} onActivate={resend} />
          </div>
        </div>
      </div>
    );
  }

  if (step === 'done') {
    return (
      <div className="help-scrim">
        <div className="help-popup help-popup--center" data-geometry-lock role="dialog" aria-modal="true">
          <AccessibleText className="help-modal-title">알려 주셔서 고마워요</AccessibleText>
          <AccessibleText className="help-modal-note">{`${attendedCount}분이 오셨어요`}</AccessibleText>
          <div className="help-modal-actions">
            <HelpPress className="notice-ghost" label="내 품앗이 보기" onActivate={onClose} />
            <HelpPress className="notice-primary" label="처음으로" onActivate={() => goToScreen('A-05')} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="help-scrim">
      <div
        className="help-popup help-result"
        data-geometry-lock
        role="dialog"
        aria-modal={step !== 'confirm' && !missingAsk}
        aria-hidden={step === 'confirm' || missingAsk || undefined}
        inert={step === 'confirm' || missingAsk ? '' : undefined}
        aria-labelledby="help-result-title"
      >
        <AccessibleText id="help-result-title" className="help-modal-title">
          {pickTitle}
        </AccessibleText>
        <AccessibleText className="help-modal-note help-result-guide">{pickNote}</AccessibleText>
        <div className="help-result-summary">
          <AccessibleText className="help-result-task">{request.task}</AccessibleText>
          <AccessibleText className="help-result-meta">{summaryLine(request)}</AccessibleText>
        </div>
        {loadFailed ? (
          <AccessibleText className="help-error help-result-load-error">지원한 분을 불러오지 못했어요.</AccessibleText>
        ) : null}
        <div className="help-result-rows">
          {visible.map((item, index) => {
            const picked = choices[item.applicationId];
            const unmarked = highlightMissing && picked === undefined;
            const changed = correcting && original[item.applicationId] !== undefined
              && picked !== undefined && picked !== original[item.applicationId];
            const note = unmarked ? '골라 주세요' : (changed ? '바꿈' : '');
            return (
              <div
                className={`help-result-row${unmarked ? ' is-missing' : ''}`}
                key={item.applicationId}
                style={{ top: index * 126 }}
              >
                <span className="help-result-name">
                  <span>{item.name}</span>
                  {note ? <span className="help-result-note">{note}</span> : null}
                </span>
                <button
                  type="button"
                  className={`help-result-choice help-result-choice--yes${picked === true ? ' is-on' : ''}`}
                  onClick={() => choose(item.applicationId, true)}
                >
                  왔어요
                </button>
                <button
                  type="button"
                  className={`help-result-choice help-result-choice--no${picked === false ? ' is-on' : ''}`}
                  onClick={() => choose(item.applicationId, false)}
                >
                  못 왔어요
                </button>
              </div>
            );
          })}
        </div>
        <ListPager
          page={pageView.page}
          pageCount={pageView.count}
          total={people.length}
          unit="분"
          onPrev={() => setPage(pageView.page - 1)}
          onNext={() => setPage(pageView.page + 1)}
        />
        <AccessibleText className={`help-result-left is-${status.kind}`}>{status.text}</AccessibleText>
        {error ? <AccessibleText className="help-error help-result-inline-error">{error}</AccessibleText> : null}
        <div className="help-result-actions">
          <HelpPress className="notice-ghost help-result-close" label="닫기" onActivate={onClose} />
          <HelpPress
            className="help-result-send"
            label={correcting ? '고친 결과 알리기' : '결과 알리기'}
            disabled={busy}
            onActivate={askConfirm}
          />
        </div>
      </div>

      {missingAsk ? (
        <>
          <div className="help-result-veil" />
          <div className="help-popup help-result-missing" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="help-result-missing-title">
            <AccessibleText id="help-result-missing-title" className="help-modal-title">빠진 분이 있어요</AccessibleText>
            <AccessibleText className="help-modal-note">표시된 줄을 골라 주세요.</AccessibleText>
            <div className="help-modal-actions">
              <HelpPress className="notice-primary help-result-missing-ok" label="확인" onActivate={confirmMissing} />
            </div>
          </div>
        </>
      ) : null}

      {step === 'confirm' ? (
        <>
          <div className="help-result-veil" />
          <div className="help-popup help-result-ask" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="help-result-ask-title">
            <AccessibleText id="help-result-ask-title" className="help-modal-title">{confirmTitle}</AccessibleText>
            <div className="help-modal-note help-result-confirm-body">
              <AccessibleText as="p" className="help-result-confirm-line">{confirmLine1}</AccessibleText>
              <p className="help-result-confirm-line is-counts">
                <span>{`왔어요 ${yesCount}분 · `}</span>
                <span className="is-no">{`못 왔어요 ${noCount}분`}</span>
              </p>
              <AccessibleText as="p" className="help-result-confirm-line">{confirmLine3}</AccessibleText>
            </div>
            <div className="help-modal-actions">
              <HelpPress className="notice-ghost" label="아니요" onActivate={() => setStep('pick')} />
              <HelpPress
                className="notice-primary"
                label={correcting ? '네, 고칠게요' : '네, 알릴게요'}
                disabled={busy}
                onActivate={submit}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
