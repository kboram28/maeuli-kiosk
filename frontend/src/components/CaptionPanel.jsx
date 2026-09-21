import AccessibleText from '../AccessibleText';
import HelpPress from './HelpPress';

export default function CaptionPanel({ lines, fontSizeMode, onToggleFontSize, onClose }) {
  return (
    <div className="caption-sheet" data-geometry-lock role="dialog" aria-label="AI 대화 내용">
      <div className="caption-handle" aria-hidden="true" />
      <div className="caption-head">
        <AccessibleText className="caption-title">AI 대화 내용</AccessibleText>
        <HelpPress className="caption-close" label="닫기" onActivate={onClose} />
      </div>
      <div className="caption-log">
        {lines.map((line, index) => (
          <AccessibleText
            key={`${line.role}-${index}`}
            className={`caption-bubble caption-bubble--${line.role}`}
          >
            {line.text}
          </AccessibleText>
        ))}
      </div>
      <AccessibleText className="caption-hint">위로 밀어 이전 대화를 볼 수 있습니다</AccessibleText>
      <HelpPress
        className={`notice-ghost caption-font${fontSizeMode === 'large' ? ' is-selected' : ''}`}
        label="글씨 크게"
        onActivate={onToggleFontSize}
      />
    </div>
  );
}
