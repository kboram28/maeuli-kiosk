import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getSessionToken } from '../api/client';
import { getNotices, startSession } from '../api/kiosk';
import { NOTICE_ID_KEY, NOTICE_VERSION_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import NoticeShell from './NoticeShell';

const VILLAGE_ID = 'VLG-YEONGAM-A';

async function ensureSession() {
  if (getSessionToken()) return;
  const res = await startSession({ villageId: VILLAGE_ID });
  if (res?.session_id) {
    window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
  }
}

function IconOffice() {
  return (
    <svg className="notice-group-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12 40V14l12-8 12 8v26" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M20 40v-12h8v12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M20 20h2M26 20h2M20 26h2M26 26h2" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function IconSpeaker() {
  return (
    <svg className="notice-group-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M14 20v10l10-4h6a8 8 0 0 0 0-12h-6L14 20Z" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M36 18c4 3 4 11 0 14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function IconDoc() {
  return (
    <svg className="notice-row-icon" viewBox="0 0 36 36" aria-hidden="true">
      <rect x="8" y="6" width="20" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 14h12M12 20h12M12 26h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function isVillageNotice(item) {
  return item?.category?.code === 'LOCAL';
}

function NoticeRow({ title, onActivate }) {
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

  const openNotice = (item) => {
    window.sessionStorage.setItem(NOTICE_ID_KEY, item.notice_id);
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(item.version_no));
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
      <section className="notice-group">
        <div className="notice-group-head">
          <IconOffice />
          <AccessibleText className="notice-group-title">지자체 공지</AccessibleText>
        </div>
        {officeItems.map((item) => (
          <NoticeRow
            key={item.notice_id}
            title={item.title}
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
            onActivate={() => openNotice(item)}
          />
        ))}
        {!failed && villageItems.length === 0 ? (
          <AccessibleText className="notice-empty">지금 볼 공지가 없어요</AccessibleText>
        ) : null}
      </section>

      {failed ? (
        <AccessibleText className="notice-empty">공지를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
