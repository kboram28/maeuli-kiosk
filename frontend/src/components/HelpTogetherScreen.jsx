import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequest, getHelpRequestStatus, getHelpRequests, getMyHelpApplications, getMyHelpRequests, previewHelpApplication, submitHelpApplication } from '../api/kiosk';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { clearAiHandoff, readAiHandoff, writeAiHandoff } from '../kiosk/ai/aiHandoff';
import { HELP_APPLY_ALREADY, HELP_APPLY_DETAIL, on } from '../kiosk/events';
import { ensureSession } from '../ensureSession';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, slotLabel, toKoreanDate } from '../helpFormat';
import { HELP_APPLY_KEY, HELP_DATE_KEY, HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import HelpCalendar, { marksFromRequests } from './HelpCalendar';
import { HelpBoard } from './HelpHomeScreen';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';

const STATUS_POLL_MS = 10000;

function remainingText(item) {
  const left = Math.max((item.headcount ?? 0) - (item.applied_count ?? 0), 0);
  return `${left}명 남음`;
}

function carouselOrder(items, pickedDate) {
  if (!pickedDate) return items;
  return [...items].sort((a, b) => {
    const aHit = isoDay(a.work_date) === pickedDate ? 0 : 1;
    const bHit = isoDay(b.work_date) === pickedDate ? 0 : 1;
    return aHit - bHit;
  });
}

function paintStatus(item, res) {
  if (!item || item.help_request_id !== res.help_request_id) return item;
  if (
    item.applied_count === res.applied_count
    && item.headcount === res.headcount
    && item.status?.code === res.status?.code
    && item.status?.label === res.status?.label
  ) return item;
  return {
    ...item,
    applied_count: res.applied_count,
    headcount: res.headcount,
    status: res.status,
  };
}

function isoDay(value) {
  return String(value || '').slice(0, 10);
}

function conflictPlace(item) {
  const name = item?.requester_display_name;
  const place = typeof item?.place === 'string' ? item.place : '';
  return [name ? `${name}님` : '', place].filter(Boolean).join(' ');
}

function ConflictCard({ kind, item }) {
  const when = item?.time_slot?.label || (item?.time_slot?.code ? slotLabel(item.time_slot.code) : '');
  const place = conflictPlace(item);
  return (
    <article className={`help-conflict-card help-conflict-card--${kind}`}>
      <AccessibleText className="help-conflict-label">
        {kind === 'now' ? '지금 신청한 일' : '새로 신청할 일'}
      </AccessibleText>
      <AccessibleText className="help-conflict-task">{item?.task || '품앗이'}</AccessibleText>
      {item?.work_date ? <AccessibleText className="help-conflict-line">{dateWithWeekday(item.work_date)}</AccessibleText> : null}
      {when ? <AccessibleText className="help-conflict-line">{when}</AccessibleText> : null}
      {place ? <AccessibleText className="help-conflict-line">{place}</AccessibleText> : null}
    </article>
  );
}

export default function HelpTogetherScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState([]);
  const [detail, setDetail] = useState(null);
  const [preview, setPreview] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // setState 는 비동기라 연타가 busy 보다 먼저 들어온다. 본인 확인과 같이 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const [error, setError] = useState('');
  useSpokenError(error);
  const [block, setBlock] = useState('');
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 다시 보낼 때 처음 보낸 내용을 그대로 쓴다.
  const pendingRef = useRef(null);
  // 모집 번호별 마지막 updated_at. 같으면 인원 숫자를 다시 그리지 않는다.
  const statusStamp = useRef(new Map());
  const [page, setPage] = useState(0);
  const [pickedDate, setPickedDate] = useState(() => {
    const saved = window.sessionStorage.getItem(HELP_DATE_KEY);
    if (saved) window.sessionStorage.removeItem(HELP_DATE_KEY);
    return saved || null;
  });

  const screen = mode === 'list' ? 'E-06' : mode === 'detail' ? 'E-07' : mode === 'confirm' ? 'E-08' : 'E-09';
  const label = mode === 'list' ? '함께하기 목록' : mode === 'detail' ? '함께하기 상세' : mode === 'confirm' ? '지원 최종 확인' : '지원 완료';

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => getHelpRequests({ limit: 20 }))
      .then((data) => {
        if (!alive) return;
        setItems(data?.items ?? []);
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, []);

  const statusKey = mode === 'detail'
    ? (detail?.help_request_id || '')
    : (mode === 'list'
      ? carouselOrder(items, pickedDate).slice(page * 3, page * 3 + 3).map((item) => item.help_request_id).join(',')
      : '');

  useEffect(() => {
    // 함께하기 목록의 보이는 카드, 상세의 그 모집만 10초마다 인원을 다시 받는다.
    if (!statusKey || (mode !== 'list' && mode !== 'detail')) return undefined;
    const ids = statusKey.split(',');
    let alive = true;
    let pending = false;

    const pull = () => {
      if (pending) return;
      pending = true;
      Promise.all(ids.map((id) => getHelpRequestStatus(id).catch(() => null)))
        .then((rows) => {
          if (!alive) return;
          const fresh = [];
          rows.forEach((res) => {
            if (!res?.help_request_id) return;
            const prev = statusStamp.current.get(res.help_request_id);
            if (prev !== undefined && prev === res.updated_at) return;
            statusStamp.current.set(res.help_request_id, res.updated_at ?? null);
            fresh.push(res);
          });
          if (fresh.length === 0) return;
          if (mode === 'detail') {
            setDetail((current) => {
              const res = fresh.find((row) => row.help_request_id === current?.help_request_id);
              return res ? paintStatus(current, res) : current;
            });
            return;
          }
          setItems((current) => {
            let changed = false;
            const next = current.map((item) => {
              const res = fresh.find((row) => row.help_request_id === item.help_request_id);
              if (!res) return item;
              const painted = paintStatus(item, res);
              if (painted !== item) changed = true;
              return painted;
            });
            return changed ? next : current;
          });
        })
        .finally(() => { pending = false; });
    };

    const timer = window.setInterval(pull, STATUS_POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [mode, statusKey]);

  useEffect(() => {
    if (mode === 'list') return undefined;
    const handoff = readAiHandoff();
    // AI가 저장한 지원은 화면에 남은 번호 대신 서버에서 모집과 내 지원 상태를 다시 읽는다.
    if (mode === 'done' && handoff?.load === 'helpApplied' && handoff.id) {
      let alive = true;
      Promise.all([
        getHelpRequest(handoff.id),
        getMyHelpApplications({ limit: 20 }),
      ]).then(([request, mine]) => {
        if (!alive) return;
        const mineItem = (mine?.items || []).find((item) => item.help_request_id === handoff.id);
        if (!request && !mineItem) {
          goToScreen('E-10');
          return;
        }
        clearAiHandoff();
        setDetail(request || mineItem);
        if (mineItem?.status) {
          setPreview({ result: { status: mineItem.status } });
        }
      }).catch((err) => {
        if (!alive || isSessionEnded(err)) return;
        if (needsIdentity(err)) reopenIdentity('E-09');
        else goToScreen('E-10');
      });
      return () => { alive = false; };
    }
    const requestId = window.sessionStorage.getItem(HELP_ID_KEY);
    if (!requestId) {
      goToScreen('E-06');
      return undefined;
    }

    let alive = true;
    ensureSession()
      .then(() => getHelpRequest(requestId))
      .then((data) => {
        if (!alive) return;
        setDetail(data);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'confirm' && mode !== 'done') return undefined;
    try {
      setPreview(JSON.parse(window.sessionStorage.getItem(HELP_APPLY_KEY) || 'null'));
    } catch {
      setPreview(null);
    }
    return undefined;
  }, [mode]);

  const openDetail = (item) => {
    window.sessionStorage.setItem(HELP_ID_KEY, item.help_request_id);
    goToScreen('E-07');
  };

  useEffect(() => {
    if (mode !== 'list') return undefined;
    // 음성으로 고른 품앗이면 보기 카드를 거치지 않고 상세로 연다.
    const openMatch = (pick) => {
      if (!pick || items.length === 0) return false;
      const found = items.find((item) => {
        if (pick.id && item.help_request_id === pick.id) return true;
        const sameTask = pick.task && item.task === pick.task;
        const sameDate = !pick.workDate || isoDay(item.work_date) === pick.workDate;
        return sameTask && sameDate;
      });
      if (!found) return false;
      clearAiHandoff();
      openDetail(found);
      return true;
    };
    const saved = readAiHandoff();
    if (saved?.load === 'helpApplyDetail') openMatch(saved);
    return on(HELP_APPLY_DETAIL, (event) => openMatch(event.detail));
  }, [mode, items]);

  useEffect(() => {
    // 음성으로 이미 지원한 품앗이라고 들으면 팝업을 연다. 안내는 AI가 이미 읽었다.
    const openAlready = () => {
      if (readAiHandoff()?.load === 'helpAlready') clearAiHandoff();
      isSubmittingRef.current = false;
      setBusy(false);
      setBlock('alreadyAi');
    };
    if (readAiHandoff()?.load === 'helpAlready') openAlready();
    return on(HELP_APPLY_ALREADY, openAlready);
  }, []);

  const startApply = async () => {
    if (isSubmittingRef.current || !detail) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      await ensureSession();
      const mine = await getMyHelpRequests({ limit: 100 }).catch((err) => {
        // 세션이 끝났으면 미리보기를 보내지 않고 아래 catch 에서 멈춘다.
        if (needsIdentity(err) || isSessionEnded(err)) throw err;
        return null;
      });
      const mineIds = new Set((mine?.items || []).map((item) => item.help_request_id));
      if (mineIds.has(detail.help_request_id)) {
        isSubmittingRef.current = false;
        setBusy(false);
        setBlock('self');
        return;
      }
      const res = await previewHelpApplication(detail.help_request_id, { requestVersion: detail.request_version });
      // 겹친 지원이 바로 이 품앗이면 확인으로 넘기지 않고 이미 신청했다고 알린다.
      if (res?.conflict?.existing?.help_request_id === detail.help_request_id) {
        isSubmittingRef.current = false;
        setBusy(false);
        setBlock('already');
        return;
      }
      window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify(res));
      goToScreen('E-08');
    } catch (err) {
      isSubmittingRef.current = false;
      setBusy(false);
      // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
      if (isSessionEnded(err)) return;
      if (needsIdentity(err)) {
        reopenIdentity('E-07');
        return;
      }
      if (err?.code === 'SELF_PARTICIPATION') {
        setBlock('self');
        return;
      }
      if (err?.code === 'HELP_FULL') {
        setBlock('full');
        return;
      }
      setError(err?.sentences?.[0] || '지금 신청할 수 없어요. 본인 확인 뒤 다시 해 주세요.');
    }
  };

  // 지원이 저장된 뒤의 처리. 처음 저장과 저장 실패 뒤 확인이 같이 쓴다.
  const finishApplied = (created) => {
    const nextPreview = {
      ...(preview || {}),
      result: {
        replaced_application_id: created?.replaced_application_id || null,
        applied_count: created?.request?.applied_count ?? created?.applied_count ?? null,
      },
    };
    window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify(nextPreview));
    goToScreen('E-09');
  };

  const finishApply = async (replaceApplicationId) => {
    if (isSubmittingRef.current || !detail) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    // 저장 요청을 보낸 뒤의 실패만 저장 실패 팝업으로 본다. 앞의 조회 실패는 저장과 상관없다.
    let posted = false;
    let payload = null;
    try {
      await ensureSession();
      let replaceId = replaceApplicationId || preview?.conflict?.existing?.application_id;
      if (preview?.checks?.slot_duplicate && !replaceId) {
        const mine = await getMyHelpApplications({ limit: 20 });
        const existingId = preview?.conflict?.existing?.help_request_id;
        replaceId = mine?.items?.find((item) => item.help_request_id === existingId)?.application_id;
      }
      payload = {
        requestId: detail.help_request_id,
        requestVersion: detail.request_version,
        replaceApplicationId: replaceId,
        // 기존 오류 처리(HELP_FULL)가 이 값으로 바꾸기였는지 가른다.
        replaceArg: replaceApplicationId,
      };
      posted = true;
      const created = await submitHelpApplication(payload.requestId, {
        requestVersion: payload.requestVersion,
        replaceApplicationId: payload.replaceApplicationId,
      });
      finishApplied(created);
    } catch (err) {
      isSubmittingRef.current = false;
      setBusy(false);
      if (posted && isSaveUnknown(err)) {
        pendingRef.current = payload;
        setSaveFail({ checking: false });
        return;
      }
      showApplyError(err, replaceApplicationId);
    }
  };

  // [다시 확인하기]. 내 지원 내역에 이 모집이 APPLIED 로 있으면 다시 보내지 않는다.
  const recheckApply = async () => {
    const payload = pendingRef.current;
    if (isSubmittingRef.current || !payload) return;
    isSubmittingRef.current = true;
    setSaveFail({ checking: true });
    let mineItems = [];
    const out = await recheckSave({
      check: async () => {
        // 기본 limit 이 5라 꼭 넘긴다.
        const mine = await getMyHelpApplications({ limit: 20 });
        mineItems = mine?.items || [];
        return mineItems.find((item) => (
          item.help_request_id === payload.requestId && item.status?.code === 'APPLIED'
        )) || null;
      },
      resend: () => submitHelpApplication(payload.requestId, {
        requestVersion: payload.requestVersion,
        replaceApplicationId: payload.replaceApplicationId,
      }),
    });
    isSubmittingRef.current = false;
    if (out.kind === 'unknown') {
      setSaveFail({ checking: false });
      return;
    }
    setSaveFail(null);
    pendingRef.current = null;
    if (out.kind === 'saved') {
      // 응답을 못 받았으니 바꾼 지원은 내 지원 내역에서 취소됐는지로 본다.
      const replaced = payload.replaceApplicationId && mineItems.some((item) => (
        item.application_id === payload.replaceApplicationId && item.status?.code === 'CANCELLED'
      ));
      finishApplied({ replaced_application_id: replaced ? payload.replaceApplicationId : null });
    } else if (out.kind === 'sent') finishApplied(out.res);
    else showApplyError(out.error, payload.replaceArg);
  };

  // 저장 실패 팝업을 빼고 남은 기존 오류 처리.
  const showApplyError = (err, replaceApplicationId) => {
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (isSessionEnded(err)) return;
    if (needsIdentity(err)) {
      reopenIdentity('E-08');
      return;
    }
    if (err?.code === 'SLOT_DUPLICATE_APPLICATION') {
      const conflict = err.details?.existing ? err.details : err.details?.conflict;
      // 같은 품앗이로 바꾸려 한 것도 이미 신청한 것으로 본다. 이때는 겹친 두 건이 오지 않는다.
      const same = conflict?.existing
        ? conflict.existing.help_request_id === detail.help_request_id
        : /이미 지원한 품앗이예요/.test((err.sentences || []).join(' '));
      if (same) {
        setBlock('already');
        return;
      }
      if (conflict?.existing) {
        const next = {
          checks: { ...(preview?.checks || {}), slot_duplicate: true },
          conflict,
        };
        window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify(next));
        setPreview(next);
        return;
      }
    }
    if (err?.code === 'SELF_PARTICIPATION') {
      setBlock('self');
      return;
    }
    if (err?.code === 'HELP_FULL' && (replaceApplicationId || preview?.checks?.slot_duplicate)) {
      setBlock('replace');
      return;
    }
    if (err?.code === 'HELP_FULL') {
      setBlock('full');
      return;
    }
    setError(err?.sentences?.[0] || '신청하지 못했어요. 다시 눌러 주세요.');
  };

  const marks = marksFromRequests(items);
  const conflict = preview?.checks?.slot_duplicate;
  const doneNote = detail?.task
    ? `${detail.task} · ${dateWithWeekday(detail.work_date)} ${slotLabel(detail.time_slot?.code)}`
    : '내 품앗이에서 다시 볼 수 있어요';
  // 확인·완료·막힘 팝업의 제목과 안내만 읽는다.
  useSpokenLines(mode === 'confirm', [
    conflict ? '같은 시간에 신청한 일이 있어요' : '함께하기 전 확인해주세요',
    conflict ? '두 품앗이의 시간이 겹쳐요. 하나를 골라 주세요.' : '맞으면 확인을 눌러 주세요',
  ]);
  useSpokenLines(mode === 'done', [
    '함께하기 신청이 완료됐습니다',
    doneNote,
    preview?.result?.replaced_application_id ? '이전 신청은 취소되고 이 품앗이로 바뀌었어요' : '',
  ]);
  // 음성으로 연 '이미 신청' 팝업은 모양은 같고, AI가 이미 읽어서 다시 읽지 않는다.
  const blockKind = block === 'alreadyAi' ? 'already' : block;
  useSpokenLines(Boolean(block) && block !== 'alreadyAi', [
    block === 'already' ? '이미 신청한 내용이에요' : block === 'self' ? '본인이 올린 모집이에요' : block === 'replace' ? '기존 신청은 그대로예요' : '모집 인원이 다 찼어요',
    block === 'already'
      ? '같은 내용이 이미 접수되어 있어요. 기존 내용을 보여드릴게요.'
      : block === 'self'
        ? '자신이 모집한 품앗이에는 참여 신청을 할 수 없어요.'
        : block === 'replace'
          ? '바꾸는 사이에 자리가 다 찼어요. 처음 신청은 그대로 남아 있어요.'
          : '참여할 수 있는 인원이 모두 찼어요. 다른 품앗이를 볼까요?',
  ]);
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 목록에서 다시 골라 주세요.']);

  return (
    <NoticeShell
      screen={screen}
      brand="품앗이"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={label}
    >
      {mode === 'list' ? (
        <>
          <section className="help-carousel">
            <div className="help-form-head">
              <AccessibleText className="help-form-title">
                {pickedDate ? `${toKoreanDate(pickedDate)} 품앗이를 먼저 보여드려요` : '함께할 품앗이를 골라주세요'}
              </AccessibleText>
              <HelpPress
                className="notice-ghost"
                label="닫기"
                onActivate={() => {
                  // 고르기 카드를 닫으면 모집하기·함께하기 홈으로 돌아간다.
                  setPickedDate(null);
                  setPage(0);
                  goToScreen('E-01');
                }}
              />
            </div>
            <div className="help-carousel-row">
              <button
                type="button"
                className="help-cal-nav"
                aria-label="이전 품앗이"
                disabled={page === 0}
                onClick={() => setPage((current) => Math.max(0, current - 1))}
              >
                <span aria-hidden="true">‹</span>
              </button>
              <div className="help-carousel-cards">
                {carouselOrder(items, pickedDate).slice(page * 3, page * 3 + 3).map((item) => (
                  <article
                    className={`help-pick${pickedDate && isoDay(item.work_date) === pickedDate ? ' is-picked' : ''}`}
                    key={item.help_request_id}
                  >
                    <AccessibleText className="help-pick-title">{item.task}</AccessibleText>
                    <AccessibleText className="help-pick-meta">{toKoreanDate(item.work_date)}</AccessibleText>
                    <AccessibleText className="help-pick-meta">{slotLabel(item.time_slot?.code)}</AccessibleText>
                    <span className="help-status">{remainingText(item)}</span>
                    <HelpPress className="notice-ghost" label="보기" onActivate={() => openDetail(item)} />
                  </article>
                ))}
              </div>
              <button
                type="button"
                className="help-cal-nav"
                aria-label="다음 품앗이"
                disabled={(page + 1) * 3 >= items.length}
                onClick={() => setPage((current) => current + 1)}
              >
                <span aria-hidden="true">›</span>
              </button>
            </div>
            {!failed && items.length === 0 ? (
              <AccessibleText className="notice-empty">지금 함께할 품앗이가 없어요</AccessibleText>
            ) : null}
          </section>
          <HelpCalendar
            marks={marks}
            selectedDate={pickedDate}
            onSelectDate={(iso) => {
              // 같은 날짜를 다시 누르면 전체 목록으로 돌아간다.
              if (pickedDate === iso) {
                setPickedDate(null);
                setPage(0);
                return;
              }
              setPickedDate(iso);
              setPage(0);
            }}
            onMine={() => goToScreen('E-10')}
          />
        </>
      ) : null}

      {mode === 'detail' && detail ? (
        <>
          <section className="help-form help-form--together">
            <div className="help-form-head">
              <AccessibleText className="help-form-title">{detail.task}</AccessibleText>
              <span className="help-status">{remainingText(detail)}</span>
            </div>
            <div className="help-option help-option--read">
              <span className="help-option-chip">언제</span>
              <AccessibleText as="span" className="help-option-value">{dateWithWeekday(detail.work_date)}</AccessibleText>
            </div>
            <div className="help-option help-option--read">
              <span className="help-option-chip">어디</span>
              <AccessibleText as="span" className="help-option-value">{detail.place_detail ? `${detail.place} (${detail.place_detail})` : detail.place}</AccessibleText>
            </div>
            <div className="help-option help-option--read">
              <span className="help-option-chip">할 일</span>
              <AccessibleText as="span" className="help-option-value">{detail.task}</AccessibleText>
            </div>
            <div className="help-option help-option--read">
              <span className="help-option-chip">시간</span>
              <AccessibleText as="span" className="help-option-value">
                {`${slotLabel(detail.time_slot?.code)} `}
                <span className="help-option-note">(모집할 때 정해진 시간)</span>
              </AccessibleText>
            </div>
            {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
            <div className="help-form-actions">
              <HelpPress className="notice-ghost" label="닫기" onActivate={() => goToScreen('E-06')} />
              <HelpPress className="notice-primary" label="함께하기" disabled={busy} onActivate={startApply} />
            </div>
          </section>
          <HelpCalendar marks={marks} onMine={() => goToScreen('E-10')} />
        </>
      ) : null}

      {mode === 'confirm' ? (
        <div className="help-screen is-covered">
          <HelpBoard />
          <div className="help-scrim">
          <div className={`help-popup${conflict ? ' help-popup--conflict' : ''}`} data-geometry-lock>
            <AccessibleText className="help-modal-title">
              {conflict ? '같은 시간에 신청한 일이 있어요' : '함께하기 전 확인해주세요'}
            </AccessibleText>
            <AccessibleText className="help-modal-note">
              {conflict ? '두 품앗이의 시간이 겹쳐요. 하나를 골라 주세요.' : '맞으면 확인을 눌러 주세요'}
            </AccessibleText>
            {conflict ? (
              <div className="help-conflict">
                <ConflictCard kind="now" item={preview?.conflict?.existing} />
                <ConflictCard kind="new" item={preview?.conflict?.new} />
              </div>
            ) : (
              <dl className="notice-fields">
                <div className="notice-field">
                  <dt><AccessibleText as="span">할 일</AccessibleText></dt>
                  <dd><AccessibleText as="span">{detail?.task}</AccessibleText></dd>
                </div>
                <div className="notice-field">
                  <dt><AccessibleText as="span">날짜</AccessibleText></dt>
                  <dd><AccessibleText as="span">{dateWithWeekday(detail?.work_date)}</AccessibleText></dd>
                </div>
                <div className="notice-field">
                  <dt><AccessibleText as="span">시간</AccessibleText></dt>
                  <dd><AccessibleText as="span">{slotLabel(detail?.time_slot?.code)}</AccessibleText></dd>
                </div>
                <div className="notice-field">
                  <dt><AccessibleText as="span">장소</AccessibleText></dt>
                  <dd><AccessibleText as="span">{detail?.place}</AccessibleText></dd>
                </div>
              </dl>
            )}
            {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
            <div className="help-modal-actions">
              {conflict ? (
                <>
                  <HelpPress className="notice-ghost" label="그대로 둘래요" onActivate={() => goToScreen('E-06')} />
                  <HelpPress className="notice-primary" label="이걸로 바꿀래요" disabled={busy} onActivate={() => finishApply()} />
                </>
              ) : (
                <>
                  <HelpPress className="notice-ghost" label="다시 보기" onActivate={() => goToScreen('E-07')} />
                  <HelpPress className="notice-primary" label="신청하기" disabled={busy} onActivate={() => finishApply()} />
                </>
              )}
            </div>
          </div>
          </div>
        </div>
      ) : null}

      {mode === 'done' ? (
        <div className="help-screen is-covered">
          <HelpBoard />
          <div className="help-scrim">
            <div className="help-popup help-popup--center" data-geometry-lock>
              <svg className="help-check" viewBox="0 0 180 180" aria-hidden="true">
                <circle cx="90" cy="90" r="78" fill="none" stroke="currentColor" strokeWidth="8" />
                <path d="M52 92l26 26 50-54" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <AccessibleText className="help-modal-title">함께하기 신청이 완료됐습니다</AccessibleText>
              <AccessibleText className="help-modal-note">
                {detail?.task ? `${detail.task} · ${dateWithWeekday(detail.work_date)} ${slotLabel(detail.time_slot?.code)}` : '내 품앗이에서 다시 볼 수 있어요'}
              </AccessibleText>
              {preview?.result?.replaced_application_id ? (
                <AccessibleText className="help-modal-note">이전 신청은 취소되고 이 품앗이로 바뀌었어요</AccessibleText>
              ) : null}
              <span className="help-status">현재 상태 참여 예정</span>
              <div className="help-modal-actions">
                <HelpPress className="notice-ghost" label="내역 확인" onActivate={() => goToScreen('E-10')} />
                {/* 신청을 마치면 세션은 두고 품앗이 홈으로 돌아간다. */}
                <HelpPress className="notice-primary" label="이용 종료" onActivate={() => goToScreen('E-01')} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {blockKind === 'already' ? (
        <div className="help-scrim">
          <div className="help-popup help-popup--center help-popup--self help-popup--pair" data-geometry-lock role="dialog" aria-modal="true">
            <AccessibleText className="help-modal-title">이미 신청한 내용이에요</AccessibleText>
            <AccessibleText className="help-modal-note">
              {'같은 내용이 이미 접수되어 있어요.\n기존 내용을 보여드릴게요.'}
            </AccessibleText>
            <div className="help-modal-actions">
              <HelpPress
                className="notice-ghost"
                label="처음으로"
                onActivate={() => {
                  setBlock('');
                  goToScreen('A-05');
                }}
              />
              <HelpPress
                className="notice-primary"
                label="기존 내용 보기"
                onActivate={() => {
                  // 내 품앗이를 함께하기 탭으로 연다.
                  setBlock('');
                  writeAiHandoff({ tab: 'together' });
                  goToScreen('E-10');
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {block && blockKind !== 'already' ? (
        <div className="help-scrim">
          <div className={`help-popup help-popup--center${block === 'self' ? ' help-popup--self' : ''}`} data-geometry-lock role="dialog" aria-modal="true">
            <AccessibleText className="help-modal-title">
              {block === 'self' ? '본인이 올린 모집이에요' : block === 'replace' ? '기존 신청은 그대로예요' : '모집 인원이 다 찼어요'}
            </AccessibleText>
            {block === 'self' ? (
              <AccessibleText className="help-modal-note">
                {'자신이 모집한 품앗이에는\n참여 신청을 할 수 없어요.'}
              </AccessibleText>
            ) : (
              <AccessibleText className="help-modal-note">
                {block === 'replace'
                  ? '바꾸는 사이에 자리가 다 찼어요. 처음 신청은 그대로 남아 있어요.'
                  : '참여할 수 있는 인원이 모두 찼어요. 다른 품앗이를 볼까요?'}
              </AccessibleText>
            )}
            <div className="help-modal-actions">
              <HelpPress
                className="notice-primary"
                label={block === 'replace' ? '확인' : '다른 모집 보기'}
                onActivate={() => {
                  const next = block;
                  if (next === 'self') {
                    const date = isoDay(detail?.work_date);
                    if (date) window.sessionStorage.setItem(HELP_DATE_KEY, date);
                  }
                  setBlock('');
                  if (next === 'replace') goToScreen('E-10');
                  else goToScreen('E-06');
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* [나중에 하기]는 팝업만 닫는다. 지원 확인 단계는 그대로 둔다. */}
      <SaveFailedPopup
        open={Boolean(saveFail)}
        checking={Boolean(saveFail?.checking)}
        onCheck={recheckApply}
        onLater={() => {
          setSaveFail(null);
          pendingRef.current = null;
        }}
      />

      {failed ? (
        <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 목록에서 다시 골라 주세요.</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
