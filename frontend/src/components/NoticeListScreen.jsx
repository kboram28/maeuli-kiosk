import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getNotices } from '../api/kiosk';
import { goIfMember, isMember } from '../guestAccess';
import { NOTICE_ID_KEY, NOTICE_VERSION_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import NoticeShell from './NoticeShell';
import { ensureSession } from '../ensureSession';   // 세션 시작은 한 곳에서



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
      <path fill="currentColor" d="M18 52h28l34-24v84L46 88H18V52Z" />
      <path fill="currentColor" d="M52 88h10l8 28H58L52 88Z" />
      <path fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" d="M96 48c14 10 14 34 0 44M108 36c22 16 22 52 0 68" />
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

function isVillageNotice(item) {
  return item?.category?.code === 'LOCAL';
}

function NoticeRow({ title, locked, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`notice-row${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <IconDoc />
      <AccessibleText as="span">{title}</AccessibleText>
      {locked ? <span className="notice-lock">본인 확인</span> : null}
    </button>
  );
}

export default function NoticeListScreen({ fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => getNotices({ limit: 20 }))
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

  const officeItems = items.filter((item) => !isVillageNotice(item));
  const villageItems = items.filter(isVillageNotice);

  return (
    <NoticeShell
      screen="C-01"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label="공지 목록"
    >
      <div className="notice-list">
      <section className="notice-group">
        <div className="notice-group-head">
          <IconOffice />
          <AccessibleText className="notice-group-title">지자체 공지</AccessibleText>
        </div>
        {officeItems.map((item) => (
          <NoticeRow
            key={item.notice_id}
            title={item.title}
            locked={locked(item)}
            onActivate={() => openNotice(item)}
          />
        ))}
        {!failed && officeItems.length === 0 ? (
          <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
        ) : null}
      </section>

      <section className="notice-group">
        <div className="notice-group-head">
          <IconSpeaker />
          <AccessibleText className="notice-group-title">마을이장 공지</AccessibleText>
        </div>
        {villageItems.map((item) => (
          <NoticeRow
            key={item.notice_id}
            title={item.title}
            locked={locked(item)}
            onActivate={() => openNotice(item)}
          />
        ))}
        {!failed && villageItems.length === 0 ? (
          <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
        ) : null}
      </section>
      </div>

      {failed ? (
        <AccessibleText className="notice-empty">공지를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
