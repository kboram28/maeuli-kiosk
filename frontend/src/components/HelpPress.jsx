import AccessibleText from '../AccessibleText';
import usePressFeedback from '../usePressFeedback';

export default function HelpPress({ className, label, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });

  return (
    <button
      type="button"
      className={`${className}${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || undefined}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}
