/*
 * ChoiceButton — 318×318 선택 카드 버튼
 * ─────────────────────────────────────────────
 * Figma 선택 버튼 패턴: 번호(초록 72) + 라벨(44~46) 세로 배치.
 * 버튼 안 글자는 AccessibleText as="span" 사용 (p 금지).
 * 누르면 눌린 모습(.is-pressed)을 300ms 보여준 뒤 kiosk-action 이벤트를 발생시킨다.
 * 눌림 표시 로직은 usePressFeedback 훅이 전부 담당한다 (KioskButton과 공용).
 * detail은 { screen, label } 객체 (useFlowNavigation이 화면 전환에 사용).
 * props:
 *   nodeId - Figma 노드 ID
 *   number - 버튼 번호 ('1'~'4')
 *   label  - 버튼 라벨
 *   onClick - 추가 동작 (선택)
 */
import AccessibleText from '../AccessibleText';
import { getScreenFromUrl } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';

export default function ChoiceButton({ nodeId, number, label, onClick }) {
  // 눌린 모습이 300ms 보인 뒤에 실행되는 실제 동작
  const activate = () => {
    onClick?.();
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: getScreenFromUrl(), label },
    }));
  };

  const { pressed, handlers } = usePressFeedback(activate);

  return (
    <button
      className={`choice-button${pressed ? ' is-pressed' : ''}`}
      type="button"
      data-node-id={nodeId}
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <AccessibleText as="span" className="choice-number">{number}</AccessibleText>
      <AccessibleText as="span" className="choice-label">{label}</AccessibleText>
    </button>
  );
}
