import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { deleteFaceRegistration } from '../api/kiosk';
import { reopenIdentity } from '../guestAccess';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { lineCopy } from '../kiosk/face/faceMessages';
import { myInfoView } from '../kiosk/face/myInfoView';
import { planPinRequired } from '../kiosk/face/pinRequired';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { usesSideMenu } from '../kiosk/menu/sideMenu';
import { AFTER_LOGIN_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import FaceDeletePopup from './FaceDeletePopup';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-09 내 정보. 얼굴 다시 등록·지우기는 번호로 확인한 세션에서만 연다.
function IconCheck() {
  return (
    <svg className="confirm-check" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" strokeWidth="5.2" />
      <path d="M38 62l16 16 28-34" fill="none" stroke="currentColor" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function MyInfoScreen({ fontSizeMode, onToggleFontSize }) {
  const [registered, setRegistered] = useState(() => window.sessionStorage.getItem(FACE_REGISTERED_KEY) === 'true');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const isSubmittingRef = useRef(false);
  // 지우기가 403이면 이 값을 FACE 로 바꿔 안내 화면으로 다시 그린다. 10/14
  const [method, setMethod] = useState(() => window.sessionStorage.getItem(IDENTITY_METHOD_KEY));
  const view = myInfoView({ faceOn: FACE_ON, method, registered });
  const pinGuide = lineCopy('PIN_REQUIRED');
  const statusLine = registered ? '얼굴이 등록되어 있어요' : '아직 얼굴을 등록하지 않았어요';

  useEffect(() => {
    if (!window.sessionStorage.getItem(MEMBER_NAME_KEY)) reopenIdentity('A-09');
  }, []);

  useSpokenLines(view !== 'off', [view === 'off' ? '' : statusLine]);
  useSpokenLines(view === 'face-session', [pinGuide.title]);
  useSpokenLines(view === 'off', ['얼굴 인식을 쓰지 않는 기기예요']);

  const goRegister = () => {
    window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-09');
    goToScreen('A-07');
  };

  const confirmDelete = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setDeleteError(false);
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
      const res = await deleteFaceRegistration(sessionId);
      if (res?.registered !== false) throw new Error('FACE_DELETE_FAILED');
      window.sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
      setRegistered(false);
      setDeleteOpen(false);
      announce(['얼굴 등록을 지웠어요'], { caption: false, listenAfter: false });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        setDeleteOpen(false);
        reopenIdentity('A-09');
        return;
      }
      // 서버가 얼굴 세션이라고 했다. 실패 팝업을 띄우지 않고 안내만 바꾼다. 10/14
      const blocked = err instanceof ApiError ? planPinRequired(err) : null;
      if (blocked) {
        setMethod('FACE');
        if (blocked.closePopup) setDeleteOpen(false);
        return;
      }
      setDeleteError(true);
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  // 10/16 내 정보도 하단 바 대신 [메뉴]·[뒤로]. 1085:4076
  const shellClass = usesSideMenu('A-09') ? 'idle-shell is-side-menu' : 'idle-shell';

  return (
    <div className={shellClass}>
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>
      <section className="idle-stage confirm-stage" aria-label="내 정보">
        <div className="confirm-hero">
          <AccessibleText className="confirm-title">내 정보</AccessibleText>
          {view === 'off' ? (
            <AccessibleText className="confirm-guide">얼굴 인식을 쓰지 않는 기기예요</AccessibleText>
          ) : (
            <div className="confirm-card" data-geometry-lock>
              <AccessibleText className="confirm-title">얼굴 등록</AccessibleText>
              {registered ? <span className="face-info-ok"><IconCheck /></span> : null}
              <AccessibleText className={`confirm-guide${registered ? ' face-info-ok' : ''}`}>{statusLine}</AccessibleText>
              {view === 'manage' ? (
                <div className="face-actions">
                  <HelpPress className="notice-secondary" label="다시 등록하기" onActivate={goRegister} />
                  <HelpPress className="notice-secondary" label="지우기" onActivate={() => { setDeleteError(false); setDeleteOpen(true); }} />
                </div>
              ) : null}
              {view === 'register' ? (
                <div className="face-actions">
                  <HelpPress className="notice-primary" label="얼굴 등록하기" onActivate={goRegister} />
                </div>
              ) : null}
              {view === 'face-session' ? (
                // 사진 속임 방지가 없어서 얼굴로 들어온 세션에서는 얼굴을 바꾸지 못하게 한다 — 10/13
                // 같은 세션에서 번호 확인은 409라 버튼 없이 안내만 둔다. 10/14
                <>
                  <AccessibleText className="confirm-guide">{pinGuide.title}</AccessibleText>
                  <AccessibleText className="confirm-guide face-pin-hint">{pinGuide.sub}</AccessibleText>
                </>
              ) : null}
            </div>
          )}
          <HelpPress className="notice-secondary face-alt" label="홈으로" onActivate={() => goToScreen('A-05')} />
        </div>
      </section>
      <FaceDeletePopup
        open={deleteOpen}
        busy={busy}
        error={deleteError}
        onCancel={() => { if (!busy) setDeleteOpen(false); }}
        onConfirm={confirmDelete}
      />
      <KioskBar screen="A-09" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
