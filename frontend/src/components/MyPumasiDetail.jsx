import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequest, getMyHelpApplications, cancelHelpApplication } from '../api/kiosk';
import { helpCancelErrorView } from '../kiosk/face/helpCancelError';
import { matchHelpApplication, pumasiCancelNote, pumasiConfirmCopy, pumasiDetailLines, pumasiRecruitLines } from '../kiosk/face/pumasiDetail';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';

function ErrorCard({ view, onClose }) {
  useSpokenLines(true, [view.title, view.guide]);
  return (
    <CommonUiLayer>
      <div className="home-modal common-ui-popup" role="dialog" aria-modal="true" aria-labelledby="my-pumasi-error-title">
        <AccessibleText id="my-pumasi-error-title" className="home-modal-title">{view.title}</AccessibleText>
        <AccessibleText className="home-modal-guide">{view.guide}</AccessibleText>
        <div className="common-modal-actions is-single">
          <HelpPress className="notice-primary" label="닫기" onActivate={onClose} />
        </div>
      </div>
    </CommonUiLayer>
  );
}

// recruitId: 내 품앗이(E-10) 「내가 모집한 일」에서 열 때 그 모집 번호. 있으면 내 지원을 찾지 않고 모집 내용만 보여 준다(취소 버튼 없음).
export default function MyPumasiDetail({ row, recruitId = null, backRef, onClose, onCancelled }) {
  const [phase, setPhase] = useState('load');
  const [detail, setDetail] = useState(null);
  const [application, setApplication] = useState(null);
  const [errorView, setErrorView] = useState(null);
  const lockRef = useRef(false);
  const lines = detail ? (recruitId ? pumasiRecruitLines(detail) : pumasiDetailLines(detail, application)) : [];
  // 왜(11/19): 내가 모집한 일은 신청 취소 대상이 아니다 — 취소 안내·버튼을 그리지 않는다.
  const note = detail && !recruitId ? pumasiCancelNote(application, detail) : { canCancel: false, text: '' };
  const confirm = phase === 'confirm' ? pumasiConfirmCopy(detail, application) : null;
  const statusLine = lines.find((line) => line.key === 'status');
  const dateLine = lines.find((line) => line.key === 'date');
  const title = detail?.task || row?.title || '';

  useSpokenLines(phase === 'ready' && !errorView, [title, dateLine?.value || '', statusLine?.value || '', note.text].filter(Boolean));
  useSpokenLines(phase === 'confirm', confirm ? [confirm.title, confirm.body] : []);

  useEffect(() => {
    let gone = false;
    setPhase('load');
    // 왜(11/19): 모집한 일은 내 지원 목록에 없다 — 모집 번호로 상세만 받는다.
    const load = recruitId
      ? getHelpRequest(recruitId).then((next) => {
        if (gone) return;
        setApplication(null);
        setDetail(next);
        setPhase('ready');
      })
      : getMyHelpApplications({ limit: 50 })
        .then(async (data) => {
          const mine = matchHelpApplication(data?.items, row);
          if (!mine?.help_request_id) throw new Error('NO_HELP');
          const next = await getHelpRequest(mine.help_request_id);
          if (gone) return;
          setApplication(mine);
          setDetail(next);
          setPhase('ready');
        });
    load.catch((err) => {
      if (gone) return;
      if (err?.code === 'SESSION_INVALID') return;
      setPhase('fail');
    });
    return () => { gone = true; };
  }, [row, recruitId]);

  useEffect(() => {
    if (!backRef) return undefined;
    backRef.current = () => {
      if (errorView) {
        setErrorView(null);
        setPhase('ready');
        return true;
      }
      if (phase === 'confirm') {
        setPhase('ready');
        return true;
      }
      onClose();
      return true;
    };
    return () => { backRef.current = null; };
  }, [backRef, errorView, onClose, phase]);

  const confirmCancel = async () => {
    if (lockRef.current || !application?.application_id) return;
    lockRef.current = true;
    try {
      await cancelHelpApplication(application.application_id, { reason: null });
      onCancelled();
      announce(['신청을 취소했어요'], { caption: false, listenAfter: false });
    } catch (err) {
      const view = helpCancelErrorView(err);
      if (!view) return;
      setErrorView(view);
      setPhase('ready');
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <>
      {/* 왜(11/18): 내용 보기 팝업 — [메뉴]가 이 팝업 위에 보이게 한다 (allow-menu). 아래 신청 취소 확인은 그대로 메뉴를 가린다 */}
      <CommonUiLayer className="allow-menu">
        {/* 왜: 신청 내역 패널은 그대로 두고, 품앗이 상세만 그 위에 띄운다. */}
        <div
          className="my-pumasi-detail"
          role="dialog"
          aria-modal="true"
          aria-label={title || '품앗이 상세'}
          inert={phase === 'confirm' || errorView ? '' : undefined}
        >
          {phase === 'load' ? <AccessibleText className="my-pumasi-title">불러오고 있어요</AccessibleText> : null}
          {phase === 'fail' ? (
            <>
              <AccessibleText className="my-pumasi-title">내용을 불러오지 못했어요.</AccessibleText>
              <div className="my-pumasi-actions is-single">
                <HelpPress className="recruit-next" label="닫기" onActivate={onClose} />
              </div>
            </>
          ) : null}
          {phase === 'ready' || phase === 'confirm' ? (
            <>
              <AccessibleText className="my-pumasi-title">{title}</AccessibleText>
              <dl className="my-pumasi-lines">
                {lines.map((line) => (
                  <div className="my-pumasi-line" key={line.key}>
                    <dt><AccessibleText as="span">{line.label}</AccessibleText></dt>
                    <dd><AccessibleText as="span" className={line.key === 'status' ? (line.past ? 'is-past' : 'is-on') : ''}>{line.value}</AccessibleText></dd>
                  </div>
                ))}
              </dl>
              {note.text ? (
                <AccessibleText className={`my-pumasi-note${note.canCancel ? ' is-open' : ''}`}>{note.text}</AccessibleText>
              ) : null}
              <div className={`my-pumasi-actions${note.canCancel ? '' : ' is-single'}`}>
                <HelpPress className="recruit-next" label="닫기" onActivate={onClose} />
                {note.canCancel ? (
                  <HelpPress className="recruit-next my-pumasi-cancel" label="신청 취소" onActivate={() => setPhase('confirm')} />
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </CommonUiLayer>
      {phase === 'confirm' && confirm ? (
        <CommonUiLayer>
          <div className="home-modal common-ui-popup" role="dialog" aria-modal="true" aria-labelledby="my-pumasi-cancel-title">
            <AccessibleText id="my-pumasi-cancel-title" className="home-modal-title">{confirm.title}</AccessibleText>
            <AccessibleText className="home-modal-guide">{confirm.body}</AccessibleText>
            <div className="common-modal-actions">
              <HelpPress className="notice-ghost common-outline" label="아니요" onActivate={() => setPhase('ready')} />
              <HelpPress className="notice-primary is-stop" label="네, 취소할래요" onActivate={confirmCancel} />
            </div>
          </div>
        </CommonUiLayer>
      ) : null}
      {errorView ? <ErrorCard view={errorView} onClose={() => setErrorView(null)} /> : null}
    </>
  );
}
