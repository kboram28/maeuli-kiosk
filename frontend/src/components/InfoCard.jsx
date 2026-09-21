/*
 * InfoCard — 안내 카드 공통 컴포넌트
 * ─────────────────────────────────────────────
 * B-02(5:42)에 이어 C-05(6:132)에서 두 번째 사용 → 공통 부품으로 추출.
 * 카드 전체에만 data-geometry-lock.
 * props:
 *   nodeId - Figma 노드 ID
 *   title  - 카드 제목
 *   lines  - 설명 문구 문자열 배열
 *   label  - aria-label (기본 '안내')
 */
import AccessibleText from '../AccessibleText';

export default function InfoCard({ nodeId, title, lines = [], label = '안내' }) {
  return (
    <section className="info-card" data-node-id={nodeId} data-geometry-lock aria-label={label}>
      <AccessibleText className="info-title">{title}</AccessibleText>
      {lines.map((line) => (
        <AccessibleText key={line}>{line}</AccessibleText>
      ))}
    </section>
  );
}
