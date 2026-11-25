import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { addWelfareInterest, getMyApplications, getWelfareProgram, getWelfarePrograms, removeWelfareInterest } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { isMember, isSessionEnded, needsIdentity, openIdentityHere } from '../guestAccess';
import { toKoreanDate } from '../helpFormat';
import { welfareRowsFromApplications } from '../kiosk/face/myApplicationRows';
import { WELFARE_ID_KEY, WELFARE_RETURN_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import IconButton from './IconButton';
import iconBookmark from '../assets/photo/icon-bookmark.svg';
import iconOriginal from '../assets/photo/icon-open-original.svg';
import NoticeShell from './NoticeShell';
import PackedRows from './PackedRows';
import { clearVisibleList, setVisibleList } from '../kiosk/ai/screenContext';
import { NEWS_SAVED, PAGE_TURN, on } from '../kiosk/events'; // 왜(11/11): 말로 한 쪽 넘김은 목록 [이전]/[다음]과 같은 setPage
import { logger } from '../logging';
import { welfareDeadlineLine, welfareDetailRows } from '../kiosk/welfare/welfareDetailRows';
import { loadWelfareByIds, readWelfareSearch } from '../kiosk/welfare/welfareSearch'; // 왜(11/16): 검색 결과 ID로 사업을 찾아 W-03 에 그린다
import { SEARCH_ROW_NUMBERS, readSearchPage, saveSearchPage } from '../kiosk/search/searchPage'; // 왜(11/16 FE-F09): 상세 갔다 오면 보던 쪽 · 번호 동그라미
import PagedText from './PagedText';
import WelfareInfoPages from './WelfareInfoPages';
import { targetText } from '../kiosk/welfare/applyText'; // 「○ 지원대상 :」 머리말 떼기

// 왜: 제목이 긴 소식이 있어도 스크롤 없이 보이게. 3장은 한 쪽 최대다. 제목은 최대 2줄·넘치면 「…」(11/16 PM 확정, photo.css)
// 11/02 공지 목록(NOTICE_PAGE_MAX)과 같게 2 → 3 (Figma S-30 · S-30p2). 넘치면 PackedRows가 줄 높이로 줄여 나눈다.
const WELFARE_PAGE_MAX = 3;

function sameIndexes(left = [], right = []) {
  if (left.length !== right.length) return false;
  return left.every((value, at) => value === right[at]);
}

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function isoDay(value) {
  const day = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

// 왜(11/16 FE-F09): 통합 검색 결과(C-08) 복지 줄도 W-01·W-03 과 같은 「신청 마감」 줄을 쓴다
export function welfareMeta(item) {
  const day = isoDay(item?.application_end);
  if (!day) return '마감 없음';
  const [, month, date] = day.split('-');
  const when = `${Number(month)}월 ${Number(date)}일`;
  const left = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${kstToday()}T00:00:00Z`)) / 86400000);
  if (left < 0) return `신청 마감 ${when}`;
  if (left === 0) return `신청 마감 ${when} · 오늘 마감`;
  return `신청 마감 ${when} · ${left}일 남음`;
}


function WelfareList({ fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 복지 정보를 불러오지 못했어요.']);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);
  const [feedLayout, setFeedLayout] = useState({ pages: 1, shown: WELFARE_PAGE_MAX, indexes: [] });
  const onFeedLayout = useCallback((layout) => {
    setFeedLayout((prev) => (
      prev.pages === layout.pages && prev.shown === layout.shown && sameIndexes(prev.indexes, layout.indexes)
        ? prev
        : layout
    ));
  }, []);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setFailed(false);
    ensureSession()
      .then(() => getWelfarePrograms({ limit: 20 }))
      .then((data) => {
        if (!alive) return;
        setItems(data?.items ?? []);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, [reloadKey]);

  useEffect(() => {
    setPage(0);
    setFeedLayout({ pages: 1, shown: WELFARE_PAGE_MAX, indexes: [] });
  }, [items]);

  const openProgram = (item) => {
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    window.sessionStorage.removeItem(WELFARE_RETURN_KEY); // 왜(11/16): W-01 에서 연 상세가 W-03 으로 돌아가지 않게
    goToScreen('W-02');
  };

  const empty = !failed && items && items.length === 0;
  const rows = useMemo(
    () => [...(items || [])].sort((a, b) => (isoDay(a.application_end) || '9999-99-99').localeCompare(isoDay(b.application_end) || '9999-99-99')),
    [items],
  );
  const pages = Math.max(1, feedLayout.pages);
  const safePage = Math.min(page, pages - 1);

  // 말로 쪽 넘기기 — W-01 목록이 보일 때만. W-02 상세 쪽과 같이 넘어가지 않게 이 컴포넌트에서만 받는다.
  useEffect(() => on(PAGE_TURN, (event) => {
    const dir = event.detail?.dir === -1 ? -1 : 1;
    setPage((current) => {
      const next = Math.min(pages - 1, Math.max(0, current + dir));
      logger.info('voice_page_turn', { screen: 'W-01', dir, from: current, to: next, page_count: pages });
      return next;
    });
  }), [pages]);

  useEffect(() => {
    // 실패·빈 목록이면 지운다. 이번 쪽에 그린 순번으로 사업 ID 를 고른다.
    if (!failed && rows.length > 0) {
      const ids = (feedLayout.indexes || []).map((index) => rows[index]?.program_id).filter(Boolean).map(String);
      setVisibleList({ screen: 'W-01', ids, page: safePage, pageCount: pages }); // 왜(11/10): AI page 는 0부터. 1쪽을 1로 보내면 백엔드가 한 쪽 밀린다
    } else {
      clearVisibleList('W-01');
    }
    return () => clearVisibleList('W-01');
  }, [failed, rows, feedLayout, safePage, pages]);
  const shownCount = feedLayout.shown || Math.min(rows.length, WELFARE_PAGE_MAX);
  const todayLabel = (() => {
    const day = kstToday();
    const [, month, date] = day.split('-');
    return `${Number(month)}월 ${Number(date)}일`;
  })();

  return (
    <NoticeShell
      screen="W-01"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title="복지소식"
      guide="도움받을 수 있는 소식을 확인해요."
      feed={!failed && !empty}
      tone={failed || empty ? 'paper' : 'board'}
    >
      {failed ? (
        <div className="welfare-state">
          <AccessibleText className="welfare-state-title">잠시 문제가 생겼어요</AccessibleText>
          <AccessibleText className="welfare-state-body">지금은 복지 정보를 불러오지 못했어요.</AccessibleText>
          <div className="welfare-actions">
            <HelpPress className="notice-ghost" label="처음으로" onActivate={() => goToScreen('A-05')} />
            <HelpPress className="notice-primary" label="다시 불러오기" onActivate={() => setReloadKey((key) => key + 1)} />
          </div>
        </div>
      ) : null}
      {empty ? (
        <div className="welfare-state">
          <AccessibleText className="welfare-state-title">안내할 지원 사업이 없어요</AccessibleText>
          <AccessibleText className="welfare-state-body">새 사업이 올라오면 여기에 보여 드려요</AccessibleText>
          <HelpPress className="notice-ghost" label="처음으로" onActivate={() => goToScreen('A-05')} />
        </div>
      ) : null}
      {rows.length ? (
        <div className="photo-notice-board">
          <section className="photo-notice-info" aria-label="복지 소식">
            <AccessibleText className="photo-notice-info-title">{`복지 소식 ${shownCount}건`}</AccessibleText>
            <AccessibleText className="photo-notice-info-guide">시행 날짜와 마감이 가까운 순서로 보여 드려요.</AccessibleText>
            <AccessibleText className="photo-notice-info-asof">{`기준 ${todayLabel}`}</AccessibleText>
          </section>
          <PackedRows
            items={rows}
            maxPerPage={WELFARE_PAGE_MAX}
            page={safePage}
            className="photo-notice-rows"
            onLayout={onFeedLayout}
            renderRow={(item) => (
              <button
                type="button"
                className="photo-notice-row is-line"
                onClick={() => openProgram(item)}
              >
                <span className="photo-notice-copy">
                  <AccessibleText as="span">{item.title}</AccessibleText>
                  <AccessibleText as="span" className="photo-notice-meta">{welfareMeta(item)}</AccessibleText>
                </span>
                <span className="photo-notice-view">보기</span>
              </button>
            )}
          />
          {pages > 1 ? (
            <div className="photo-notice-pager">
              <HelpPress className="photo-notice-page" label="이전" disabled={safePage <= 0} onActivate={() => setPage((current) => Math.max(0, current - 1))} />
              <AccessibleText className="photo-notice-page-label">{`${safePage + 1} / ${pages}쪽`}</AccessibleText>
              <HelpPress className="photo-notice-page" label="다음" disabled={safePage >= pages - 1} onActivate={() => setPage((current) => Math.min(pages - 1, current + 1))} />
            </div>
          ) : null}
        </div>
      ) : null}
    </NoticeShell>
  );
}

function WelfareDetail({ fontSizeMode, onToggleFontSize }) {
  const [item, setItem] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  // 처음에는 신청 기간·방법 항목. 「요약 보기」를 누르면 쉬운 말로 바꾼다. 공지 상세와 같다.
  const [showSummary, setShowSummary] = useState(false);
  // 왜: 상세를 보는 중에 다른 번호를 말하면 같은 화면에서 그 사업을 다시 읽는다.
  const [reloadKey, setReloadKey] = useState(0);
  const isSubmittingRef = useRef(false);
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 복지 정보를 불러오지 못했어요.']);
  useSpokenLines(saveError, ['저장하지 못했어요. 다시 눌러 주세요.']);

  useEffect(() => {
    const onRefresh = () => setReloadKey((key) => key + 1);
    window.addEventListener('kiosk-welfare-refresh', onRefresh);
    return () => window.removeEventListener('kiosk-welfare-refresh', onRefresh);
  }, []);

  // 왜(11/25 AI 654d671): 말로 저장(SAVE_NEWS)·저장 취소(UNSAVE_NEWS) — AI 는 안내 말만 한다.
  //   공지 상세(C-02)와 같게 화면이 버튼과 같은 API 로 실제 저장·삭제하고 버튼 글자를 맞춘다.
  useEffect(() => {
    let alive = true;
    const off = on(NEWS_SAVED, async (event) => {
      const want = event.detail?.saved; // true = 저장, false = 저장 취소
      if (typeof want !== 'boolean') return;
      const programId = window.sessionStorage.getItem(WELFARE_ID_KEY);
      if (!programId || isSubmittingRef.current) return; // 버튼을 누르는 중이면 그쪽에 맡긴다
      isSubmittingRef.current = true;
      setSaveError(false);
      try {
        const res = want ? await addWelfareInterest(programId) : await removeWelfareInterest(programId);
        if (!alive) return;
        if (res?.interested !== want) throw new Error('WELFARE_VOICE_SAVE_FAILED');
        setSaved(want);
      } catch (err) {
        if (!alive) return;
        if (needsIdentity(err)) { openIdentityHere(); return; }
        if (isSessionEnded(err)) return;
        if (want) setSaveError(true);
        else console.warn('[소식 저장] 말로 한 저장 취소 실패', err);
      } finally {
        isSubmittingRef.current = false;
      }
    });
    return () => { alive = false; off(); };
  }, []);

  useEffect(() => {
    // 왜: 다른 사업으로 바꿀 때 이전 요약·저장 표시가 남지 않게 처음 상태로 되돌린다.
    setItem(null);
    setFailed(false);
    setSaved(false);
    setShowSummary(false);
    const programId = window.sessionStorage.getItem(WELFARE_ID_KEY);
    if (!programId) {
      setFailed(true);
      return undefined;
    }
    let alive = true;
    ensureSession()
      .then(() => getWelfareProgram(programId))
      .then((data) => {
        if (!alive) return;
        setItem(data);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    if (isMember()) {
      getMyApplications()
        .then((data) => {
          if (!alive) return;
          const known = welfareRowsFromApplications(data).some((row) => row.programId === programId);
          if (known) setSaved(true);
        })
        .catch(() => {
          // 관심 목록을 못 읽어도 버튼은 「소식 저장」으로 둔다.
        });
    }
    return () => { alive = false; };
  }, [reloadKey]);

  const saveInterest = async () => {
    if (saved) return;
    if (!isMember()) {
      openIdentityHere();
      return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaveError(false);
    try {
      const programId = window.sessionStorage.getItem(WELFARE_ID_KEY);
      const res = await addWelfareInterest(programId);
      if (res?.interested !== true) throw new Error('WELFARE_SAVE_FAILED');
      setSaved(true);
      announce(['저장했어요. 내 정보의 저장한 소식에서 다시 볼 수 있어요.'], { caption: false, listenAfter: false });
    } catch (err) {
      if (needsIdentity(err)) {
        openIdentityHere();
        return;
      }
      if (isSessionEnded(err)) return;
      setSaveError(true);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <NoticeShell
      screen="W-02"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title="복지 자세히 보기"
      guide="누가, 어떻게 받는지 확인해요."
      tone="sheet"
    >
      {failed ? (
        <div className="welfare-state">
          <AccessibleText className="welfare-state-title">잠시 문제가 생겼어요</AccessibleText>
          <AccessibleText className="welfare-state-body">지금은 복지 정보를 불러오지 못했어요.</AccessibleText>
          <HelpPress
            className="notice-ghost"
            label="목록으로"
            onActivate={() => {
              // 왜(11/16): 검색 결과에서 연 상세는 불러오기 실패여도 그 검색 결과(W-03 · 통합은 C-08)로 돌아간다
              const back = window.sessionStorage.getItem(WELFARE_RETURN_KEY);
              goToScreen(back === 'W-03' || back === 'C-08' ? back : 'W-01');
            }}
          />
        </div>
      ) : null}
      {item ? (
        <article className="welfare-detail">
          <AccessibleText className="welfare-heading">{item.title}</AccessibleText>
          {welfareDeadlineLine(item) ? <AccessibleText className="welfare-kicker">{welfareDeadlineLine(item)}</AccessibleText> : null}
          {/* 왜(11/11): 빨간 마감 줄 아래에 공지의 「지자체 공지」 자리처럼 둔다. 글자 모양은 nt-kicker 그대로. */}
          <AccessibleText className="nt-kicker">지원 사업</AccessibleText>
          {showSummary ? (
            <>
              <AccessibleText className="nt-label">내용 요약</AccessibleText>
              {/* 왜(11/12): 요약에도 「○ 지원대상 :」 머리말을 떼고 보인다(대상 줄과 같은 글) */}
              <PagedText text={targetText(item.target_summary) || '안내 없음'} voicePaging voiceScreen="W-02" />
            </>
          ) : (
            // 11/09 A안: 이름|내용 한 줄 + 넘치면 쪽 넘김. 빈 값도 「안내 없음」으로 6줄을 남긴다.
            <WelfareInfoPages
              voicePaging
              voiceScreen="W-02"
              rows={welfareDetailRows(item)}
            />
          )}
          {/* 왜: 저장 실패 문구가 기준 날짜 아래로 붙으면 아래 버튼(920)과 겹친다. 실패하면 기준 날짜 자리에 보여 준다. */}
          {saveError ? (
            <AccessibleText className="welfare-save-error">저장하지 못했어요. 다시 눌러 주세요.</AccessibleText>
          ) : item.as_of ? (
            <AccessibleText className="welfare-asof">{`기준 ${toKoreanDate(item.as_of)}`}</AccessibleText>
          ) : null}
          {/* S-31 764:13049. 카드 안 40,920 · 888×128. 요약 보기·소식 저장 각 432×128, 사이 24. */}
          <div className="nt-actions">
            <IconButton icon={iconOriginal} label={showSummary ? '요약 닫기' : '요약 보기'} onActivate={() => setShowSummary((open) => !open)} />
            <IconButton icon={iconBookmark} label={saved ? '저장했어요' : '소식 저장'} onActivate={saveInterest} />
          </div>
        </article>
      ) : null}
    </NoticeShell>
  );
}

function WelfareSearch({ fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const [keywords, setKeywords] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);
  const searchSavedAt = useRef(null); // 왜(11/16 FE-F09): 지금 그린 검색의 저장 시각 — 쪽 기록이 같은 검색 것인지 가른다
  const restorePage = useRef(null); // 왜(11/16 FE-F09): 목록이 들어오면 한 번만 되살릴 쪽(0부터)
  const [feedLayout, setFeedLayout] = useState({ pages: 1, shown: WELFARE_PAGE_MAX, indexes: [] });
  const onFeedLayout = useCallback((layout) => {
    setFeedLayout((prev) => (
      prev.pages === layout.pages && prev.shown === layout.shown && sameIndexes(prev.indexes, layout.indexes)
        ? prev
        : layout
    ));
  }, []);
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 복지 정보를 불러오지 못했어요.']);

  useEffect(() => {
    const onRefresh = () => {
      setPage(0); // 왜(11/16): 같은 검색 화면에서 새 결과가 오면 1쪽부터
      setReloadKey((key) => key + 1);
    };
    window.addEventListener('kiosk-welfare-search-refresh', onRefresh);
    return () => window.removeEventListener('kiosk-welfare-search-refresh', onRefresh);
  }, []);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setFailed(false);
    const saved = readWelfareSearch();
    const words = Array.isArray(saved?.keywords) ? saved.keywords.map(String) : [];
    const ids = Array.isArray(saved?.ids) ? saved.ids : [];
    setKeywords(words);
    searchSavedAt.current = saved?.savedAt ?? null;
    restorePage.current = readSearchPage('W-03', searchSavedAt.current); // 왜(11/16 FE-F09): 같은 검색이면 보던 쪽, 새 검색이면 0
    if (!saved || ids.length === 0) {
      setItems([]); // 왜(11/16): 저장이 없거나 ID가 비면 검색 0건 화면
      return () => { alive = false; };
    }
    ensureSession()
      .then(() => loadWelfareByIds(ids))
      .then((rows) => {
        if (!alive) return;
        setItems(rows);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, [reloadKey]);

  useEffect(() => {
    // 왜(11/16 FE-F09): 상세에서 [뒤로] 왔으면 보던 쪽으로. 목록이 다 들어온 뒤 한 번만 쓴다
    if (Array.isArray(items) && items.length > 0 && restorePage.current != null) {
      setPage(restorePage.current);
      restorePage.current = null;
    } else {
      setPage(0);
    }
    setFeedLayout({ pages: 1, shown: WELFARE_PAGE_MAX, indexes: [] });
  }, [items]);

  // 왜(11/16 FE-F09): 쪽을 넘길 때마다(버튼·말 모두) 지금 쪽을 적어 둔다
  useEffect(() => {
    if (!Array.isArray(items) || items.length === 0) return;
    saveSearchPage('W-03', searchSavedAt.current, page);
  }, [items, page]);

  const openProgram = (item) => {
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    window.sessionStorage.setItem(WELFARE_RETURN_KEY, 'W-03'); // 왜(11/16): 자세히 보기 [뒤로]가 검색 결과로 돌아온다
    goToScreen('W-02');
  };

  // 왜(11/16): 검색은 마감순으로 바꾸지 않는다. searched_ids 순서가 AI 번호다
  const rows = useMemo(() => items || [], [items]);
  const empty = !failed && items && items.length === 0;
  const pages = Math.max(1, feedLayout.pages);
  const safePage = Math.min(page, pages - 1);
  const todayLabel = (() => {
    const day = kstToday();
    const [, month, date] = day.split('-');
    return `${Number(month)}월 ${Number(date)}일`;
  })();
  const searchTitle = keywords.length
    ? `'${keywords.join('·')}' 검색 결과 ${rows.length}건` // 왜(11/16): 건수는 내려간 사업을 뺀 수
    : `찾은 복지 사업 ${rows.length}건`;
  const emptyTitle = keywords.length
    ? `지금 볼 수 있는\n'${keywords.join('·')}' 복지 사업은 없어요`
    : '지금 볼 수 있는\n찾은 복지 사업은 없어요';

  useEffect(() => on(PAGE_TURN, (event) => {
    const dir = event.detail?.dir === -1 ? -1 : 1;
    setPage((current) => {
      const next = Math.min(pages - 1, Math.max(0, current + dir));
      logger.info('voice_page_turn', { screen: 'W-03', dir, from: current, to: next, page_count: pages });
      return next;
    });
  }), [pages]);

  useEffect(() => {
    if (!failed && rows.length > 0) {
      const ids = (feedLayout.indexes || []).map((index) => rows[index]?.program_id).filter(Boolean).map(String);
      setVisibleList({ screen: 'W-03', ids, page: safePage, pageCount: pages }); // 왜(11/16): 지금 쪽에 보이는 programId. AI page 는 0부터
    } else {
      clearVisibleList('W-03'); // 왜(11/16): 실패·0건이면 지난 쪽 ID를 보내지 않는다
    }
    return () => clearVisibleList('W-03');
  }, [failed, rows, feedLayout, safePage, pages]);

  return (
    <NoticeShell
      screen="W-03"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title="복지 검색 결과"
      guide="말씀하신 낱말이 들어간 복지 사업이에요."
      feed={!failed && !empty && rows.length > 0}
      tone={failed ? 'paper' : (empty ? 'sheet' : 'board')}
    >
      {failed ? (
        <div className="welfare-state">
          <AccessibleText className="welfare-state-title">잠시 문제가 생겼어요</AccessibleText>
          <AccessibleText className="welfare-state-body">지금은 복지 정보를 불러오지 못했어요.</AccessibleText>
          <div className="welfare-actions">
            <HelpPress className="notice-ghost" label="처음으로" onActivate={() => goToScreen('A-05')} />
            <HelpPress className="notice-primary" label="다시 불러오기" onActivate={() => setReloadKey((key) => key + 1)} />
          </div>
        </div>
      ) : null}
      {empty ? (
        <section className="nt-card nt-card--state">
          <AccessibleText className="nt-title is-pre">{emptyTitle}</AccessibleText>
          <AccessibleText className="nt-text">다른 낱말로 찾거나 복지 소식에서 볼 수 있어요</AccessibleText>
          <HelpPress className="nt-btn" label="복지 소식 보기" onActivate={() => goToScreen('W-01')} />
        </section>
      ) : null}
      {rows.length ? (
        <div className="photo-notice-board">
          <section className="photo-notice-info" aria-label="복지 검색 결과">
            <AccessibleText className="photo-notice-info-title">{searchTitle}</AccessibleText>
            <AccessibleText className="photo-notice-info-guide">말씀드린 순서대로 보여 드려요.</AccessibleText>
            <AccessibleText className="photo-notice-info-asof">{`기준 ${todayLabel}`}</AccessibleText>
          </section>
          <PackedRows
            items={rows}
            maxPerPage={WELFARE_PAGE_MAX}
            page={safePage}
            className="photo-notice-rows"
            onLayout={onFeedLayout}
            renderRow={(item, index) => (
              <button
                type="button"
                className={`photo-notice-row is-line${SEARCH_ROW_NUMBERS ? ' has-no' : ''}`}
                onClick={() => openProgram(item)}
              >
                {/* 왜(11/16 FE-F09 (가)안): 전체 번호 동그라미 — SEARCH_ROW_NUMBERS 가 켜졌을 때만 */}
                {SEARCH_ROW_NUMBERS ? <span className="photo-notice-no">{index + 1}</span> : null}
                <span className="photo-notice-copy">
                  <AccessibleText as="span">{item.title}</AccessibleText>
                  <AccessibleText as="span" className="photo-notice-meta">{welfareMeta(item)}</AccessibleText>
                </span>
                <span className="photo-notice-view">보기</span>
              </button>
            )}
          />
          {pages > 1 ? (
            <div className="photo-notice-pager">
              <HelpPress className="photo-notice-page" label="이전" disabled={safePage <= 0} onActivate={() => setPage((current) => Math.max(0, current - 1))} />
              <AccessibleText className="photo-notice-page-label">{`${safePage + 1} / ${pages}쪽`}</AccessibleText>
              <HelpPress className="photo-notice-page" label="다음" disabled={safePage >= pages - 1} onActivate={() => setPage((current) => Math.min(pages - 1, current + 1))} />
            </div>
          ) : null}
        </div>
      ) : null}
    </NoticeShell>
  );
}

export default function WelfareScreen({ mode = 'list', fontSizeMode, onToggleFontSize }) {
  if (mode === 'detail') {
    return <WelfareDetail fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
  }
  if (mode === 'search') {
    return <WelfareSearch fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />; // 왜(11/16): 복지 검색은 목록(W-01)과 따로 그린다
  }
  return <WelfareList fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}
