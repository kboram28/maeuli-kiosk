import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMyHelpRequest, reportHelpCompletion } from '../api/kiosk';
import { slotLabel, toKoreanDate } from '../helpFormat';
import { goToScreen } from '../screenFlow';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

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

function summaryLine(request) {
  const slot = request?.time_slot?.label || (request?.time_slot?.code ? slotLabel(request.time_slot.code) : '');
  const place = typeof request?.place === 'string' ? request.place : '';
  return [toKoreanDate(request?.work_date), slot].filter(Boolean).join(' ')
    + (place ? ` · ${place}` : '');
}

export default function HelpResultReport({ request, correcting, onClose, onSaved }) {
  const [detail, setDetail] = useState(request);
  const [choices, setChoices] = useState({});
  const [page, setPage] = useState(0);
  const [step, setStep] = useState('pick');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [attendedCount, setAttendedCount] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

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
        if (Object.keys(next).length) setChoices(next);
      })
      .catch(() => {
        if (!alive) return;
        if (!readApplicants(request).length) setLoadFailed(true);
      });
    return () => { alive = false; };
  }, [request]);

  const people = readApplicants(detail).length ? readApplicants(detail) : readApplicants(request);
  const pageCount = Math.max(1, Math.ceil(people.length / PAGE_SIZE));
  const visible = people.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const remaining = people.filter((item) => choices[item.applicationId] === undefined).length;
  const ready = people.length > 0 && remaining === 0;
  const pickTitle = correcting ? '품앗이 결과 고치기' : '품앗이 결과 알리기';
  const pickNote = correcting ? '바꿀 줄만 눌러 주세요' : '오신 분과 못 오신 분을 골라 주세요';
  // 고르기·확인·완료가 바뀔 때 제목과 안내만 읽는다.
  useSpokenLines(step === 'pick', [pickTitle, pickNote]);
  useSpokenLines(step === 'confirm', [
    correcting ? '이대로 고칠까요?' : '이대로 알릴까요?',
    correcting ? '고친 결과로 바뀌어요' : `${request.task} · ${summaryLine(request)}`,
  ]);
  useSpokenLines(step === 'done', ['알려 주셔서 고마워요', `${attendedCount}분이 오셨어요`]);
  useSpokenError(error);
  useSpokenLines(loadFailed, ['지원한 분을 불러오지 못했어요.']);

  const choose = (applicationId, attended) => {
    setChoices((current) => ({ ...current, [applicationId]: attended }));
    setMissing(false);
    setError('');
  };

  const askConfirm = () => {
    if (!ready) {
      setMissing(true);
      setError('아직 고르지 않은 분이 있어요.');
      const firstMissing = people.findIndex((item) => choices[item.applicationId] === undefined);
      if (firstMissing >= 0) setPage(Math.floor(firstMissing / PAGE_SIZE));
      return;
    }
    setStep('confirm');
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const results = people.map((item) => ({
        application_id: item.applicationId,
        attended: choices[item.applicationId],
      }));
      const res = await reportHelpCompletion(request.help_request_id, {
        results,
        mode: correcting ? 'correct' : 'report',
      });
      setAttendedCount(attendedFromResponse(res, results));
      setStep('done');
      onSaved?.({
        help_request_id: request.help_request_id,
        correctable_until: res?.correctable_until ?? null,
      });
    } catch (err) {
      const code = err?.code;
      if (code === 'VALIDATION_FAILED') {
        setMissing(true);
        setError(err?.sentences?.[0] || '고르지 않은 줄이 있어요.');
        setStep('pick');
      } else if (code === 'ALREADY_PROCESSED') {
        setError(err?.sentences?.[0] || '이미 처리된 일이에요.');
        setStep('pick');
      } else if (code === 'OWNER_MISMATCH') {
        setError(err?.sentences?.[0] || '내가 모집한 일만 알릴 수 있어요.');
        setStep('pick');
      } else {
        setError(err?.sentences?.[0] || '결과가 아직 전달되지 않았어요.');
        setStep('pick');
      }
    } finally {
      setBusy(false);
    }
  };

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

  if (step === 'confirm') {
    return (
      <div className="help-scrim">
        <div className="help-popup help-popup--center" data-geometry-lock role="dialog" aria-modal="true">
          <AccessibleText className="help-modal-title">
            {correcting ? '이대로 고칠까요?' : '이대로 알릴까요?'}
          </AccessibleText>
          <AccessibleText className="help-modal-note">
            {correcting ? '고친 결과로 바뀌어요' : `${request.task} · ${summaryLine(request)}`}
          </AccessibleText>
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
      </div>
    );
  }

  return (
    <div className="help-scrim">
      <div className="help-popup help-result" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="help-result-title">
        <div className="help-result-head">
          <AccessibleText id="help-result-title" className="help-modal-title">
            {correcting ? '품앗이 결과 고치기' : '품앗이 결과 알리기'}
          </AccessibleText>
          {pageCount > 1 ? <span className="help-result-page">{`${page + 1} / ${pageCount}`}</span> : null}
        </div>
        <AccessibleText className="help-modal-note">
          {correcting ? '바꿀 줄만 눌러 주세요' : '오신 분과 못 오신 분을 골라 주세요'}
        </AccessibleText>
        <div className="help-result-summary">
          <AccessibleText className="help-result-task">{request.task}</AccessibleText>
          <AccessibleText className="help-result-meta">{summaryLine(request)}</AccessibleText>
        </div>
        {loadFailed ? (
          <AccessibleText className="help-error">지원한 분을 불러오지 못했어요.</AccessibleText>
        ) : null}
        {visible.map((item) => {
          const picked = choices[item.applicationId];
          const unmarked = missing && picked === undefined;
          return (
            <div className={`help-result-row${unmarked ? ' is-missing' : ''}`} key={item.applicationId}>
              <span className="help-result-name">{item.name}</span>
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
        {pageCount > 1 ? (
          <div className="help-result-pager">
            <HelpPress className="notice-ghost" label="이전" disabled={page === 0} onActivate={() => setPage((current) => Math.max(0, current - 1))} />
            <HelpPress className="notice-ghost" label="다음" disabled={page + 1 >= pageCount} onActivate={() => setPage((current) => current + 1)} />
          </div>
        ) : null}
        <AccessibleText className="help-result-left">
          {ready ? '모두 골랐어요' : `모두 고르면 알릴 수 있어요 · 남은 분 ${remaining}`}
        </AccessibleText>
        {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
        <div className="help-result-actions">
          <HelpPress className="notice-ghost" label="닫기" onActivate={onClose} />
          <HelpPress
            className="notice-primary"
            label={correcting ? '고친 결과 알리기' : '결과 알리기'}
            disabled={!ready || busy}
            onActivate={askConfirm}
          />
        </div>
      </div>
    </div>
  );
}
