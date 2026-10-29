import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import usePressFeedback from '../usePressFeedback';

// 버튼만 눌림을 준다. 카드 안의 글자는 버튼이 아니다.
function StateButton({ label, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`market-state-btn${pressed ? ' is-pressed' : ''}`} {...handlers}>
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

// D-01 흰 판 위에 뜨는 안내 카드. 빈 분류·상품 없음·불러오기 실패가 같이 쓴다.
export default function MarketStateCard({ title, body, actions, spoken }) {
  // 제목과 본문만 읽는다. 버튼 글자는 spoken 에 넣지 않는다.
  useSpokenLines(true, spoken);
  return (
    <div className="market-state-scrim">
      <div className="market-state-card" role="dialog" aria-modal="true" aria-label={title}>
        <AccessibleText className="market-state-title">{title}</AccessibleText>
        <AccessibleText className="market-state-body">{body}</AccessibleText>
        <div className={`market-state-actions${actions.length === 1 ? ' is-one' : ''}`}>
          {actions.map((action) => (
            <StateButton key={action.label} label={action.label} onActivate={action.onActivate} />
          ))}
        </div>
      </div>
    </div>
  );
}
