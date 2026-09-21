import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequest, getHelpRequests, getMyHelpApplications, previewHelpApplication, submitHelpApplication } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { dateWithWeekday, slotLabel } from '../helpFormat';
import { HELP_APPLY_KEY, HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpCalendar, { marksFromRequests } from './HelpCalendar';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';

function remainingText(item) {
  const left = Math.max((item.headcount ?? 0) - (item.applied_count ?? 0), 0);
  return `${left}명 남음`;
}

export default function HelpTogetherScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState([]);
  const [detail, setDetail] = useState(null);
  const [preview, setPreview] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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

  useEffect(() => {
    if (mode === 'list' || mode === 'done') return undefined;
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
    if (mode !== 'confirm') return undefined;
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

  const startApply = async () => {
    if (busy || !detail) return;
    setBusy(true);
    setError('');
    try {
      await ensureSession();
      const res = await previewHelpApplication(detail.help_request_id, { requestVersion: detail.request_version });
      window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify(res));
      goToScreen('E-08');
    } catch (err) {
      setError(err?.sentences?.[0] || '지금 신청할 수 없어요. 본인 확인 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const finishApply = async (replaceApplicationId) => {
    if (busy || !detail) return;
    setBusy(true);
    setError('');
    try {
      await ensureSession();
      let replaceId = replaceApplicationId;
      if (preview?.checks?.slot_duplicate && !replaceId) {
        const mine = await getMyHelpApplications({ limit: 20 });
        const existingId = preview?.conflict?.existing?.help_request_id;
        replaceId = mine?.items?.find((item) => item.help_request_id === existingId)?.application_id;
      }
      await submitHelpApplication(detail.help_request_id, {
        requestVersion: detail.request_version,
        replaceApplicationId: replaceId,
      });
      goToScreen('E-09');
    } catch (err) {
      setError(err?.sentences?.[0] || '신청하지 못했어요. 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const marks = marksFromRequests(items);
  const conflict = preview?.checks?.slot_duplicate;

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
          <AccessibleText className="help-section-title">함께할 품앗이를 골라 주세요</AccessibleText>
          {items.map((item) => (
            <button
              key={item.help_request_id}
              type="button"
              className="help-card"
              data-geometry-lock
              onClick={() => openDetail(item)}
            >
              <div className="help-card-top">
                <AccessibleText className="help-card-title">{item.task}</AccessibleText>
                <span className="notice-badge">{remainingText(item)}</span>
              </div>
              <AccessibleText className="help-card-meta">
                {dateWithWeekday(item.work_date)} {slotLabel(item.time_slot?.code)} · {item.place}
              </AccessibleText>
            </button>
          ))}
          {!failed && items.length === 0 ? (
            <AccessibleText className="notice-empty">지금 함께할 품앗이가 없어요</AccessibleText>
          ) : null}
          <HelpCalendar marks={marks} onMine={() => goToScreen('E-10')} />
        </>
      ) : null}

      {mode === 'detail' && detail ? (
        <>
          <div className="notice-detail-head">
            <AccessibleText className="notice-detail-title">{detail.task}</AccessibleText>
            <span className="notice-badge">{remainingText(detail)}</span>
          </div>
          <dl className="notice-fields">
            <div className="notice-field">
              <dt><AccessibleText as="span">날짜</AccessibleText></dt>
              <dd><AccessibleText as="span">{dateWithWeekday(detail.work_date)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">시간</AccessibleText></dt>
              <dd><AccessibleText as="span">{slotLabel(detail.time_slot?.code)}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">장소</AccessibleText></dt>
              <dd><AccessibleText as="span">{detail.place_detail ? `${detail.place} (${detail.place_detail})` : detail.place}</AccessibleText></dd>
            </div>
            <div className="notice-field">
              <dt><AccessibleText as="span">준비물</AccessibleText></dt>
              <dd><AccessibleText as="span">{detail.equipment || '없음'}</AccessibleText></dd>
            </div>
          </dl>
          {detail.other_notes ? <AccessibleText className="notice-note">{detail.other_notes}</AccessibleText> : null}
          {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
          <HelpPress className="notice-primary" label="함께하기" disabled={busy} onActivate={startApply} />
          <HelpPress className="notice-ghost" label="내 품앗이" onActivate={() => goToScreen('E-10')} />
        </>
      ) : null}

      {mode === 'confirm' ? (
        <div className="help-overlay">
          <div className="help-modal" data-geometry-lock>
            <AccessibleText className="help-modal-title">
              {conflict ? '두 품앗이의 시간이 겹쳐요' : '신청 내용을 확인해주세요'}
            </AccessibleText>
            <AccessibleText className="help-modal-note">
              {conflict ? '참여할 품앗이 하나를 골라 주세요' : '맞으면 확인을 눌러 주세요'}
            </AccessibleText>
            {conflict ? (
              <div className="help-conflict">
                <AccessibleText className="help-conflict-item">지금: {preview?.conflict?.existing?.task} · {slotLabel(preview?.conflict?.existing?.time_slot?.code)}</AccessibleText>
                <AccessibleText className="help-conflict-item">바꿀 일: {preview?.conflict?.new?.task} · {slotLabel(preview?.conflict?.new?.time_slot?.code)}</AccessibleText>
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
                  <HelpPress className="notice-ghost" label="그대로 둘래요" onActivate={() => goToScreen('E-07')} />
                  <HelpPress className="notice-primary" label="이걸로 바꿀래요" disabled={busy} onActivate={() => finishApply()} />
                </>
              ) : (
                <>
                  <HelpPress className="notice-ghost" label="고칠래요" onActivate={() => goToScreen('E-07')} />
                  <HelpPress className="notice-primary" label="확인" disabled={busy} onActivate={() => finishApply()} />
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {mode === 'done' ? (
        <div className="help-overlay">
          <div className="help-modal help-modal--center" data-geometry-lock>
            <AccessibleText className="help-modal-title">함께하기로 신청했어요</AccessibleText>
            <AccessibleText className="help-modal-note">내 품앗이에서 다시 볼 수 있어요</AccessibleText>
            <HelpPress className="notice-primary" label="확인" onActivate={() => goToScreen('E-10')} />
          </div>
        </div>
      ) : null}

      {failed ? (
        <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 목록에서 다시 골라 주세요.</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
