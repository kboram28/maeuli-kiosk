// 단계 표시 공통 부품 — 대기 · 현재 · 완료 (Figma 「단계 개별 부품 / 대기·현재·완료」, 11/09)
//  · 대기(wait): 흰 원 + 진한 테두리 + 진한 번호
//  · 현재(now) : 진한 청록 원 + 흰 번호
//  · 완료(done): 회색으로 흐려진 번호 원 + 큰 체크가 오른쪽 위로 겹침
// 쓰는 곳: 품앗이 모집 6단계(HelpRecruitScreen). 얼굴 등록 정면·왼쪽·오른쪽(FaceRegisterScreen)도 같은 모양이라 옮겨 쓸 수 있다.
import AccessibleText from '../AccessibleText';
import stepArrow from '../assets/photo/step-arrow.svg';
import doneCheck from '../assets/photo/step-done-check.svg';
import '../styles/stepProgress.css';

/**
 * 몇 번째 단계가 어떤 상태인지 정한다. 화면 그리기와 떼어 두어 시험하기 쉽게 한다.
 * @param {number} step    이 칸의 단계 번호 (1부터)
 * @param {number} current 지금 단계 번호 (1부터). 단계 수보다 크면 모두 완료
 * @returns {'done'|'now'|'wait'}
 */
export function stepState(step, current) {
  if (step < current) return 'done';
  if (step === current) return 'now';
  return 'wait';
}

// 화면 읽기 프로그램이 읽는 상태 말 — 눈으로 보는 색·체크와 같은 뜻
const STATE_WORD = { done: '끝남', now: '지금 단계', wait: '' };

/**
 * @param {object}   props
 * @param {{label: string}[]} props.steps  단계 이름 목록 (순서대로)
 * @param {number}   props.current         지금 단계 번호 (1부터)
 * @param {'md'|'lg'} [props.size='md']    md = 원 70 (모집 6단계) · lg = 원 96 (얼굴 등록 3단계)
 * @param {boolean}  [props.arrows=false]  단계 사이 → 화살표 (얼굴 등록 시안)
 * @param {string}   [props.ariaLabel='진행 단계']
 * @param {string}   [props.className]     자리(위치·칸 폭)는 쓰는 화면이 이 이름으로 정한다
 */
export default function StepProgress({ steps, current, size = 'md', arrows = false, ariaLabel = '진행 단계', className = '' }) {
  return (
    <ol className={`step-progress step-progress--${size}${className ? ` ${className}` : ''}`} aria-label={ariaLabel}>
      {steps.map(({ label }, index) => {
        const step = index + 1;
        const state = stepState(step, current);
        return (
          <li
            key={label}
            className={`step-progress__item is-${state}`}
            aria-current={state === 'now' ? 'step' : undefined}
            aria-label={[`${step}단계`, label, STATE_WORD[state]].filter(Boolean).join(' ')}
          >
            {/* 화살표는 칸 앞에 붙인다(첫 칸 제외) — 칸 폭은 그대로 두고 화살표만 칸 사이로 뺀다 */}
            {arrows && index > 0 ? <img className="step-progress__arrow" src={stepArrow} alt="" /> : null}
            <span className="step-progress__mark" aria-hidden="true">
              <span className="step-progress__num">{step}</span>
              {/* 완료: 번호는 회색으로 흐리게 남기고 체크를 오른쪽 위로 겹친다 (Figma 시안) */}
              {state === 'done' ? <img className="step-progress__check" src={doneCheck} alt="" /> : null}
            </span>
            <AccessibleText as="span" className="step-progress__label">{label}</AccessibleText>
          </li>
        );
      })}
    </ol>
  );
}
