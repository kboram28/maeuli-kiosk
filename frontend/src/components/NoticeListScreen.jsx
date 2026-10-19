import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getNotices, getWelfarePrograms } from '../api/kiosk';
import { goIfMember, isMember } from '../guestAccess';
import { NOTICE_ID_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import { useSpokenLines } from '../kiosk/speech/announce';
import NoticeShell from './NoticeShell';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서
import { isVillageNotice } from '../kiosk/notice/noticeOrigin';
import HelpPress from './HelpPress';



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

function NoticeRow({ title, locked, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`photo-notice-row${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <IconDoc />
      <AccessibleText as="span">{title}</AccessibleText>
      {locked ? <span className="notice-lock">본인 확인</span> : <span className="photo-notice-view">보기</span>}
    </button>
  );
}

const PAGE_SIZE = 3; // 시안 한 쪽에 카드 3장. RUN050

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

function NoticeState({ failed, onRetry }) {
  // 불러오기 실패 문장만 읽는다. 공지 목록 내용은 읽지 않는다.
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 공지를 불러오지 못했어요.', '잠시 뒤 다시 시도해 주세요.']);
  if (failed) {
    return (
      <div className="notice-state">
        <IconMegaphone />
        <AccessibleText className="notice-state-title">잠시 문제가 생겼어요</AccessibleText>
        <AccessibleText className="notice-state-body">지금은 공지를 불러오지 못했어요.{'\n'}잠시 뒤 다시 시도해 주세요.</AccessibleText>
        <div className="notice-state-actions">
          <HelpPress className="notice-ghost" label="처음으로" onActivate={() => goToScreen('A-05')} />
          <HelpPress className="notice-primary" label="다시 불러오기" onActivate={onRetry} />
        </div>
      </div>
    );
  }
  return (
    <div className="notice-state">
      <IconMegaphone />
      <AccessibleText className="notice-state-title">아직 새 공지가 없어요</AccessibleText>
      <AccessibleText className="notice-state-body">새 소식이 오면 여기에 보여 드려요</AccessibleText>
      <HelpPress className="notice-primary" label="처음으로" onActivate={() => goToScreen('A-05')} />
    </div>
  );
}

const SCREEN = {
  menu: { code: 'C-01', label: '공지 분류' },
  office: { code: 'C-06', label: '지자체 공지' },
  village: { code: 'C-07', label: '마을 이장 공지' },
};

export default function NoticeListScreen({ mode = 'menu', fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState(null);
  const [welfareLead, setWelfareLead] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setWelfareLead(null);
    setFailed(false);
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
    setPage(0); // 목록이 바뀌면 1쪽으로 돌아간다.
  }, [mode, items]);

  const member = isMember();
  const locked = (item) => Boolean(item.member_only) && !member;

  const openNotice = (item) => {
    window.sessionStorage.setItem(NOTICE_ID_KEY, item.notice_id);
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(item.version_no));
    if (locked(item)) {
      goIfMember('C-02');
      return;
    }
    goToScreen('C-02');
  };

  const openWelfare = (item) => {
    if (!item?.program_id) return;
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    goToScreen('W-02');
  };

  const list = items ?? [];
  // 이장님 공지는 origin 으로만 가른다. 주제(category)가 LOCAL 이어도 지자체 쪽에 둔다.
  const officeItems = list.filter((item) => !isVillageNotice(item));
  const villageItems = list.filter(isVillageNotice);
  const empty = !failed && items && items.length === 0;
  const screen = SCREEN[mode] || SCREEN.menu;
  const retry = () => setReloadKey((key) => key + 1);

  const paged = (rows) => {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const safePage = Math.min(page, pages - 1);
    const slice = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
    return (
      <div className="photo-notice-board">
        <div className="photo-notice-rows">
          {slice.map((item) => (
            <NoticeRow
              key={item.notice_id}
              title={item.title}
              locked={locked(item)}
              onActivate={() => openNotice(item)}
            />
          ))}
        </div>
        <NoticePager
          page={safePage}
          pages={pages}
          onPrev={() => setPage((current) => Math.max(0, current - 1))}
          onNext={() => setPage((current) => Math.min(pages - 1, current + 1))}
        />
      </div>
    );
  };

  let body = null;
  if (failed) body = <NoticeState failed onRetry={retry} />;
  else if (empty) body = <NoticeState onRetry={retry} />;
  else if (items && mode === 'menu') {
    body = (
      <div className="notice-list">
        <section className="notice-group">
          <GroupTitle icon={<IconOffice />} title="지자체 공지" onOpen={() => goToScreen('C-06')} />
          {officeItems[0] ? (
            <NoticeRow
              title={officeItems[0].title}
              locked={locked(officeItems[0])}
              onActivate={() => openNotice(officeItems[0])}
            />
          ) : (
            <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
          )}
        </section>
        <section className="notice-group">
          <GroupTitle icon={<IconSpeaker />} title="마을 이장 공지" onOpen={() => goToScreen('C-07')} />
          {villageItems[0] ? (
            <NoticeRow
              title={villageItems[0].title}
              locked={locked(villageItems[0])}
              onActivate={() => openNotice(villageItems[0])}
            />
          ) : (
            <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
          )}
        </section>
        <section className="notice-group">
          <GroupTitle icon={<IconSpeaker />} title="복지정보" onOpen={() => goToScreen('W-01')} />
          {welfareLead ? (
            <NoticeRow title={welfareLead.title} onActivate={() => openWelfare(welfareLead)} />
          ) : (
            <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
          )}
        </section>
      </div>
    );
  }   else if (items && mode === 'office') {
    // 그 분류에 공지가 없으면 빈 목록 화면(S-04e)을 연다.
    body = officeItems.length === 0
      ? <NoticeState onRetry={retry} />
      : paged(officeItems);
  } else if (items && mode === 'village') {
    body = villageItems.length === 0
      ? <NoticeState onRetry={retry} />
      : paged(villageItems);
  }

  const guest = !member;
  const heading = mode === 'office'
    ? '지자체 소식'
    : mode === 'village'
      ? '마을 이장 공지'
      : '공지 목록';
  const guide = guest ? '보고 싶은 소식을 눌러주세요.' : '소식을 누르면 자세히 볼 수 있어요.';

  return (
    <NoticeShell
      screen={screen.code}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title={heading}
      guide={guide}
      shiftWelcome={mode !== 'menu'}
      tone={failed || empty ? 'paper' : (mode === 'menu' ? 'stack' : 'board')}
      note={guest && mode === 'menu' ? '자세히 보기와 신청은\n로그인 후 이용할 수 있어요.' : null}
    >
      {body}
    </NoticeShell>
  );
}
