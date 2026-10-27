import AccessibleText from '../AccessibleText';
import usePressFeedback from '../usePressFeedback';

// RUN052 아래 버튼 432×128 — 아이콘 56 + 사이 20 + 글 40 Bold, 가운데 정렬
export default function IconButton({ icon, label, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button
      type="button"
      className={`nt-btn nt-btn--icon${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <img src={icon} alt="" />
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}
