import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getNotices, getWelfarePrograms } from '../api/kiosk';
import { goIfMember, isMember } from '../guestAccess';
import { NOTICE_ID_KEY, NOTICE_RETURN_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY, WELFARE_RETURN_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { useSpokenLines } from '../kiosk/speech/announce';
import NoticeShell from './NoticeShell';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서
import { isVillageNotice } from '../kiosk/notice/noticeOrigin';
import { toKoreanDate, weekdayShort } from '../helpFormat';
import HelpPress from './HelpPress';
import PackedRows from './PackedRows';
import { clearVisibleList, setVisibleList } from '../kiosk/ai/screenContext';
import { SEARCH_ROW_NUMBERS, readSearchPage, saveSearchPage } from '../kiosk/search/searchPage'; // 왜(11/16 FE-F09): 상세 갔다 오면 보던 쪽 · 번호 동그라미
import { PAGE_TURN, on } from '../kiosk/events'; // 왜(11/11): 말로 한 쪽 넘김은 [이전]/[다음]과 같은 setPage
import { logger } from '../logging';
import { NEWS_TYPE_LABEL, loadNewsByItems, loadNoticesByIds, readNoticeSearch } from '../kiosk/notice/noticeSearch'; // 왜(11/10): 검색 결과는 저장한 ID 순서대로 불러온다 · 11/16 통합 검색
import { welfareMeta } from './WelfareScreen'; // 왜(11/16 FE-F09): 통합 검색의 복지 줄도 「신청 마감」 줄
// RUN007 마을소식 세 갈래 타일 아이콘 (224) · RUN053/054/064 분류 심볼 (154) · 목록 줄 문서 심볼 (88×96)
import tileOffice from '../assets/photo/tile-office.svg';
import tileVillage from '../assets/photo/tile-village.svg';
import tileWelfare from '../assets/photo/tile-welfare.svg';



function IconOffice() {
  return (
    <svg className="notice-group-icon" viewBox="0 0 140 140" aria-hidden="true">
      <path fill="currentColor" d="M18 52 70 16l52 36v10H18V52Z" />
      <path fill="currentColor" d="M28 66h12v42H28V66Zm24 0h12v42H52V66Zm24 0h12v42H76V66Zm24 0h12v42h-12V66Z" />
      <path fill="currentColor" d="M16 112h108v12H16v-12Z" />
    </svg>
  );
}

function IconSpeaker() {
  return (
    <svg className="notice-group-icon" viewBox="0 0 140 140" aria-hidden="true">
      {/* Figma Icon/mega 확성기 (140×140) — 공지 아이콘 통일 */}
      <g fill="none" stroke="currentColor" strokeWidth="9.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.8 56H42l47.6-30.8v89.6L42 84H16.8V56Z" />
        <path d="M42 56v28" />
        <path d="M28 84l8.4 33.6h14L44.8 84" />
        <path d="M106.4 47.6l16.8-8.4" />
        <path d="M109.2 70h19.6" />
        <path d="M106.4 92.4l16.8 8.4" />
      </g>
    </svg>
  );
}

function IconDoc() {
  return (
    <svg className="notice-row-icon" viewBox="0 0 100 100" aria-hidden="true">
      <path fill="currentColor" d="M28 14h32l16 16v56H28V14Zm32 4v14h14" />
      <path fill="#f5f6f6" d="M40 46h28v6H40v-6Zm0 14h28v6H40v-6Zm0 14h18v6H40v-6Z" />
    </svg>
  );
}

function IconMegaphone() {
  return (
    <svg className="notice-state-icon" viewBox="0 0 140 140" aria-hidden="true">
      <path fill="currentColor" d="M28 52h22l36-26v88L50 88H28V52Z" />
      <path fill="currentColor" d="M58 90h8l10 26H66L58 90Z" />
      <path fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" d="M102 50c12 8 12 32 0 40M114 38c20 14 20 50 0 64" />
    </svg>
  );
}

function IconArrow() {
  return (
    <svg className="notice-row-arrow" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" d="M18 10 32 24 18 38" />
    </svg>
  );
}

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function isoDay(value) {
  const day = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

function daysLeft(day) {
  const today = kstToday();
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

// 목록 줄 아래. 마감 날짜가 있으면 남은 날, 없으면 행사일. 둘 다 없으면 마감 없음.
function noticeMeta(item) {
  const deadline = isoDay(item?.application_deadline);
  if (deadline) {
    const when = `${toKoreanDate(deadline)} (${weekdayShort(deadline)})`;
    const left = daysLeft(deadline);
    if (left < 0) return `마감 ${when}`;
    if (left === 0) return `마감 ${when} · 오늘 마감`;
    return `마감 ${when} · ${left}일 남음`;
  }
  const event = isoDay(item?.event_date);
  if (event) return `마감 없음 · ${toKoreanDate(event)} (${weekdayShort(event)}) 행사`;
  return '마감 없음';
}

function byDeadline(a, b) {
  const rank = (item) => {
    const day = isoDay(item?.application_deadline);
    return day || '9999-99-99';
  };
  return rank(a).localeCompare(rank(b));
}

function searchMeta(item) {
  const source = isVillageNotice(item) ? '마을이장 공지' : '지자체 공지'; // 왜(11/10): 검색 줄은 날짜 앞에 출처를 붙인다
  return (
    <>
      <span className="photo-notice-source">{source}</span>
      {` · ${noticeMeta(item)}`}
    </>
  );
}

function NoticeRow({ title, meta, locked, no = null, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`photo-notice-row is-line${no != null ? ' has-no' : ''}${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      {/* 왜(11/16 FE-F09 (가)안): 검색 결과 번호 동그라미 — AI 가 읽는 번호와 같은 전체 번호 (SEARCH_ROW_NUMBERS 가 켜졌을 때만) */}
      {no != null ? <span className="photo-notice-no">{no}</span> : null}
      <span className="photo-notice-copy">
        <AccessibleText as="span">{title}</AccessibleText>
        <AccessibleText as="span" className="photo-notice-meta">{meta}</AccessibleText>
      </span>
      {/* 시안 RUN050: 비회원이 볼 수 없는 공지는 같은 버튼에 「본인 확인」 */}
      <span className={`photo-notice-view${locked ? ' is-locked' : ''}`}>{locked ? '본인 확인' : '보기'}</span>
    </button>
  );
}

// 왜: 제목이 긴 공지가 있어도 스크롤 없이 보이게. 3장은 한 쪽 최대다. 제목은 최대 2줄·넘치면 「…」(11/16 PM 확정, photo.css)
const NOTICE_PAGE_MAX = 3;

function sameIndexes(left = [], right = []) {
  if (left.length !== right.length) return false;
  return left.every((value, at) => value === right[at]);
}

function NoticePager({ page, pages, onPrev, onNext }) {
  return (
    <div className="photo-notice-pager">
      <HelpPress className="photo-notice-page" label="이전" disabled={page <= 0} onActivate={onPrev} />
      <AccessibleText className="photo-notice-page-label">{`${page + 1} / ${pages}쪽`}</AccessibleText>
      <HelpPress className="photo-notice-page" label="다음" disabled={page >= pages - 1} onActivate={onNext} />
    </div>
  );
}

function GroupTitle({ icon, title, onOpen }) {
  const { pressed, handlers } = usePressFeedback(onOpen);

  return (
    <div className="notice-group-head">
      {icon}
      <AccessibleText className="notice-group-title">{title}</AccessibleText>
      <button
        type="button"
        className={`notice-group-arrow${pressed ? ' is-pressed' : ''}`}
        aria-label={`${title} 전체`}
        data-geometry-lock
        aria-busy={pressed || undefined}
        {...handlers}
      >
        <IconArrow />
      </button>
    </div>
  );
}

// RUN007 마을소식 타일 296×792 (품앗이 홈 RUN008 과 같은 모양)
function NewsTile({ icon, label, caption, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button
      type="button"
      className={`help-tile${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <img className="help-tile-icon" src={icon} alt="" />
      <span>{label}</span>
      <span className="help-tile-caption">{caption}</span>
    </button>
  );
}

function SearchEmpty({ keywords, news = false }) {
  const what = news ? '소식은' : '공지는'; // 왜(11/16 FE-F09): 통합 검색은 지자체·이장·복지를 함께 찾으므로 「소식」 (받침 따라 은·는)
  const title = keywords.length
    ? `지금 볼 수 있는\n'${keywords.join('·')}' ${what} 없어요` // 왜(11/10): 검색 0건(S-04s0)
    : `지금 볼 수 있는\n찾은 ${what} 없어요`;
  return (
    <section className="nt-card nt-card--state">
      <AccessibleText className="nt-title is-pre">{title}</AccessibleText>
      <AccessibleText className="nt-text">{news ? '다른 낱말로 찾거나 마을소식에서 볼 수 있어요' : '다른 낱말로 찾거나 공지 목록에서 볼 수 있어요'}</AccessibleText>
      <HelpPress className="nt-btn" label={news ? '마을소식 보기' : '공지 목록 보기'} onActivate={() => goToScreen('C-01')} />
    </section>
  );
}

function NoticeState({ failed, onRetry }) {
  // 불러오기 실패 문장만 읽는다. 공지 목록 내용은 읽지 않는다.
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 공지를 불러오지 못했어요.', '잠시 뒤 다시 시도해 주세요.']);
  // RUN058 불러오기 실패 — 흰 카드 64,650 · 제목 48 · 설명 2줄 · 버튼 872×110 두 개
  if (failed) {
    return (
      <section className="nt-card nt-card--state">
        <AccessibleText className="nt-title">잠시 문제가 생겼어요</AccessibleText>
        <AccessibleText className="nt-text">{'지금은 공지를 불러오지 못했어요.\n잠시 뒤 다시 시도해 주세요.'}</AccessibleText>
        <HelpPress className="nt-btn" label="다시 불러오기" onActivate={onRetry} />
        <HelpPress className="nt-btn" label="처음으로" onActivate={() => goToScreen('A-05')} />
      </section>
    );
  }
  // RUN057 새 공지 없음
  return (
    <section className="nt-card nt-card--state">
      <AccessibleText className="nt-title">아직 새 공지가 없어요</AccessibleText>
      <AccessibleText className="nt-text">새 소식이 오면 여기에 보여 드려요</AccessibleText>
      <HelpPress className="nt-btn" label="처음으로" onActivate={() => goToScreen('A-05')} />
    </section>
  );
}

const SCREEN = {
  menu: { code: 'C-01', label: '공지 분류' },
  office: { code: 'C-06', label: '지자체 공지' },
  village: { code: 'C-07', label: '마을 이장 공지' },
  search: { code: 'C-08', label: '공지 검색 결과' }, // 왜(11/10): 키워드 검색 결과 화면
};

export default function NoticeListScreen({ mode = 'menu', fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState(null);
  const [welfareLead, setWelfareLead] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);
  const [keywords, setKeywords] = useState([]); // 왜(11/10): 검색 제목·0건 문구에 쓴 낱말
  const [news, setNews] = useState(false); // 왜(11/16 FE-F09 (가)안): 세 분류 통합 검색(searched_items)이면 true — 줄 = { type, id, item }
  const searchSavedAt = useRef(null); // 왜(11/16 FE-F09): 지금 그린 검색의 저장 시각 — 쪽 기록이 같은 검색 것인지 가른다
  const restorePage = useRef(null); // 왜(11/16 FE-F09): 목록이 들어오면 한 번만 되살릴 쪽(0부터)
  const [feedLayout, setFeedLayout] = useState({ pages: 1, shown: NOTICE_PAGE_MAX, indexes: [] });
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
    setWelfareLead(null);
    setFailed(false);
    if (mode === 'search') {
      const saved = readNoticeSearch();
      const words = Array.isArray(saved?.keywords) ? saved.keywords.map(String) : [];
      const ids = Array.isArray(saved?.ids) ? saved.ids : [];
      setKeywords(words);
      searchSavedAt.current = saved?.savedAt ?? null;
      restorePage.current = readSearchPage('C-08', searchSavedAt.current); // 왜(11/16 FE-F09): 같은 검색이면 보던 쪽, 새 검색이면 0
      const newsItems = Array.isArray(saved?.items) ? saved.items : null; // 왜(11/16 FE-F09): items 가 있으면 통합 검색
      setNews(Boolean(newsItems));
      if (!saved || ids.length === 0) {
        setItems([]); // 왜(11/10): 저장이 없거나 ID가 비면 검색 0건 화면
        setFailed(false);
        return () => { alive = false; };
      }
      ensureSession()
        .then(() => (newsItems ? loadNewsByItems(newsItems) : loadNoticesByIds(ids)))
        .then((rows) => {
          if (!alive) return;
          setItems(rows);
          setFailed(false);
        })
        .catch(() => {
          if (!alive) return;
          setFailed(true);
        });
      return () => { alive = false; };
    }
    ensureSession()
      .then(() => Promise.all([
        getNotices({ limit: 20 }),
        mode === 'menu' ? getWelfarePrograms({ limit: 5 }).catch(() => null) : null,
      ]))
      .then(([data, welfare]) => {
        if (!alive) return;
        setItems(data?.items ?? []);
        setWelfareLead(welfare?.items?.[0] || null);
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, [reloadKey, mode]);

  useEffect(() => {
    // 왜(11/16 FE-F09): 검색 결과는 상세에서 [뒤로] 왔을 때 보던 쪽으로. 목록이 다 들어온 뒤 한 번만 쓴다
    if (mode === 'search' && Array.isArray(items) && items.length > 0 && restorePage.current != null) {
      setPage(restorePage.current);
      restorePage.current = null;
    } else {
      setPage(0); // 목록이 바뀌면 1쪽으로 돌아간다.
    }
    setFeedLayout({ pages: 1, shown: NOTICE_PAGE_MAX, indexes: [] });
  }, [mode, items]);

  // 왜(11/16 FE-F09): 쪽을 넘길 때마다(버튼·말 모두) 지금 쪽을 적어 둔다. 목록이 없을 때는 적지 않는다
  useEffect(() => {
    if (mode !== 'search' || !Array.isArray(items) || items.length === 0) return;
    saveSearchPage('C-08', searchSavedAt.current, page);
  }, [mode, items, page]);

  useEffect(() => {
    if (mode !== 'search') return undefined;
    const onRefresh = () => {
      setPage(0); // 왜(11/10): 같은 검색 화면에서 새 결과가 오면 1쪽부터
      setReloadKey((key) => key + 1);
    };
    window.addEventListener('kiosk-notice-search-refresh', onRefresh);
    return () => window.removeEventListener('kiosk-notice-search-refresh', onRefresh);
  }, [mode]);

  const member = isMember();
  const locked = (item) => Boolean(item.member_only) && !member;

  const openNotice = (item) => {
    if (mode === 'search') window.sessionStorage.setItem(NOTICE_RETURN_KEY, 'C-08'); // 왜(11/10): 자세히 보기 [뒤로]가 검색 결과로 돌아온다
    else window.sessionStorage.removeItem(NOTICE_RETURN_KEY); // 왜(11/10): 지자체·이장 목록에서 연 공지는 예전처럼 공지 분류로 돌아간다
    window.sessionStorage.setItem(NOTICE_ID_KEY, item.notice_id);
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(item.version_no));
    if (locked(item)) {
      goIfMember('C-02');
      return;
    }
    goToScreen('C-02');
  };

  // 왜(11/16 FE-F09): 통합 검색에서 연 복지 상세는 [뒤로] 하면 C-08 보던 쪽으로
  const openNewsWelfare = (item) => {
    if (!item?.program_id) return;
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    window.sessionStorage.setItem(WELFARE_RETURN_KEY, 'C-08');
    goToScreen('W-02');
  };

  const openWelfare = (item) => {
    if (!item?.program_id) return;
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    goToScreen('W-02');
  };

  // 이장님 공지는 origin 으로만 가른다. 주제(category)가 LOCAL 이어도 지자체 쪽에 둔다.
  const officeItems = useMemo(() => (items ?? []).filter((item) => !isVillageNotice(item)), [items]);
  const villageItems = useMemo(() => (items ?? []).filter(isVillageNotice), [items]);
  // 화면과 AI 에 보내는 ID 가 같은 순서를 쓰도록, 마감 가까운 순 정렬은 여기서만 한다.
  const ordered = useMemo(() => {
    if (mode === 'search') return items ?? []; // 왜(11/10): 검색은 마감순으로 바꾸지 않는다. searched_ids 순서가 AI 번호다
    const rows = mode === 'office' ? officeItems : mode === 'village' ? villageItems : [];
    return [...rows].sort(byDeadline);
  }, [mode, items, officeItems, villageItems]);
  // 왜(11/16 FE-F09): 통합 검색 줄의 분류 — PackedRows 가 분류 제목 자리와 쪽 나누기에 쓴다
  const newsGroupOf = useCallback((index) => ordered[index]?.type || '', [ordered]);
  const empty = !failed && items && items.length === 0;
  const screen = SCREEN[mode] || SCREEN.menu;
  const retry = () => setReloadKey((key) => key + 1);
  const pages = Math.max(1, feedLayout.pages);
  const safePage = Math.min(page, pages - 1);

  // 말로 쪽 넘기기 — [이전]/[다음] 버튼과 같은 setPage. 끝 쪽이면 범위 제한으로 그대로.
  useEffect(() => {
    if (mode !== 'office' && mode !== 'village' && mode !== 'search') return undefined;
    return on(PAGE_TURN, (event) => {
      const dir = event.detail?.dir === -1 ? -1 : 1;
      setPage((current) => {
        const next = Math.min(pages - 1, Math.max(0, current + dir));
        // 왜(11/11): AI 는 답했는데 화면이 안 움직인 경우를 이 한 줄로 구분한다.
        logger.info('voice_page_turn', { screen: SCREEN[mode].code, dir, from: current, to: next, page_count: pages });
        return next;
      });
    });
  }, [mode, pages]);

  useEffect(() => {
    if (mode !== 'office' && mode !== 'village' && mode !== 'search') return undefined; // 왜(11/10): 검색 결과도 이번 쪽 ID를 보낸다. 0건은 아래서 지운다
    const code = SCREEN[mode].code;
    // 실패·빈 목록이 아니면 이번 쪽에 그린 순번으로 공지 ID 를 고른다. 회원 전용도 화면에 보이므로 빼지 않는다.
    if (!failed && ordered.length > 0) {
      const shown = (feedLayout.indexes || []).filter((index) => ordered[index]);
      if (mode === 'search' && news) {
        // 왜(11/16 FE-F09 AI 회신 4): visible_ids 는 지금처럼, visible_items 에 전체 번호·분류를 더한다. 어긋나면 AI 가 화면 쪽을 따른다
        const visible = shown.map((index) => ({ no: index + 1, type: ordered[index].type, id: String(ordered[index].id) }));
        setVisibleList({ screen: code, ids: visible.map((row) => row.id), items: visible, page: safePage, pageCount: pages });
      } else {
        const ids = shown.map((index) => ordered[index]?.notice_id).filter(Boolean).map(String);
        setVisibleList({ screen: code, ids, page: safePage, pageCount: pages }); // 왜(11/10): AI page 는 0부터. 1쪽을 1로 보내면 백엔드가 한 쪽 밀린다
      }
    } else {
      clearVisibleList(code);
    }
    return () => clearVisibleList(code);
  }, [mode, news, failed, ordered, feedLayout, safePage, pages]);

  const paged = () => {
    const shownCount = feedLayout.shown || Math.min(ordered.length, NOTICE_PAGE_MAX);
    const searchTitle = keywords.length
      ? `'${keywords.join('·')}' 검색 결과 ${ordered.length}건` // 왜(11/10): 건수는 끝난 공지를 뺀 수. 뺀 수는 안내하지 않는다
      : `찾은 ${news ? '소식' : '공지'} ${ordered.length}건`;
    // 왜(11/16 FE-F09 · Figma S-04u): 통합 검색은 분류별 건수를 기준 날짜 줄에 붙인다 (0건 분류는 빼기)
    const newsCounts = news
      ? Object.keys(NEWS_TYPE_LABEL)
        .map((type) => [type, ordered.filter((row) => row.type === type).length])
        .filter(([, count]) => count > 0)
        .map(([type, count]) => `${NEWS_TYPE_LABEL[type].replace(/ (공지|소식)$/, '')} ${count}`)
        .join(' · ')
      : '';
    return (
      // 왜(11/16 FE-F09 · Figma S-04u): 통합 검색은 정보 카드를 줄여 분류 제목이 들어갈 자리를 만든다 (is-news)
      <div className={`photo-notice-board${mode === 'search' && news ? ' is-news' : ''}`}>
        <section className="photo-notice-info" aria-label="이번 쪽 공지">
          <AccessibleText className="photo-notice-info-title">{mode === 'search' ? searchTitle : `이번 쪽 공지 ${shownCount}건`}</AccessibleText>
          <AccessibleText className="photo-notice-info-guide">{mode === 'search' ? (news ? '화면의 번호를 말하면 그 소식을 열어 드려요.' : '말씀드린 순서대로 보여 드려요.') : '마감이 가까운 순서로 보여 드려요.'}</AccessibleText>
          {/* 왜(11/11): 검색 결과(C-08)도 C-06처럼 기준 날짜를 보여 준다 — Figma S-04s 와 같게, 카드 아래가 비어 보이지 않게 */}
          <AccessibleText className="photo-notice-info-asof">{news && newsCounts ? `${newsCounts} · 기준 ${toKoreanDate(kstToday())}` : `기준 ${toKoreanDate(kstToday())}`}</AccessibleText>
        </section>
        <PackedRows
          items={ordered}
          maxPerPage={NOTICE_PAGE_MAX}
          page={safePage}
          className="photo-notice-rows"
          onLayout={onFeedLayout}
          groupOf={mode === 'search' && news ? newsGroupOf : undefined}
          renderRow={(item, index, { head } = {}) => (mode === 'search' && news ? (
            // 왜(11/16 FE-F09 (가)안 · Figma S-04u): 분류 제목(쪽 첫 줄·분류 바뀌는 줄) + 번호 동그라미(전체 번호)
            <div className="news-row-block">
              {head ? (
                <div className="news-group-head">
                  <span className="news-group-bar" aria-hidden="true" />
                  <AccessibleText as="span">{NEWS_TYPE_LABEL[item.type]}</AccessibleText>
                </div>
              ) : null}
              <NoticeRow
                title={item.item.title}
                meta={item.type === 'WELFARE' ? welfareMeta(item.item) : noticeMeta(item.item)}
                locked={item.type !== 'WELFARE' && locked(item.item)}
                no={index + 1}
                onActivate={() => (item.type === 'WELFARE' ? openNewsWelfare(item.item) : openNotice(item.item))}
              />
            </div>
          ) : (
            <NoticeRow
              title={item.title}
              meta={mode === 'search' ? searchMeta(item) : noticeMeta(item)}
              locked={locked(item)}
              no={mode === 'search' && SEARCH_ROW_NUMBERS ? index + 1 : null} // 왜(11/16 FE-F09): 전체 순번이라 2쪽은 4번부터
              onActivate={() => openNotice(item)}
            />
          ))}
        />
        {pages > 1 ? (
          <NoticePager
            page={safePage}
            pages={pages}
            onPrev={() => setPage((current) => Math.max(0, current - 1))}
            onNext={() => setPage((current) => Math.min(pages - 1, current + 1))}
          />
        ) : null}
      </div>
    );
  };

  let body = null;
  if (failed && mode !== 'menu') body = <NoticeState failed onRetry={retry} />;
  else if (empty && mode !== 'menu' && mode !== 'search') body = <NoticeState onRetry={retry} />; // 왜(11/10): 검색 0건은 아래 S-04s0 카드를 쓴다
  else if (mode === 'menu') {
    // RUN007 — 지자체소식 · 마을이장공지 · 복지소식 세 갈래. 목록을 기다리지 않고 바로 보인다.
    body = (
      <>
        <div className="help-tiles-plate" aria-hidden="true" />
        <div className="help-tiles help-tiles--three">
          <NewsTile icon={tileOffice} label="지자체 공지" caption="우리 지역 소식" onActivate={() => goToScreen('C-06')} />
          <NewsTile icon={tileVillage} label="이장 공지" caption="이장님 소식" onActivate={() => goToScreen('C-07')} />
          <NewsTile icon={tileWelfare} label="복지소식" caption="도움받는 소식" onActivate={() => goToScreen('W-01')} />
        </div>
      </>
    );
  } else if (items && mode === 'office') {
    // 그 분류에 공지가 없으면 빈 목록 화면(S-04e)을 연다.
    body = officeItems.length === 0
      ? <NoticeState onRetry={retry} />
      : paged();
  } else if (items && mode === 'village') {
    body = villageItems.length === 0
      ? <NoticeState onRetry={retry} />
      : paged();
  } else if (items && mode === 'search') {
    body = ordered.length === 0 ? <SearchEmpty keywords={keywords} news={news} /> : paged(); // 왜(11/10): 찾은 공지가 0이면 S-04s0
  }

  const guest = !member;
  const stateCard = Boolean(body && (body.type === NoticeState || body.type === SearchEmpty));
  // RUN057·058 빈/실패 카드는 머리글을 「공지 목록」으로. 검색 결과는 「공지 검색 결과」를 유지한다
  const heading = mode === 'search'
    ? (news ? '마을소식 검색 결과' : '공지 검색 결과') // 왜(11/16 FE-F09 · Figma S-04u)
    : stateCard && mode !== 'menu'
      ? '공지 목록'
      : mode === 'office'
        ? '지자체공지'
        : mode === 'village'
          // 왜(11/25 Figma S-04ib): 비로그인 마을이장 공지 목록 머리 제목은 띄어 쓴 「마을 이장 공지」. 로그인 목록(S-04i)은 「마을이장공지」 그대로
          ? (guest ? '마을 이장 공지' : '마을이장공지')
          : '마을소식';
  const guide = mode === 'search'
    ? (news ? '지자체·이장·복지 소식을 함께 찾았어요.' : '말씀하신 낱말이 들어간 소식이에요.')
    : mode === 'menu'
      ? '어떤 소식을 보고 싶으세요?'
      : (guest && mode === 'village' ? '마을의 소식을 확인해요. 「보기」를 누르세요.' : '마을의 소식을 확인해요.');
  const feed = mode !== 'menu' && !stateCard;

  return (
    <NoticeShell
      screen={screen.code}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title={heading}
      guide={guide}
      tone={mode === 'menu' ? 'tiles' : (stateCard ? 'sheet' : 'board')}
      feed={feed}
      note={guest && (mode === 'menu' || feed) ? '자세히 보기와 신청은\n로그인 후 이용할 수 있어요.' : null}
      noteInset={guest && feed}
    >
      {body}
    </NoticeShell>
  );
}
