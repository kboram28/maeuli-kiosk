/*
 * ChoiceGrid — 선택 버튼 묶음 (2열, 간격 30, 최대 4개)
 * ─────────────────────────────────────────────
 * 묶음 컨테이너에 data-geometry-lock을 붙여 모든 버튼 글씨가
 * 같은 비율로 커지도록 한다 (개별 버튼에는 붙이지 않음).
 * props:
 *   nodeId  - Figma 노드 ID
 *   choices - [{ nodeId, number, label }] 최대 4개
 */
import ChoiceButton from './ChoiceButton';

export default function ChoiceGrid({ nodeId, choices = [] }) {
  return (
    <div className="choice-grid" data-node-id={nodeId} data-geometry-lock role="group" aria-label="선택지">
      {choices.slice(0, 4).map((choice) => (
        <ChoiceButton key={choice.nodeId || choice.number} {...choice} />
      ))}
    </div>
  );
}
