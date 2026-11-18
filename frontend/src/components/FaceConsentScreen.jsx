import { useEffect } from 'react';
import AccessibleText from '../AccessibleText';
import { afterFaceStep } from '../guestAccess';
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

// 11/09 Figma 아이콘 그대로 (공통/얼굴등록동의/쓰는곳_신분확인 · 보관_자물쇠 · 기간_달력 · 불이익없음_보호체크)
// 선 색은 currentColor — 평소 진한 녹색, 읽는 칸(.is-reading)에서는 흰색
const ICON_PATHS = {
  // 쓰는 곳: 신분증 + 사람
  place: [
    'M68 14H28C23.5817 14 20 17.5817 20 22V74C20 78.4183 23.5817 82 28 82H68C72.4183 82 76 78.4183 76 74V22C76 17.5817 72.4183 14 68 14Z',
    'M48 46C53.5228 46 58 41.5228 58 36C58 30.4772 53.5228 26 48 26C42.4772 26 38 30.4772 38 36C38 41.5228 42.4772 46 48 46Z',
    'M32 65C32 47 64 47 64 65',
  ],
  // 보관: 자물쇠 + 열쇠구멍
  keep: [
    'M70 38H26C21.5817 38 18 41.5817 18 46V74C18 78.4183 21.5817 82 26 82H70C74.4183 82 78 78.4183 78 74V46C78 41.5817 74.4183 38 70 38Z',
    'M30 38V26C30 21.2261 31.8964 16.6477 35.2721 13.2721C38.6477 9.89642 43.2261 8 48 8C52.7739 8 57.3523 9.89642 60.7279 13.2721C64.1036 16.6477 66 21.2261 66 26V38',
    'M48 56V66',
  ],
  // 기간: 달력 + 날짜 줄
  period: [
    'M74 20H22C17.5817 20 14 23.5817 14 28V76C14 80.4183 17.5817 84 22 84H74C78.4183 84 82 80.4183 82 76V28C82 23.5817 78.4183 20 74 20Z',
    'M28 12V28M68 12V28M14 40H82M30 56H40M56 56H66M30 70H40',
  ],
  // 불이익 없음: 방패 + 체크
  safe: [
    'M48 10L80 24V48C80 70 62 80 48 86C34 80 16 70 16 48V24L48 10Z',
    'M32 48L43 59L66 34',
  ],
};

function ConsentIcon({ kind }) {
  const paths = ICON_PATHS[kind] || ICON_PATHS.place;
  return (
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      {paths.map((d) => (
        <path key={d} d={d} stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      ))}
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
    // 왜(11/17 선 멘트): 거절 뒤 갈 곳은 가려던 화면·선 멘트·홈 중 하나를 afterFaceStep 이 고른다.
    afterFaceStep();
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
