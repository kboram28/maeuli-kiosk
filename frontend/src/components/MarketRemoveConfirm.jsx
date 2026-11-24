import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import MarketNoticeCard from './MarketNoticeCard';
import { qtyText } from '../marketCart'; // 왜(11/24): 「계란 15구 · 1판」처럼 세는 말을 이름표에 맞춘다

// 잘못 누른 X 를 바로 지우지 않고 한 번 묻는다. 장바구니·신청내역이 같이 쓴다.
// big: 공동구매 화면(D-02)에서만 켠다 — 11/12 큰글씨 카드(Figma S-20x). 내 정보 공동구매 상세는 옛 모양 그대로.
export default function MarketRemoveConfirm({ name, quantity, hint, busy, onCancel, onConfirm, big = false }) {
  // 제목과 이름만 읽는다. 버튼 글자는 읽지 않는다.
  useSpokenLines(true, ['이 물건을 뺄까요?', name]);
  if (big) {
    return (
      <MarketNoticeCard
        title="이 물건을 뺄까요?"
        body={`${name} · ${qtyText(name, quantity)}${hint ? `\n${hint}` : ''}`}
        actions={[
          { label: '아니요', disabled: busy, onActivate: onCancel },
          { label: '네, 뺄게요', main: true, disabled: busy, onActivate: onConfirm },
        ]}
        // 왜: 장바구니 위 「뺄까요?」에서도 동그라미는 보이고 마이크는 멈춘다(11/03) — 옛 카드와 같은 속성
        dialogProps={{ 'data-keyword-icon': '' }}
      />
    );
  }
  return (
    <div className="market-cart-ask">
      {/* 왜: 장바구니(D-02)·신청내역(D-06) 위 「뺄까요?」에서도 동그라미는 보이고 마이크는 멈춘다(11/03) */}
      <div className="market-cart-ask-card" role="dialog" aria-modal="true" aria-label="이 물건을 뺄까요?" data-keyword-icon>
        <AccessibleText className="market-cart-ask-title">이 물건을 뺄까요?</AccessibleText>
        <AccessibleText className="market-cart-ask-name">{`${name} · ${qtyText(name, quantity)}`}</AccessibleText>
        <AccessibleText className="market-cart-ask-hint">{hint}</AccessibleText>
        <div className="market-cart-ask-actions">
          <HelpPress className="market-cart-ask-no" label="아니요" disabled={busy} onActivate={onCancel} />
          <HelpPress className="market-cart-ask-yes" label="네, 뺄게요" disabled={busy} onActivate={onConfirm} />
        </div>
      </div>
    </div>
  );
}
