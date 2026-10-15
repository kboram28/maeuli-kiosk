import AccessibleText from '../AccessibleText';
import stepArrow from '../assets/photo/step-arrow.svg';
import stepCheck from '../assets/photo/step-check.svg';
import usePressFeedback from '../usePressFeedback';

// 본인 확인 공통. 단계 1095:4110 · 키패드 1075:4033

function StepMark({ n, label, state }) {
  return (
    <div className={`photo-step is-${state}`}>
      <span className="photo-step-ball">{n}</span>
      {state === 'done' ? <img className="photo-step-check" src={stepCheck} alt="" /> : null}
      <b>{label}</b>
    </div>
  );
}

export function IdentitySteps({ step }) {
  return (
    <div className="photo-steps" aria-label={`본인 확인 ${step}단계`}>
      <StepMark n="1" label="생년월일" state={step > 1 ? 'done' : 'now'} />
      <img className="photo-step-arrow" src={stepArrow} alt="" width="80" height="160" />
      <StepMark n="2" label="비밀번호" state={step > 1 ? 'now' : 'next'} />
    </div>
  );
}

function KeyButton({ className = '', label, onPress, disabled = false, delay = false }) {
  const { pressed, handlers } = usePressFeedback(onPress, { enabled: !disabled && delay });
  return (
    <button
      type="button"
      className={`id-key photo-key${className ? ` ${className}` : ''}${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || undefined}
      onClick={delay ? undefined : onPress}
      {...(delay ? handlers : {})}
    >
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

export function IdentityPad({
  nextLabel,
  nextDisabled,
  busy = false,
  locked = false,
  onDigit,
  onClear,
  onNext,
}) {
  return (
    <div className={`id-pad photo-pad${locked ? ' is-dim' : ''}`}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
        <KeyButton key={key} label={key} disabled={locked} onPress={() => onDigit(key)} />
      ))}
      <KeyButton className="id-key--clear is-clear" label="지우기" disabled={locked} onPress={onClear} />
      <KeyButton className="id-key--zero" label="0" disabled={locked} onPress={() => onDigit('0')} />
      <KeyButton
        className="id-key--next is-next"
        label={busy ? '확인 중' : nextLabel}
        disabled={nextDisabled || busy || locked}
        delay
        onPress={onNext}
      />
    </div>
  );
}

// 비어 있어도 높이를 유지한다. 오류가 생겨도 키패드가 아래로 밀리지 않는다.
export function IdentityErrorLine({ children, bold = false }) {
  return (
    <p className={`photo-id-error${bold ? ' is-bold' : ''}`}>{children || ''}</p>
  );
}
