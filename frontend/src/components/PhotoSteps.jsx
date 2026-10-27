import stepArrow from '../assets/photo/step-arrow.svg';
import stepCheck from '../assets/photo/step-check.svg';

// 회원가입과 물품 고르기가 같은 단계 공을 쓴다. 글자만 받아서 모양은 그대로 둔다.
const SIGNUP_STEP_LABELS = ['이름·생년월일', '성별·연락처', '비밀번호'];

function StepMark({ n, label, state }) {
  return (
    <div className={`photo-step is-${state}`}>
      <span className="photo-step-ball">{n}</span>
      {state === 'done' ? <img className="photo-step-check" src={stepCheck} alt="" /> : null}
      <b>{label}</b>
    </div>
  );
}

export function PhotoSteps({ labels, step, className = '', ariaLabel }) {
  return (
    <div className={`photo-steps${className ? ` ${className}` : ''}`} aria-label={ariaLabel || `${labels[step - 1] || ''} ${step}단계`}>
      {labels.map((label, index) => {
        const n = index + 1;
        // 지금 단계보다 앞은 끝, 같으면 현재, 뒤는 다음이다.
        const state = step > n ? 'done' : step === n ? 'now' : 'next';
        return (
          <span className="signup-step" key={label}>
            {index > 0 ? <img className="photo-step-arrow" src={stepArrow} alt="" width="80" height="160" /> : null}
            <StepMark n={String(n)} label={label} state={state} />
          </span>
        );
      })}
    </div>
  );
}

export function SignupSteps({ step }) {
  // 회원가입 문구와 접근 이름은 빼기 전과 같다.
  return <PhotoSteps labels={SIGNUP_STEP_LABELS} step={step} className="signup-steps" ariaLabel={`회원가입 ${step}단계`} />;
}
