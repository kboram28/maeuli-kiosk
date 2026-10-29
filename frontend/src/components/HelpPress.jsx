import AccessibleText from '../AccessibleText';
import usePressFeedback from '../usePressFeedback';

export default function HelpPress({ className, label, disabled, onActivate, children }) {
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
      {/* 왜: [직접 입력하기] 버튼은 글자 뒤에 자판 그림(KeypadIcon)이 붙는다 */}
      {children || null}
    </button>
  );
}
