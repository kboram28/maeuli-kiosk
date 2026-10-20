import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getWelfareProgram, getWelfarePrograms } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { toKoreanDate } from '../helpFormat';
import { WELFARE_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';
// RUN064 복지소식 — 분류 심볼(하트) · 목록 줄 문서 심볼
import catWelfare from '../assets/photo/cat-welfare.svg';
import rowDoc from '../assets/photo/row-doc.svg';

function periodText(start, end) {
  const from = start ? toKoreanDate(start) : '';
  const to = end ? toKoreanDate(end) : '';
  if (from && to) return `${from} ~ ${to}`;
  return from || to;
}

function DetailRow({ label, value }) {
  if (!value) return null;
  return (
    <div className="welfare-row">
      <AccessibleText className="welfare-label">{label}</AccessibleText>
      <AccessibleText className="welfare-value">{value}</AccessibleText>
    </div>
  );
}

function WelfareList({ fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 복지 정보를 불러오지 못했어요.']);
  const [reloadKey, setReloadKey] = useState(0);
  const [page, setPage] = useState(0);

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

  const openProgram = (item) => {
    window.sessionStorage.setItem(WELFARE_ID_KEY, item.program_id);
    goToScreen('W-02');
  };

  const empty = !failed && items && items.length === 0;
  const rows = items || [];
  const pages = Math.max(1, Math.ceil(rows.length / 3));
  const safePage = Math.min(page, pages - 1);
  const slice = rows.slice(safePage * 3, safePage * 3 + 3);

  return (
    <NoticeShell
      screen="W-01"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title="복지소식"
      guide="도움받을 수 있는 소식을 확인해요."
      shiftWelcome
      tone={failed || empty ? 'paper' : 'board'}
      overlay={<img className="photo-cat-icon" src={catWelfare} alt="" />}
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
          <div className="photo-notice-rows">
            {slice.map((item) => (
              <button
                type="button"
                className="photo-notice-row"
                key={item.program_id}
                onClick={() => openProgram(item)}
              >
                <img className="notice-row-icon" src={rowDoc} alt="" />
                {/* 시안: 제목 44 + 「신청 기간」 2줄 (40 Bold) */}
                <span className="welfare-row-text">
                  <AccessibleText as="span" className="welfare-row-title">{item.title}</AccessibleText>
                  {item.application_start || item.application_end ? (
                    <AccessibleText as="span" className="welfare-row-period">{`신청 기간\n${periodText(item.application_start, item.application_end)}`}</AccessibleText>
                  ) : null}
                </span>
                <span className="photo-notice-view">보기</span>
              </button>
            ))}
          </div>
          <div className="photo-notice-pager">
            <HelpPress className="photo-notice-page" label="이전" disabled={safePage <= 0} onActivate={() => setPage((current) => Math.max(0, current - 1))} />
            <AccessibleText className="photo-notice-page-label">{`${safePage + 1} / ${pages}쪽`}</AccessibleText>
            <HelpPress className="photo-notice-page" label="다음" disabled={safePage >= pages - 1} onActivate={() => setPage((current) => Math.min(pages - 1, current + 1))} />
          </div>
        </div>
      ) : null}
    </NoticeShell>
  );
}

function WelfareDetail({ fontSizeMode, onToggleFontSize }) {
  const [item, setItem] = useState(null);
  const [failed, setFailed] = useState(false);
  useSpokenLines(failed, ['잠시 문제가 생겼어요', '지금은 복지 정보를 불러오지 못했어요.']);

  useEffect(() => {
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
    return () => { alive = false; };
  }, []);

  return (
    <NoticeShell
      screen="W-02"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      title="복지소식"
      guide="도움받을 수 있는 소식을 확인해요."
      tone="paper"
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
          <DetailRow label="신청 기간" value={periodText(item.application_start, item.application_end)} />
          <DetailRow label="신청 방법" value={item.how_to_apply} />
          <DetailRow label="문의 기관" value={item.contact_org} />
          <DetailRow label="전화" value={item.contact_phone} />
          <DetailRow label="장소" value={item.contact_place} />
          <DetailRow label="쉽게 말하면" value={item.target_summary} />
          {item.as_of ? (
            <AccessibleText className="welfare-asof">{`기준 ${toKoreanDate(item.as_of)}`}</AccessibleText>
          ) : null}
          <HelpPress className="notice-ghost" label="목록으로" onActivate={() => goToScreen('W-01')} />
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
