/*
 * NoticeBox — 주황 안내상자 공통 컴포넌트
 * ─────────────────────────────────────────────
 * data-geometry-lock 포함. A-02 privacy-notice / A-04 name-notice 패턴.
 * props:
 *   nodeId  - Figma 노드 ID
 *   label   - aria-label
 *   single  - true면 한 줄 안내 (min-height 150, .notice-box--single)
 *   children - 안내 문구
 */
import AccessibleText from '../AccessibleText';

export default function NoticeBox({ nodeId, label, single = false, children }) {
  const className = single ? 'notice-box notice-box--single' : 'notice-box';

  return (
    <section className={className} data-node-id={nodeId} data-geometry-lock aria-label={label}>
      <AccessibleText>{children}</AccessibleText>
    </section>
  );
}
