// S-35r 맞춤 안내 [바꾸기] 팝업 두 장 (11/25 · Figma P-21 2504:21551 · P-22 2504:21605)
// - P-21 동의 먼저: 「맞춤 복지 안내를 받을까요?」 [아니요] [네, 받을래요] — 이번 세션에 동의가 없을 때만
// - P-22 답 고르기: 예 · 아니오 · 모름 (지금 답 표시) · [그만두기] — 누르면 바로 저장
// 둘 다 묻는 팝업이라 공통 흐림막(CommonUiLayer)을 쓰고 [메뉴]보다 위에 둔다(allow-menu 안 붙임).
// 개인정보라 말로는 답을 받지 않는다(10/29 결정) — 화면 글만 읽어 준다.
import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import { FACT_ANSWERS } from '../kiosk/face/welfareFacts';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';

// P-21 회색 상자 네 줄 (Figma 글 그대로)
const CONSENT_LINES = [
  '· 쓰는 정보 · 혼자 사는지, 농사를 짓는지',
  '· 쓰는 곳 · 맞춤 복지 안내에만 써요',
  '· 보관 · 그만 받겠다고 하실 때까지',
  '· 안 받아도 복지 목록은 그대로 볼 수 있어요',
];
const CONSENT_TITLE = '맞춤 복지 안내를 받을까요?';
const CONSENT_BODY = '혼자 사시는지, 농사를 지으시는지 알려 주시면 받을 수 있는 복지를 골라 드려요.';
const PICK_GUIDE = '맞는 답을 눌러 주세요. 누르면 바로 저장돼요.';
const TOUCH_ONLY = '옆 사람이 들을 수 있어서 말로는 답을 받지 않아요.';

/** P-21 동의 먼저. error 면 본문 대신 다시 눌러 달라는 문장 (시안 없음 — 저장 실패 공통 문장) */
export function WelfareConsentPopup({ open, busy, error, onNo, onYes }) {
  const body = error ? '저장하지 못했어요. 다시 눌러 주세요.' : CONSENT_BODY;
  useSpokenLines(open, [CONSENT_TITLE, body]);
  if (!open) return null;
  return (
    <CommonUiLayer>
      <div className="wf-pop is-consent" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="wf-consent-title">
        <AccessibleText id="wf-consent-title" className="wf-pop-title">{CONSENT_TITLE}</AccessibleText>
        <AccessibleText className={`wf-pop-body${error ? ' is-error' : ''}`}>{body}</AccessibleText>
        <div className="wf-pop-box">
          {CONSENT_LINES.map((line) => <AccessibleText key={line} className="wf-pop-box-line">{line}</AccessibleText>)}
        </div>
        <div className="wf-pop-pair">
          <HelpPress className="wf-btn is-outline" label="아니요" disabled={busy} onActivate={onNo} />
          <HelpPress className="wf-btn is-main" label="네, 받을래요" disabled={busy} onActivate={onYes} />
        </div>
      </div>
    </CommonUiLayer>
  );
}

/** P-22 답 고르기. current = 'yes'|'no'|'unknown' (지금 답 표시) */
export function WelfareAnswerPopup({ fact, current, busy, onPick, onCancel }) {
  const open = Boolean(fact);
  useSpokenLines(open, fact ? [fact.label, PICK_GUIDE] : []);
  if (!open) return null;
  return (
    <CommonUiLayer>
      <div className="wf-pop is-pick" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="wf-pick-title">
        <AccessibleText id="wf-pick-title" className="wf-pop-title">{fact.label}</AccessibleText>
        <AccessibleText className="wf-pop-body">{PICK_GUIDE}</AccessibleText>
        <div className="wf-pop-answers">
          {FACT_ANSWERS.map((a) => (
            <HelpPress
              key={a.id}
              className={`wf-btn is-answer${current === a.id ? ' is-current' : ''}`}
              label={a.label}
              disabled={busy}
              onActivate={() => onPick(a.id)}
            >
              {/* Figma 「지금 답」 알약 — 저장된 답 버튼에만 */}
              {current === a.id ? <AccessibleText as="span" className="wf-now">지금 답</AccessibleText> : null}
            </HelpPress>
          ))}
        </div>
        <HelpPress className="wf-btn is-quiet" label="그만두기" disabled={busy} onActivate={onCancel} />
        <AccessibleText className="wf-pop-note">{TOUCH_ONLY}</AccessibleText>
      </div>
    </CommonUiLayer>
  );
}
