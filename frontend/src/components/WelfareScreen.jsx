import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { addWelfareInterest, getMyApplications, getWelfareProgram, getWelfarePrograms } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { isMember, isSessionEnded, needsIdentity, openIdentityHere } from '../guestAccess';
import { toKoreanDate } from '../helpFormat';
import { welfareRowsFromApplications } from '../kiosk/face/myApplicationRows';
import { WELFARE_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import IconButton from './IconButton';
import iconBookmark from '../assets/photo/icon-bookmark.svg';
import iconOriginal from '../assets/photo/icon-open-original.svg';
import NoticeShell from './NoticeShell';
import PackedRows from './PackedRows';
import { clearVisibleList, setVisibleList } from '../kiosk/ai/screenContext';
import { PAGE_TURN, on } from '../kiosk/events'; // 왜(11/11): 말로 한 쪽 넘김은 목록 [이전]/[다음]과 같은 setPage
import { logger } from '../logging';
import PagedText from './PagedText';
import WelfareInfoPages from './WelfareInfoPages';

// 왜: 제목이 긴 소식이 있어도 스크롤 없이, 글자 손실 없이 모두 보이게. 3장은 한 쪽 최대다.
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

function welfareMeta(item) {
  const day = isoDay(item?.application_end);
  if (!day) return '마감 없음';
  const [, month, date] = day.split('-');
  const when = `${Number(month)}월 ${Number(date)}일`;
  const left = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${kstToday()}T00:00:00Z`)) / 86400000);
  if (left < 0) return `신청 마감 ${when}`;
  if (left === 0) return `신청 마감 ${when} · 오늘 마감`;
  return `신청 마감 ${when} · ${left}일 남음`;
}

function periodText(start, end) {
  const from = start ? toKoreanDate(start) : '';
  const to = end ? toKoreanDate(end) : '';
  if (from && to) return `${from} ~ ${to}`;
  return from || to;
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
      title="복지소식"
      guide="도움받을 수 있는 소식을 확인해요."
      tone="sheet"
    >
      {failed ? (
        <div className="welfare-state">
          <AccessibleText className="welfare-state-title">잠시 문제가 생겼어요</AccessibleText>
          <AccessibleText className="welfare-state-body">지금은 복지 정보를 불러오지 못했어요.</AccessibleText>
          <HelpPress className="notice-ghost" label="목록으로" onActivate={() => goToScreen('W-01')} />
        </div>
      ) : null}
      {item ? (
        <article className="welfare-detail">
          <AccessibleText className="welfare-heading">{item.title}</AccessibleText>
          <AccessibleText className="welfare-kicker">지원 사업</AccessibleText>
          {showSummary ? (
            <>
              <AccessibleText className="nt-label">내용 요약</AccessibleText>
              <PagedText text={item.target_summary || '안내 없음'} voicePaging voiceScreen="W-02" />
            </>
          ) : (
            // 11/09 A안: 이름|내용 한 줄 + 넘치면 쪽 넘김 (Figma S-31p·S-31p2). 값 없는 항목은 줄을 만들지 않는다.
            <WelfareInfoPages
              voicePaging
              voiceScreen="W-02"
              rows={[
                { label: '신청 기간', value: periodText(item.application_start, item.application_end) },
                { label: '신청 방법', value: item.how_to_apply },
                { label: '문의 기관', value: item.contact_org },
                { label: '전화', value: item.contact_phone },
                { label: '장소', value: item.contact_place },
                { label: '쉽게 말하면', value: item.target_summary },
              ]}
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

export default function WelfareScreen({ mode = 'list', fontSizeMode, onToggleFontSize }) {
  if (mode === 'detail') {
    return <WelfareDetail fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
  }
  return <WelfareList fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}
