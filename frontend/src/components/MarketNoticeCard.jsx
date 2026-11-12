import AccessibleText from '../AccessibleText';
import HelpPress from './HelpPress';

// 공동구매 확인·안내 카드 — 11/12 큰글씨 (Figma 07 S-20x·S-22d·S-22v·S-22s·S-24-C).
// 왜: 물품 고르기·장바구니·주문 확인은 큰글씨(제목 56 · 본문 40 · 버튼 416×110)인데
//     그 위에 뜨는 확인·안내창은 옛 공통 팝업(본문 28 · 버튼 408×72)이라 한 흐름에서 크기가 들쭉날쭉했다.
//     MarketStateCard(빈 분류·불러오기 실패)와 같은 결로, 높이는 내용만큼 자동으로 둔다.
// 읽어 주기는 부르는 쪽(useSpokenLines)이 그대로 맡는다. 이 카드는 모양만 그린다.
//
// title   : 제목 (56 Bold 가운데)
// body    : 본문 (40 · 줄바꿈 \n 그대로) — 없으면 안 그림
// caption : 보조 한 줄 (34 · 회색) — 없으면 안 그림
// actions : [{ label, main, disabled, onActivate }] — 왼쪽부터. main 이 청록 버튼(다음 할 일)
// titleId : 제목 id (aria-labelledby 용)
// dialogProps : 카드에 그대로 붙일 속성 (data-keyword-icon · data-voice-allowed 등 기존 값 유지용)
export default function MarketNoticeCard({ title, body, caption, actions = [], titleId, dialogProps = {} }) {
  return (
    <div className="mk-notice-layer" role="presentation">
      {/* 왜: 흐림은 공동구매 흐림막과 같은 자리(화면 0,258 · 1080×1370). 층은 화면 전체라 뒤 버튼은 안 눌린다 */}
      <div className="mk-notice-scrim" />
      <div
        className="mk-notice-card"
        role="dialog"
        aria-modal="true"
        {...(titleId ? { 'aria-labelledby': titleId } : { 'aria-label': title })}
        {...dialogProps}
      >
        <AccessibleText id={titleId} className="mk-notice-title">{title}</AccessibleText>
        {body ? <AccessibleText className="mk-notice-body">{body}</AccessibleText> : null}
        {caption ? <AccessibleText className="mk-notice-caption">{caption}</AccessibleText> : null}
        <div className="mk-notice-actions">
          {actions.map((action) => (
            <HelpPress
              key={action.label}
              className={`mk-notice-btn${action.main ? ' is-main' : ''}`}
              label={action.label}
              disabled={action.disabled}
              onActivate={action.onActivate}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
