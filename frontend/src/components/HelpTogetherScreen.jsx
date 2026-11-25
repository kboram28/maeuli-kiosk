import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequest, getHelpRequestStatus, getHelpRequests, getMyHelpApplications, getMyHelpRequests, previewHelpApplication, submitHelpApplication } from '../api/kiosk';
// 넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { clearAiHandoff, readAiHandoff, writeAiHandoff } from '../kiosk/ai/aiHandoff';
import { HELP_SEARCH_REFRESH, clearHelpSearch, orderByIds, readHelpSearch, sameTask } from '../kiosk/help/helpSearch'; // 11/20 말로 찾은 지원 후보 목록(searched_help_ids)
import { clearVisibleList, setVisibleList } from '../kiosk/ai/screenContext'; // 11/20 후보 목록의 지금 쪽 ID를 AI 에 알린다
import { releaseQuestion } from '../kiosk/ai/answerQuestion'; // 11/19 PM B안: 신청할 수 없게 되면 말 대답 바로 보내기를 푼다
import { HELP_APPLY_ALREADY, HELP_APPLY_DETAIL, on } from '../kiosk/events';
import { ensureSession } from '../ensureSession';
import { isSessionEnded, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, helpTimeText, isoPlus, weekdayFromIso } from '../helpFormat';
import { HELP_APPLY_KEY, HELP_DATE_KEY, HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenError, useSpokenLines } from '../kiosk/speech/announce';
import { confirmSpokenLines } from '../kiosk/help/confirmSpeech'; // 11/25 E-08 진입 안내 = AI 재질문 문장
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';
import usePressFeedback from '../usePressFeedback';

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

function conflictPlace(item) { // 예전 겹침 카드용 — 지금은 쓰지 않음
  const name = item?.requester_display_name;
  const place = typeof item?.place === 'string' ? item.place : '';
  return [name ? `${name}님` : '', place].filter(Boolean).join(' ');
}

// RUN092 겹침 카드 888×272 — 구분 38 Bold · 할 일 48 Bold · 날짜·시간 38
function ConflictCard({ kind, item }) {
  return (
    <article className={`tg-conflict-card is-${kind}`}>
      <AccessibleText className="tg-conflict-label">{kind === 'now' ? '지금 신청한 일' : '새로 신청할 일'}</AccessibleText>
      <AccessibleText className="tg-conflict-task">{item?.task || '품앗이'}</AccessibleText>
      <AccessibleText className="tg-conflict-when">
        {[item?.work_date ? dateWithWeekday(item.work_date) : '', helpTimeText(item)].filter(Boolean).join(' · ')}
      </AccessibleText>
    </article>
  );
}

// ── 11/13 큰글씨 (Figma 07 ⑥ 「시안 · S-14~S-17 · 큰글씨」) ──
// 위치 아이콘 40 · 다음 화살표 48 — 화면 글자색(#1b3529)
// 11/13: 내 품앗이(E-10)·결과 알리기도 같은 큰글씨 조각을 쓴다 → 밖으로 내보낸다
export function PinIcon() {
  return (
    <svg className="tg-big-pin" width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="12" cy="9.5" r="2.6" stroke="currentColor" strokeWidth="2.4" />
    </svg>
  );
}

// 일 카드 888×290 — 카드 전체를 누른다(11/13 결정 · 예전 [보기] 버튼 대신 오른쪽 ›)
// 왼쪽 청록 날짜 칸 220×258(월 · 일 · 요일) · 오른쪽 할 일 58 · 장소 40 · 남은 자리 알약
// 시간은 넣지 않는다(11/13 결정 — 할 일·장소·남은 자리만, 시간은 상세에서)
function TogetherCard({ item, onOpen }) {
  const { pressed, handlers } = usePressFeedback(onOpen);
  const day = isoDay(item.work_date);
  const [, m, d] = day.split('-');
  const place = placeText(item);
  const left = remainingText(item);
  return (
    <li className="tg-big-item">
      <button
        type="button"
        className={`tg-big-card${pressed ? ' is-pressed' : ''}`}
        aria-label={[item.task, dateWithWeekday(day), place, left].filter(Boolean).join(', ')}
        data-geometry-lock
        {...handlers}
      >
        <span className="tg-big-date" aria-hidden="true">
          <span className="tg-big-date-month">{m ? `${Number(m)}월` : ''}</span>
          <span className="tg-big-date-day">{d ? Number(d) : ''}</span>
          <span className="tg-big-date-week">{weekdayFromIso(day)}</span>
        </span>
        <span className="tg-big-copy">
          <AccessibleText as="span" className="tg-big-task">{item.task}</AccessibleText>
          <span className="tg-big-place"><PinIcon /><AccessibleText as="span">{place}</AccessibleText></span>
          <AccessibleText as="span" className="tg-big-left">{left}</AccessibleText>
        </span>
        <svg className="tg-big-arrow" width="48" height="48" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </li>
  );
}

// 위 청록 칸 888 — 할 일 96 · 날짜 62(연두) · 시간 54 · (구분선 · 남은 자리 52) — 상세·확인·완료가 같이 쓴다
export function TogetherHero({ item, showLeft = true, extra = null }) {
  return (
    <div className="tg-big-hero">
      <AccessibleText className="tg-big-hero-task">{item?.task || '품앗이'}</AccessibleText>
      <AccessibleText className="tg-big-hero-date">{dateWithWeekday(isoDay(item?.work_date))}</AccessibleText>
      {helpTimeText(item) ? <AccessibleText className="tg-big-hero-time">{helpTimeText(item)}</AccessibleText> : null}
      {showLeft && item ? (
        <>
          <span className="tg-big-hero-line" aria-hidden="true" />
          <AccessibleText className="tg-big-hero-left">{remainingText(item)}</AccessibleText>
        </>
      ) : null}
      {extra}
    </div>
  );
}

// 장소 + 세부 위치
function placeText(item) {
  if (!item) return '';
  const place = typeof item.place === 'string' ? item.place : '';
  return item.place_detail ? `${place} (${item.place_detail})` : place;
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
  // 왜(11/19): AI 가 「지원하시겠어요?」를 읽으며 연 확인 화면이면, 화면 안내(「~ 품앗이에 지원하시겠어요?」 confirmSpeech.js)를 겹쳐 읽지 않는다.
  const [confirmByAi] = useState(() => mode === 'confirm' && readAiHandoff()?.load === 'helpApplyConfirm');
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 다시 보낼 때 처음 보낸 내용을 그대로 쓴다.
  const pendingRef = useRef(null);
  // 모집 번호별 마지막 updated_at. 같으면 인원 숫자를 다시 그리지 않는다.
  const statusStamp = useRef(new Map());
  const [page, setPage] = useState(0);
  // RUN090 날짜 고르기 팝업
  const [dateOpen, setDateOpen] = useState(false);
  // 목록을 한 번이라도 받았는지 (빈 목록 RUN089 판단) · 다시 받기 키
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [pickedDate, setPickedDate] = useState(() => {
    const saved = window.sessionStorage.getItem(HELP_DATE_KEY);
    if (saved) window.sessionStorage.removeItem(HELP_DATE_KEY);
    return saved || null;
  });
  // 왜(11/20): AI 가 말한 일과 맞는 모집만 골라 읽어 주면(searched_help_ids) 목록도 그 후보만, 읽은 순서대로 보인다.
  //   null = 전체 목록. { ids: [] } = 찾았는데 0건.
  const [helpSearch, setHelpSearch] = useState(() => (mode === 'list' ? readHelpSearch() : null));
  // 처음 20건 목록에 없는 후보를 하나씩 조회한 것. 못 찾으면 null 로 적어 다시 부르지 않는다
  const [extraItems, setExtraItems] = useState({});

  const screen = mode === 'list' ? 'E-06' : mode === 'detail' ? 'E-07' : mode === 'confirm' ? 'E-08' : 'E-09';
  const label = mode === 'list' ? '함께하기 목록' : mode === 'detail' ? '함께하기 상세' : mode === 'confirm' ? '지원 최종 확인' : '지원 완료';

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => getHelpRequests({ limit: 20 }))
      .then((data) => {
        if (!alive) return;
        setItems(data?.items ?? []);
        setLoaded(true);
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, [reloadKey]);

  useEffect(() => {
    if (mode !== 'list') return undefined;
    // 왜(11/20): 이미 E-06 인데 AI 가 새 후보를 주면 화면을 다시 열지 않고 후보만 다시 읽어 1쪽부터 보인다
    const onRefresh = () => {
      setHelpSearch(readHelpSearch());
      setPickedDate(null); // 왜: 새로 말로 찾은 후보가 손으로 고른 날짜보다 나중이다
      setPage(0);
    };
    window.addEventListener(HELP_SEARCH_REFRESH, onRefresh);
    return () => window.removeEventListener(HELP_SEARCH_REFRESH, onRefresh);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'list' || !helpSearch || !loaded) return undefined;
    // 왜(11/20): 목록은 처음 20건만 받는다. 그 밖의 후보도 읽어 준 번호대로 보여야 해서 하나씩 조회한다
    const have = new Set(items.map((item) => String(item.help_request_id)));
    const missing = helpSearch.ids.filter((id) => !have.has(id) && !(id in extraItems));
    if (missing.length === 0) return undefined;
    let alive = true;
    Promise.all(missing.map((id) => getHelpRequest(id).then((item) => [id, item || null]).catch(() => [id, null])))
      .then((pairs) => {
        if (!alive) return;
        setExtraItems((current) => ({ ...current, ...Object.fromEntries(pairs) }));
      });
    return () => { alive = false; };
  }, [mode, helpSearch, loaded, items, extraItems]);

  const statusKey = mode === 'detail'
    ? (detail?.help_request_id || '')
    : (mode === 'list'
      ? (pickedDate
        ? items.filter((item) => isoDay(item.work_date) === pickedDate)
        : (helpSearch ? orderByIds(helpSearch.ids, items, extraItems) : items).slice(page * 3, page * 3 + 3)).map((item) => item.help_request_id).join(',')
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
          // 지원 완료 화면에서 내 품앗이로 넘길 때는 「내가 함께할 일」 탭 (11/25)
          writeAiHandoff({ tab: 'together' });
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
        else { writeAiHandoff({ tab: 'together' }); goToScreen('E-10'); } // 「내가 함께할 일」 탭 (11/25)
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

  useEffect(() => {
    if (mode !== 'confirm' || !detail?.help_request_id) return undefined;
    const handoff = readAiHandoff();
    if (handoff?.load !== 'helpApplyConfirm' || handoff.id !== detail.help_request_id) return undefined;
    let alive = true;
    // 왜(11/19): 손으로 오면 상세의 [함께하기](startApply)가 미리보기를 받아 두고 E-08 로 온다.
    // 말로 오면 그 단계가 없으므로, 같은 미리보기를 여기서 받아 [신청하기]·겹침 안내가 손으로 할 때와 같게 한다.
    previewHelpApplication(detail.help_request_id, { requestVersion: detail.request_version })
      .then((res) => {
        if (!alive) return;
        clearAiHandoff();
        // 겹친 지원이 바로 이 품앗이면 이미 신청한 것이다(startApply 와 같은 판단).
        if (res?.conflict?.existing?.help_request_id === detail.help_request_id) {
          releaseQuestion(); // 왜: 이미 신청한 품앗이에 「응」이 바로 가지 않게
          setBlock('already');
          return;
        }
        window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify(res));
        setPreview(res);
      })
      .catch((err) => {
        if (!alive) return;
        clearAiHandoff();
        // 왜(11/19 PM B안): 확인 내용을 받지 못했거나 막혔으면 「응」을 바로 보내지 않는다(기존 키워드 확인으로)
        releaseQuestion();
        if (isSessionEnded(err)) return;
        if (needsIdentity(err)) {
          reopenIdentity('E-08');
          return;
        }
        // 막힘 팝업은 startApply 와 같은 이름을 쓴다. 그 밖의 오류는 미리보기 없이 두고 [신청하기]에서 다시 걸러진다.
        const code = err?.code;
        if (code === 'SELF_PARTICIPATION') setBlock('self');
        else if (code === 'HELP_DEADLINE_PASSED') setBlock('deadline');
        else if (code === 'HELP_FULL') setBlock('full');
        else if (code === 'HELP_NOT_OPEN') setBlock('notOpen');
      });
    return () => { alive = false; };
  }, [mode, detail?.help_request_id]);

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
      if (err?.code === 'HELP_DEADLINE_PASSED') {
        setBlock('deadline');
        return;
      }
      if (err?.code === 'HELP_FULL') {
        setBlock('full');
        return;
      }
      // 왜: 마감·취소된 모집은 다시 시도해도 똑같이 막힌다. 공용 「다시 시도」 팝업으로 보내지 않는다
      if (err?.code === 'HELP_NOT_OPEN') {
        setBlock('notOpen');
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
    if (err?.code === 'HELP_DEADLINE_PASSED') {
      setBlock('deadline');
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
    // 왜: 마감·취소된 모집은 다시 시도해도 똑같이 막힌다. 공용 「다시 시도」 팝업으로 보내지 않는다
    if (err?.code === 'HELP_NOT_OPEN') {
      setBlock('notOpen');
      return;
    }
    setError(err?.sentences?.[0] || '신청하지 못했어요. 다시 눌러 주세요.');
  };

  const conflict = preview?.checks?.slot_duplicate;
  const doneNote = detail?.task
    ? `${detail.task} · ${dateWithWeekday(detail.work_date)} ${helpTimeText(detail)}`.trim()
    : '내 품앗이에서 다시 볼 수 있어요';
  // 확인·완료·막힘 팝업의 제목과 안내만 읽는다.
  // 왜(11/25): 버튼으로 들어온 E-08 안내를 AI 재질문과 같은 「'~' 품앗이에 지원하시겠어요? 날짜, 시간, 장소」로 맞춘다.
  //   detail 을 받기 전에 켜면 빈 제목으로 한 번, 받은 뒤 한 번 더 읽으므로 detail 이 있을 때만 켠다.
  useSpokenLines(
    mode === 'confirm' && Boolean(detail) && (!confirmByAi || Boolean(conflict)),
    confirmSpokenLines(detail, Boolean(conflict)),
  );
  useSpokenLines(mode === 'done', [
    '함께하기 신청이 완료됐습니다',
    doneNote,
    preview?.result?.replaced_application_id ? '이전 신청은 취소되고 이 품앗이로 바뀌었어요' : '',
  ]);
  // 음성으로 연 '이미 신청' 팝업은 모양은 같고, AI가 이미 읽어서 다시 읽지 않는다.
  const blockKind = block === 'alreadyAi' ? 'already' : block;
  useSpokenLines(Boolean(block) && block !== 'alreadyAi', [
    block === 'already' ? '이미 신청한 내용이에요' : block === 'self' ? '본인이 올린 모집이에요' : block === 'deadline' ? '신청 시간이 지났어요' : block === 'notOpen' ? '지금은 참여할 수 없어요' : block === 'replace' ? '기존 신청은 그대로예요' : '모집 인원이 다 찼어요',
    block === 'already'
      ? '같은 내용이 이미 접수되어 있어요. 기존 내용을 보여드릴게요.'
      : block === 'self'
        ? '자신이 모집한 품앗이에는 참여 신청을 할 수 없어요.'
        : block === 'deadline'
          ? '신청하거나 취소할 수 있는 시간이 지났어요. 이장님께 말씀해 주세요.'
          : block === 'notOpen'
            ? '마감되었거나 취소된 모집이에요. 다른 모집을 확인해 주세요.'
            : block === 'replace'
              ? '바꾸는 사이에 자리가 다 찼어요. 처음 신청은 그대로 남아 있어요.'
              : '참여할 수 있는 인원이 모두 찼어요. 다른 품앗이를 볼까요?',
  ]);
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 목록에서 다시 골라 주세요.']);

  // ── 화면별 머리글 (RUN084~089) ──
  // 11/13 큰글씨: 목록 제목에 건수를 붙인다(「함께할 품앗이 3건」) · 없으면 건수 없이
  // 왜(11/20): 후보 목록(말로 찾은 모집) — 날짜를 고르면 지워지므로 날짜와 함께 쓰이지 않는다
  const candidates = !pickedDate && helpSearch ? orderByIds(helpSearch.ids, items, extraItems) : null;
  const candidatePending = Boolean(helpSearch) && (!loaded || helpSearch.ids.some((id) => !items.some((item) => String(item.help_request_id) === id) && !(id in extraItems)));
  const candidateTask = candidates ? sameTask(candidates) : null;
  const listCount = pickedDate ? items.filter((item) => isoDay(item.work_date) === pickedDate).length : items.length;
  const head = mode === 'list' && candidates
    ? {
      // 「'풀 뽑기' 모집 2건」 — 후보가 서로 다른 일이면 「찾은 모집 2건」. 할 일 이름은 후보 자료에서 꺼낸다(AI 가 따로 보내지 않음)
      title: candidates.length > 0 ? (candidateTask ? `'${candidateTask}' 모집 ${candidates.length}건` : `찾은 모집 ${candidates.length}건`) : '함께할 품앗이',
      guide: '말한 일과 맞는 모집만 보여 드려요.',
    }
    : mode === 'list'
    ? {
      title: loaded && listCount > 0 ? `함께할 품앗이 ${listCount}건` : '함께할 품앗이',
      guide: pickedDate
        ? '고른 날짜의 모집을 보여드려요.'
        : (loaded && items.length === 0 ? '지금 모집 중인 일을 확인해보세요.' : '원하는 일을 골라보세요.'),
    }
    : mode === 'detail'
      ? { title: '품앗이 자세히 보기', guide: '날짜와 장소를 확인해주세요.' }
      : mode === 'confirm'
        ? { title: '함께하기 전 확인', guide: '신청할 내용을 한 번 더 살펴보세요.' }
        : { title: '함께하기 신청 완료', guide: '신청한 내역을 확인할 수 있어요.' };

  // 목록: 날짜를 골랐으면 그날 것만, 아니면 3개씩 넘겨 본다
  const dayItems = pickedDate ? items.filter((item) => isoDay(item.work_date) === pickedDate) : [];
  // 전체 목록은 한 쪽 3장, 날짜 고른 목록은 위에 날짜 줄이 있어 2장(11/13 큰글씨 카드 290)
  const pageSize = pickedDate ? 2 : 3;
  const source = pickedDate ? dayItems : (candidates || items); // 왜(11/20): 후보 목록이면 읽어 준 순서 그대로
  const pageCount = Math.max(1, Math.ceil(source.length / pageSize));
  const pageItems = source.slice((page % pageCount) * pageSize, (page % pageCount) * pageSize + pageSize);
  const visibleKey = mode === 'list' && candidates && candidates.length > 0 ? pageItems.map((item) => item.help_request_id).join(',') : '';
  useEffect(() => {
    // 왜(11/20 AI 요청 c): 후보 목록이 떠 있을 때만 「두 번째 거」를 지금 쪽 후보 기준으로 세게 visible_ids 를 보낸다.
    //   일반 E-06 은 AI 가 필요 없다고 해서 보내지 않는다. page 는 0부터(복지·공지와 같음)
    if (!visibleKey) {
      clearVisibleList('E-06');
      return undefined;
    }
    setVisibleList({ screen: 'E-06', ids: visibleKey.split(','), page: page % pageCount, pageCount });
    return () => clearVisibleList('E-06');
  }, [visibleKey, page, pageCount]);
  // 후보 목록을 버리고 전체 목록으로(손으로 누른 쪽이 이긴다)
  const showAll = () => {
    clearHelpSearch();
    setHelpSearch(null);
    setPage(0);
  };

  return (
    <NoticeShell
      screen={screen}
      tone="together"
      title={head.title}
      guide={head.guide}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      overlay={(
        <>
          {/* RUN090 날짜 고르기 */}
          {dateOpen ? (
            <TogetherDatePopup
              initial={pickedDate}
              onPick={(iso) => {
                // 왜(11/20): [날짜 고르기]가 후보 목록보다 우선 — 후보를 지우고 그날 목록을 보인다
                clearHelpSearch();
                setHelpSearch(null);
                setPickedDate(iso);
                setPage(0);
                setDateOpen(false);
              }}
              onClose={() => setDateOpen(false)}
            />
          ) : null}

          {/* RUN092 같은 시간 겹침 — 확인 카드 위에 뜬다 */}
          {mode === 'confirm' && conflict && !block ? (
            <div className="recruit-popup-scrim tg-popup-scrim">
              {/* 11/13 큰글씨(Figma S-16x): 952 · 제목 56 · 안내 40 · 지금 일(밝은 칸)·새 일(청록 칸) · 버튼 416×110 */}
              <div className="tg-popup tg-popup--conflict is-big" data-geometry-lock role="dialog" aria-modal="true" aria-label="같은 시간에 신청한 일이 있어요">
                <AccessibleText className="tg-popup-title">같은 시간에 신청한 일이 있어요</AccessibleText>
                <AccessibleText className="tg-popup-desc">{'두 품앗이의 시간이 겹쳐요.\n하나를 골라 주세요.'}</AccessibleText>
                <ConflictCard kind="now" item={preview?.conflict?.existing} />
                <ConflictCard kind="new" item={preview?.conflict?.new || detail} />
                <div className="tg-actions tg-actions--pair">
                  <HelpPress className="tg-btn is-light" label="그대로 둘래요" onActivate={() => goToScreen('E-06')} />
                  <HelpPress className="tg-btn" label="이걸로 바꿀래요" disabled={busy} onActivate={() => finishApply()} />
                </div>
              </div>
            </div>
          ) : null}

          {/* P-08·P-09·P-10 은 느낌표 없는 흰 팝업. 인원·교체 실패는 기존 상태 팝업 */}
          {block === 'deadline' || block === 'self' || blockKind === 'already' ? (
            <PlainPopup
              title={block === 'deadline' ? '신청 시간이 지났어요' : block === 'self' ? '본인이 올린 모집이에요' : '이미 신청한 내용이에요'}
              desc={block === 'deadline'
                ? '신청하거나 취소할 수 있는 시간이 지났어요.\n이장님께 말씀해 주세요.'
                : block === 'self'
                  ? '자신이 모집한 품앗이에는\n참여 신청을 할 수 없어요.'
                  : '같은 내용이 이미 접수되어 있어요.\n기존 내용을 보여드릴게요.'}
              actions={block === 'deadline'
                ? [
                  { label: '목록으로', light: true, onActivate: () => { setBlock(''); goToScreen('E-06'); } },
                  { label: '담당자 안내', onActivate: () => announce(['신청하거나 취소할 수 있는 시간이 지났어요.', '이장님께 말씀해 주세요.']) },
                ]
                : block === 'self'
                  ? [{
                    label: '다른 모집 보기',
                    onActivate: () => {
                      const date = isoDay(detail?.work_date);
                      if (date) window.sessionStorage.setItem(HELP_DATE_KEY, date);
                      setBlock('');
                      goToScreen('E-06');
                    },
                  }]
                  : [
                    { label: '처음으로', light: true, onActivate: () => { setBlock(''); goToScreen('A-05'); } },
                    { label: '기존 내용 보기', onActivate: () => { setBlock(''); writeAiHandoff({ tab: 'together' }); goToScreen('E-10'); } },
                  ]}
            />
          ) : null}

          {/* RUN091 인원 다 참 · RUN093 교체 실패 */}
          {block && block !== 'deadline' && block !== 'self' && blockKind !== 'already' ? (
            <StatusPopup
              title={blockKind === 'already' ? '이미 신청한 내용이에요' : block === 'self' ? '본인이 올린 모집이에요' : block === 'notOpen' ? '지금은 참여할 수 없어요' : block === 'replace' ? '기존 신청은 그대로예요' : '모집 인원이 다 찼어요'}
              desc={blockKind === 'already'
                ? '같은 내용이 이미 접수되어 있어요.\n기존 내용을 보여드릴게요.'
                : block === 'self'
                  ? '자신이 모집한 품앗이에는\n참여 신청을 할 수 없어요.'
                  : block === 'notOpen'
                    ? '마감되었거나 취소된 모집이에요.\n다른 모집을 확인해 주세요.'
                    : block === 'replace'
                      ? `바꾸는 사이 자리가 다 찼어요.\n‘${preview?.conflict?.existing?.task || '처음'}’ 신청은 그대로예요.`
                      : '참여할 자리가 모두 찼어요.\n다른 품앗이를 골라주세요.'}
              actions={blockKind === 'already'
                ? [
                  { label: '처음으로', light: true, onActivate: () => { setBlock(''); goToScreen('A-05'); } },
                  // 내 품앗이를 함께하기 탭으로 연다.
                  { label: '기존 내용 보기', onActivate: () => { setBlock(''); writeAiHandoff({ tab: 'together' }); goToScreen('E-10'); } },
                ]
                : block === 'replace'
                  ? [
                    { label: '내 품앗이 보기', onActivate: () => { setBlock(''); goToScreen('E-10'); } },
                    { label: '다른 모집 보기', light: true, onActivate: () => { setBlock(''); goToScreen('E-06'); } },
                  ]
                  : [{
                    label: '다른 모집 보기',
                    onActivate: () => {
                      // 본인 모집이면 같은 날짜 목록으로 돌려보낸다
                      if (block === 'self') {
                        const date = isoDay(detail?.work_date);
                        if (date) window.sessionStorage.setItem(HELP_DATE_KEY, date);
                      }
                      setBlock('');
                      goToScreen('E-06');
                    },
                  }]}
            />
          ) : null}

          {/* RUN095 신청 실패 — 확인 단계에서 저장 전 오류 */}
          {mode === 'confirm' && error && !block && !saveFail ? (
            <StatusPopup
              title="신청하지 못했어요"
              desc={'신청 내용을 그대로 두었습니다.\n잠시 후 다시 시도해 주세요.'}
              actions={[{ label: '다시 시도하기', disabled: busy, onActivate: () => { setError(''); finishApply(); } }]}
            />
          ) : null}

          {/* RUN094 목록을 불러오지 못함 */}
          {failed && !block ? (
            <StatusPopup
              big
              title="목록을 불러오지 못했어요"
              desc="잠시 후 다시 확인해 주세요."
              actions={[{ label: '다시 확인하기', onActivate: () => { setFailed(false); setReloadKey((key) => key + 1); } }]}
            />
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
        </>
      )}
    >
      {/* ── RUN084 목록 · RUN085 날짜 고른 목록 · RUN089 빈 목록 ── */}
      {mode === 'list' ? (
        <section className="tg-card tg-big" data-geometry-lock>
          {candidates && !candidatePending && candidates.length === 0 ? (
            <>
              {/* 11/20 후보 0건 — 빈 목록과 같은 자리·모양. 말한 일과 맞는 모집이 없을 때 */}
              <div className="tg-empty">
                <AccessibleText className="tg-empty-count">0건</AccessibleText>
                <AccessibleText className="tg-empty-title">{'찾는 품앗이가\n없어요'}</AccessibleText>
                <AccessibleText className="tg-empty-desc">전체 목록에서 다른 일을 볼 수 있어요.</AccessibleText>
              </div>
              <div className="tg-actions">
                <HelpPress className="tg-btn" label="전체 보기" onActivate={showAll} />
              </div>
            </>
          ) : loaded && !pickedDate && items.length === 0 ? (
            <>
              {/* RUN089 빈 목록 — 상자 36,210 · 880×650 (원래 S-14e 여백 그대로, 글자만 크게) */}
              <div className="tg-empty">
                <AccessibleText className="tg-empty-count">0건</AccessibleText>
                <AccessibleText className="tg-empty-title">{'지금은 모집 중인\n품앗이가 없어요'}</AccessibleText>
                <AccessibleText className="tg-empty-desc">나중에 다시 확인해 주세요.</AccessibleText>
              </div>
              <div className="tg-actions">
                <HelpPress className="tg-btn" label="다시 확인하기" onActivate={() => setReloadKey((key) => key + 1)} />
              </div>
            </>
          ) : (
            <>
              {/* 11/13 큰글씨: 건수는 화면 제목으로 올렸다. 날짜를 골랐을 때만 맨 위에 날짜 줄 */}
              {pickedDate ? (
                <div className="tg-list-head is-date">
                  <AccessibleText className="tg-list-date">{dateWithWeekday(pickedDate)}</AccessibleText>
                  <HelpPress className="tg-btn tg-btn--small" label="날짜 바꾸기" onActivate={() => setDateOpen(true)} />
                </div>
              ) : null}
              <ul className={`tg-big-list${pickedDate ? ' is-date' : ''}`}>
                {pageItems.map((item) => (
                  <TogetherCard key={item.help_request_id} item={item} onOpen={() => openDetail(item)} />
                ))}
              </ul>
              {pickedDate ? (
                <AccessibleText className="tg-list-help">
                  {dayItems.length ? '날짜를 바꾸거나 전체 목록을 볼 수 있어요.' : '이 날짜에는 모집이 없어요. 날짜를 바꿔 보세요.'}
                </AccessibleText>
              ) : null}
              <div className={`tg-actions${pickedDate && pageCount < 2 ? '' : ' tg-actions--list'}`}>
                {pickedDate ? (
                  <>
                    <HelpPress className="tg-btn is-light" label="전체 보기" onActivate={() => { setPickedDate(null); setPage(0); }} />
                    {/* 그날 모집이 3건 이상이면 2장씩 넘긴다 */}
                    {pageCount > 1 ? <HelpPress className="tg-btn is-light" label="다른 일정 보기" onActivate={() => setPage((current) => (current + 1) % pageCount)} /> : null}
                  </>
                ) : candidates ? (
                  <>
                    {/* 11/20 후보 목록: 전체 목록으로 돌아가는 버튼 + 3건이 넘으면 다음 묶음 */}
                    <HelpPress className="tg-btn" label="전체 보기" onActivate={showAll} />
                    <HelpPress className="tg-btn is-light" label="다른 일정 보기" disabled={pageCount < 2} onActivate={() => setPage((current) => (current + 1) % pageCount)} />
                  </>
                ) : (
                  <>
                    <HelpPress className="tg-btn" label="날짜 고르기" onActivate={() => setDateOpen(true)} />
                    {/* 3건씩 다음 묶음을 보여 주고, 끝이면 처음으로 */}
                    <HelpPress className="tg-btn is-light" label="다른 일정 보기" disabled={pageCount < 2} onActivate={() => setPage((current) => (current + 1) % pageCount)} />
                  </>
                )}
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* ── RUN086 자세히 보기 ── */}
      {mode === 'detail' && detail ? (
        <section className="tg-card tg-big tg-big--flow" data-geometry-lock>
          {/* 11/13 큰글씨: 할 일·날짜·시간·남은 자리는 위 청록 칸 하나로, 아래는 장소·준비물만 */}
          <TogetherHero item={detail} />
          <InfoRows
            rows={[
              ['장소', placeText(detail)],
              ['준비물', detail.equipment || '없음'],
            ]}
          />
          {error ? <AccessibleText className="tg-error">{error}</AccessibleText> : null}
          <div className="tg-actions">
            <HelpPress className="tg-btn tg-btn--strong" label="함께하기" disabled={busy} onActivate={startApply} />
          </div>
        </section>
      ) : null}

      {/* ── RUN087 함께하기 전 확인 ── */}
      {mode === 'confirm' ? (
        <section className="tg-card tg-big tg-big--flow" data-geometry-lock>
          {/* 11/13 큰글씨: 상세와 같은 청록 칸 + 장소·준비물 */}
          <TogetherHero item={detail} />
          <InfoRows
            rows={[
              ['장소', placeText(detail)],
              ['준비물', detail?.equipment || '없음'],
            ]}
          />
          <AccessibleText className="tg-confirm-note">맞으면 ‘신청하기’를 눌러주세요.</AccessibleText>
          <div className="tg-actions tg-actions--pair">
            {/* 왜(11/25 PM A안): [다시 보기]는 말 「다른 거 볼래·다시 볼래」(AI → E-06)와 같이 품앗이 목록(E-06)으로 간다. 전에는 상세(E-07) */}
            <HelpPress className="tg-btn is-light" label="다시 보기" onActivate={() => goToScreen('E-06')} />
            <HelpPress className="tg-btn" label="신청하기" disabled={busy} onActivate={() => finishApply()} />
          </div>
        </section>
      ) : null}

      {/* ── RUN088 신청 완료 ── */}
      {mode === 'done' ? (
        <section className="tg-card tg-card--done tg-big" data-geometry-lock>
          {/* 11/13 큰글씨: 연두 체크 168 · 제목 64 · 청록 칸(할 일·날짜·시간·장소) · 「참여 예정」 */}
          <svg className="tg-big-check" width="168" height="168" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#E4F33F" />
            <path d="m6.8 12.4 3.4 3.4 7-7.4" stroke="#064B57" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <AccessibleText className="tg-done-title">함께하기를 신청했어요</AccessibleText>
          {detail?.task ? (
            <TogetherHero
              item={detail}
              showLeft={false}
              extra={(
                <AccessibleText className="tg-big-hero-place">
                  {preview?.result?.replaced_application_id ? '이전 신청은 취소되고 이 품앗이로 바뀌었어요' : placeText(detail)}
                </AccessibleText>
              )}
            />
          ) : (
            <AccessibleText className="tg-done-lines">내 품앗이에서 다시 볼 수 있어요</AccessibleText>
          )}
          <span className="tg-done-status">참여 예정</span>
          <div className="tg-actions tg-actions--pair is-done">
            {/* 왜(11/25 동윤): 지원 완료 뒤 [내역 확인]은 방금 지원한 일이 있는 「내가 함께할 일」 탭으로 연다.
                전에는 내 품앗이 기본 탭(내가 모집한 일)이 열려 지원한 일이 안 보였다(8002 15:17 시험) */}
            <HelpPress className="tg-btn" label="내역 확인" onActivate={() => { writeAiHandoff({ tab: 'together' }); goToScreen('E-10'); }} />
            <HelpPress className="tg-btn is-light" label="목록으로" onActivate={() => goToScreen('E-06')} />
          </div>
        </section>
      ) : null}
    </NoticeShell>
  );
}

// 회색 정보 줄 888×112 — 이름 190 (40 Bold #064b57) · 내용 640 (40 Regular)
function InfoRows({ rows }) {
  return (
    <dl className="tg-info">
      {rows.map(([name, value]) => (
        <div className="tg-info-row" key={name}>
          <dt><AccessibleText as="span">{name}</AccessibleText></dt>
          <dd><AccessibleText as="span">{value || '-'}</AccessibleText></dd>
        </div>
      ))}
    </dl>
  );
}

// 왜: 신청 시간·본인 모집·이미 신청은 느낌표 없이 제목과 버튼만 있는 흰 팝업이다.
// 11/13 큰글씨: 상태 팝업과 같은 큰글씨 안내 카드에서 「!」만 뺀다 (Figma P-08·P-09·P-10)
function PlainPopup({ title, desc, actions }) {
  return <StatusPopup title={title} desc={desc} actions={actions} mark={false} />;
}

// 가운데 알림 팝업 (RUN091·093·094·095) — 880 너비, 「!」 원 180, 제목 53, 설명 40, 버튼 1~2개
// big: 11/13 큰글씨 안내 카드(공동구매 MarketNoticeCard 와 같은 크기 — 화면 64,640 · 952 · 높이는 내용만큼 · 제목 56 · 본문 40 · 버튼 416×110)
// 11/13: 함께하기 안내 팝업은 모두 큰글씨(big)로 연다. mark=false 면 「!」 원을 뺀다
// danger: 되돌리기 어려운 일(신청 취소)은 붉은 버튼 (Figma ⑦ S-18-C_N4)
export function StatusPopup({ title, desc, actions, big = true, mark = true }) {
  return (
    <div className="recruit-popup-scrim tg-popup-scrim">
      <div className={`tg-popup tg-popup--status${actions.length > 1 ? ' is-pair' : ''}${big ? ' is-big' : ''}`} data-geometry-lock role="dialog" aria-modal="true" aria-label={title}>
        {mark ? <span className="tg-status-mark" aria-hidden="true">!</span> : null}
        <AccessibleText className="tg-status-title">{title}</AccessibleText>
        <AccessibleText className="tg-status-desc">{desc}</AccessibleText>
        <div className="tg-status-actions">
          {actions.map((action) => (
            <HelpPress
              key={action.label}
              className={`tg-btn${action.light ? ' is-light' : ''}${action.danger ? ' is-danger' : ''}`}
              label={action.label}
              disabled={action.disabled}
              onActivate={action.onActivate}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── RUN090 날짜 고르기 팝업 ──
// 이번 달은 오늘이 있는 주부터 보여 준다. 지난 날은 비우고, 오늘은 흐리게(고를 수 없음).
function monthDays(yearMonth, today) {
  const [y, m] = yearMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0).getDate();
  const iso = (d) => `${yearMonth}-${String(d).padStart(2, '0')}`;
  const cells = [];
  for (let i = 0; i < first.getDay(); i += 1) cells.push(null);
  for (let d = 1; d <= last; d += 1) cells.push(iso(d));
  while (cells.length % 7) cells.push(null);
  // 오늘이 있는 달이면 오늘 이전 주는 잘라 낸다
  if (today.slice(0, 7) === yearMonth) {
    const todayIndex = cells.indexOf(today);
    const weekStart = todayIndex - (todayIndex % 7);
    return cells.slice(weekStart).map((cell) => (cell && cell < today ? null : cell));
  }
  return cells;
}

function shiftYearMonth(yearMonth, delta) {
  const [y, m] = yearMonth.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function TogetherDatePopup({ initial, onPick, onClose }) {
  const today = isoPlus(0);
  const [month, setMonth] = useState(() => String(initial || today).slice(0, 7));
  const [picked, setPicked] = useState(initial || '');
  const cells = monthDays(month, today);
  const rows = Math.ceil(cells.length / 7);
  const [y, m] = month.split('-').map(Number);
  return (
    <div className="recruit-popup-scrim tg-popup-scrim" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tg-popup tg-popup--date" data-geometry-lock role="dialog" aria-modal="true" aria-label="날짜를 골라주세요">
        <AccessibleText className="tg-date-title">날짜를 골라주세요</AccessibleText>
        <div className="tg-date-month">
          {/* 지난 달로는 가지 않는다 */}
          <button type="button" aria-label="이전 달" disabled={month <= today.slice(0, 7)} onClick={() => setMonth((cur) => shiftYearMonth(cur, -1))}>〈</button>
          <span>{`${y}년 ${m}월`}</span>
          <button type="button" aria-label="다음 달" onClick={() => setMonth((cur) => shiftYearMonth(cur, 1))}>〉</button>
        </div>
        <div className="tg-date-week">
          {['일', '월', '화', '수', '목', '금', '토'].map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="tg-date-grid" style={{ '--rows': rows }}>
          {cells.map((iso, index) => (iso ? (
            <button
              key={iso}
              type="button"
              className={`tg-date-day${iso === picked ? ' is-selected' : ''}${iso <= today ? ' is-today' : ''}`}
              disabled={iso <= today}
              aria-pressed={iso === picked}
              onClick={() => setPicked(iso)}
            >
              {Number(iso.slice(-2))}
            </button>
          ) : <span key={`blank-${index}`} />))}
        </div>
        <AccessibleText className="tg-date-picked">{picked ? `선택한 날짜 · ${dateWithWeekday(picked)}` : '날짜를 눌러 골라주세요'}</AccessibleText>
        {/* S-10d와 같은 팝업. [선택 완료]면 열었던 함께하기 목록으로 돌아간다 */}
        <HelpPress className="tg-btn tg-date-ok" label="선택 완료" disabled={!picked} onActivate={() => onPick(picked)} />
      </div>
    </div>
  );
}
