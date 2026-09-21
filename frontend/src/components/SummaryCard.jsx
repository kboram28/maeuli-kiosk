/*
 * SummaryCard — '확인 요약' 카드 공통 컴포넌트
 * ─────────────────────────────────────────────
 * B-03(5:66)에 이어 B-05(5:129)에서 두 번째 사용 → 공통 부품으로 추출.
 * 카드 전체에만 data-geometry-lock. 행에는 붙이지 않는다
 * (그래야 제목·항목·내용이 같은 비율로 커진다).
 * props:
 *   nodeId - Figma 노드 ID (카드 전체)
 *   title  - 카드 제목 (예: '지금까지 들은 내용')
 *   rows   - [{ nodeId, label, value }] (항목 이름은 폭 250 고정 + 한 줄)
 *   label  - aria-label (기본 '확인 요약')
 */
import AccessibleText from '../AccessibleText';

export default function SummaryCard({ nodeId, title, rows = [], label = '확인 요약' }) {
  return (
    <section className="summary-card" data-node-id={nodeId} data-geometry-lock aria-label={label}>
      <AccessibleText className="summary-title">{title}</AccessibleText>
      {rows.map((row) => (
        <div className="summary-row" data-node-id={row.nodeId} key={row.nodeId || row.label}>
          <AccessibleText className="summary-label">{row.label}</AccessibleText>
          <AccessibleText className="summary-value">{row.value}</AccessibleText>
        </div>
      ))}
    </section>
  );
}
