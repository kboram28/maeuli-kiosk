/*
 * SpeechBanner — 마을이 말풍선 공통 컴포넌트
 * ─────────────────────────────────────────────
 * data-geometry-lock 포함. 줄바꿈은 children(<br /> 등)으로 받는다.
 * props:
 *   nodeId  - Figma 노드 ID
 *   label   - aria-label (기본 '마을이 안내')
 *   single  - true면 한 줄 말풍선 (min-height 200, .speech-box--single)
 *   children - 말풍선 문구
 */
import AccessibleText from '../AccessibleText';

export default function SpeechBanner({ nodeId, label = '마을이 안내', single = false, children }) {
  const className = single ? 'speech-box speech-box--single' : 'speech-box';

  return (
    <section className={className} data-node-id={nodeId} data-geometry-lock aria-label={label}>
      <AccessibleText>{children}</AccessibleText>
    </section>
  );
}
