import { useEffect } from 'react';
import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { setConsentDraft } from '../kiosk/face/consentDraft';
import { useReadAlong } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_DECLINED_KEY, IDENTITY_METHOD_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';

// A-07 생체정보 별도 동의.
// 개인정보보호법 제23조 별도 동의 — 거부 버튼을 약하게 만들면 안 된다.
const ROWS = [
  ['place', '쓰는 곳', '다음부터 얼굴로 본인확인해요.'],
  ['keep', '보관', '얼굴 특징값(얼굴 모양을 바꾼 숫자)만 보관해요. 사진은 저장하지 않아요.'],
  ['period', '기간', '등록을 지우거나 탈퇴할 때까지 보관해요.'],
  ['safe', '불이익 없음', '동의하지 않아도 번호로 모두 이용해요.'],
];

// 읽는 순서: 제목 → 시작 안내 → 항목 4개 → 아래 안내. 줄 번호로 화면 강조를 정한다.
// 11/09 Figma 3099:784 (읽기 시작·1/4~4/4·다 읽음·소리 꺼짐) — 10/21 UI 수정본 「AI가 동의 내용을 읽어드리는 중 · n/4」
const INTRO_LINES = ['얼굴 등록 동의', '동의 내용을 하나씩 읽어드릴게요.'];
const NOTE_LINE = '내 정보에서 등록한 얼굴을 언제든 바꾸거나 지울 수 있어요.';
// 항목은 예전과 같은 소리 문장(괄호 풀이는 소리에서 뺌). 항목 순서 = ROWS 순서여야 강조가 맞는다.
const ROW_SPEECH = [
  '쓰는 곳. 다음부터 얼굴로 본인확인해요.',
  '보관. 얼굴 특징값만 보관해요. 사진은 저장하지 않아요.',
  '기간. 등록을 지우거나 탈퇴할 때까지 보관해요.',
  '불이익 없음. 동의하지 않아도 번호로 모두 이용해요.',
];
const LINES = [...INTRO_LINES, ...ROW_SPEECH, NOTE_LINE];
const FIRST_ROW_LINE = INTRO_LINES.length;
const NOTE_LINE_INDEX = FIRST_ROW_LINE + ROWS.length;

export const CONSENT_GUIDE = {
  reading: 'AI가 동의 내용을 읽어드리는 중',
  done: '내용을 확인하고 골라주세요.',
  // 소리 꺼짐 · 음성 실패 · 중간에 멈춤 · 읽기 전
  quiet: '내용을 확인해주세요.',
};

/**
 * 지금 읽는 줄(line)과 어디까지 읽었는지(reached)로 안내 문구와 강조할 항목을 정한다.
 * - 4개 항목을 다 읽고 아래 안내를 읽기 시작하면 「다 읽음」: 강조 끄고 「내용을 확인하고 골라주세요.」
 * - 항목을 읽는 중이면 그 항목만 강조하고 「… 읽어드리는 중 · n/4」
 * - 제목·시작 안내를 읽는 중이면 강조 없이 「… 읽어드리는 중」
 * - 그 밖(읽기 전·소리 꺼짐·실패·중간에 멈춤)은 강조 없이 「내용을 확인해주세요.」
 */
export function consentReadState(line, reached) {
  if (reached >= NOTE_LINE_INDEX) return { guide: CONSENT_GUIDE.done, row: -1 };
  if (line >= FIRST_ROW_LINE && line < NOTE_LINE_INDEX) {
    const row = line - FIRST_ROW_LINE;
    return { guide: `${CONSENT_GUIDE.reading} · ${row + 1}/${ROWS.length}`, row };
  }
  if (line >= 0 && line < FIRST_ROW_LINE) return { guide: CONSENT_GUIDE.reading, row: -1 };
  return { guide: CONSENT_GUIDE.quiet, row: -1 };
}

export { LINES as CONSENT_LINES };

function ConsentIcon({ kind }) {
  if (kind === 'keep') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <rect x="22" y="42" width="52" height="38" rx="6" fill="none" stroke="currentColor" strokeWidth="6" />
        <path d="M34 42V32a14 14 0 0 1 28 0v10" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'period') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <rect x="16" y="24" width="64" height="56" rx="8" fill="none" stroke="currentColor" strokeWidth="6" />
        <path d="M16 40h64M32 16v16M64 16v16" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'safe') {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true">
        <path d="M48 14l26 10v22c0 18-12 30-26 36-14-6-26-18-26-36V24l26-10z" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
        <path d="M36 48l8 8 16-18" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="34" r="14" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M22 78c4-16 14-24 26-24s22 8 26 24" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export default function FaceConsentScreen({ fontSizeMode, onToggleFontSize }) {
  // 화면 문장 전체를 읽는다. 읽는 줄에 맞춰 항목 강조와 n/4 를 옮긴다. 자동 이동은 없다.
  const { line, reached } = useReadAlong(true, LINES);
  const { guide, row: readingRow } = consentReadState(line, reached);

  useEffect(() => {
    // 주소로 바로 열어도 얼굴 로그인 세션에서는 동의를 받지 않는다.
    if (window.sessionStorage.getItem(IDENTITY_METHOD_KEY) !== 'PIN') {
      goToScreen('A-09', { replace: true });
    }
  }, []);

  const decline = () => {
    const backToInfo = window.sessionStorage.getItem(AFTER_LOGIN_KEY) === 'A-09';
    // 내 정보에서 다시 등록하다 거절하면 이미 등록된 얼굴은 그대로 남는다.
    if (!backToInfo) window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    goToScreen(consumeAfterLogin('A-05'));
  };

  const agree = () => {
    // 동의는 메모리에만 둔다. 등록 화면이 읽고, 끝나면 지운다.
    setConsentDraft(true);
    goToScreen('A-08');
  };

  // 10/16 바깥 틀은 PhotoShell. is-side-menu 는 거기서 붙인다. 1085:4076
  return (
    <PhotoShell
      screen="A-07"
      title="얼굴 등록 동의"
      guide={guide}
      blurBehind
      brandBlur
      hideNote
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <section className="photo-consent-card" data-geometry-lock aria-label="얼굴 등록 동의">
        <div className="photo-consent-rows">
          {ROWS.map(([kind, label, text], index) => (
            <div
              className={`photo-consent-row${index === readingRow ? ' is-reading' : ''}`}
              key={label}
              aria-current={index === readingRow ? 'step' : undefined}
            >
              <span className="photo-consent-icon"><ConsentIcon kind={kind} /></span>
              <p className="photo-consent-text">
                <AccessibleText as="span" className="photo-consent-label">{label}</AccessibleText>
                <AccessibleText as="span">{text}</AccessibleText>
              </p>
            </div>
          ))}
        </div>
        {/* 주민 본인이 내 정보(A-09)에서 고치고 지운다 — 10/13 15:18 결정 */}
        <AccessibleText className="photo-consent-note">{'내 정보에서 등록한 얼굴을\n언제든 바꾸거나 지울 수 있어요.'}</AccessibleText>
        <div className="photo-consent-actions">
          <HelpPress className="photo-teal" label="동의하지 않아요" onActivate={decline} />
          <HelpPress className="photo-teal" label="동의해요" onActivate={agree} />
        </div>
      </section>
    </PhotoShell>
  );
}
