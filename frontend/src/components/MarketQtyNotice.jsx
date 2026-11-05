import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// ISSUE-017 단순 실패 안내(Front 안 · Figma 없음 — PM 확인·Figma S-19h 가칭 추가 요청). 모양은 S-22d·S-22s 와 같은 공통 팝업 틀.

export default function MarketQtyNotice({ open, title, body, onClose }) {
  const lines = String(body || '').split('\n').map((line) => line.trim()).filter(Boolean);
  // 왜: 제목과 안내만 읽는다. 버튼 글자는 읽지 않는다.
  useSpokenLines(Boolean(open), [title, ...lines]);

  if (!open) return null;

  return (
    <div className="help-dialog-layer" role="presentation">
      {/* 왜: 이 팝업이 떠 있어도 무응답 시간은 계속 센다. 저장 확인 팝업과 같다. */}
      <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="qty-notice-title">
        <AccessibleText id="qty-notice-title" className="home-modal-title">{title}</AccessibleText>
        {/* 왜: 안내 문장의 줄바꿈을 팝업 안에서 그대로 보여 준다. */}
        <AccessibleText className="home-modal-guide" style={{ whiteSpace: 'pre-line' }}>{body}</AccessibleText>
        <div className="common-modal-actions">
          <HelpPress className="notice-primary" label="확인" onActivate={onClose} />
        </div>
      </div>
    </div>
  );
}
