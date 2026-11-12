import { useSpokenLines } from '../kiosk/speech/announce';
import MarketNoticeCard from './MarketNoticeCard';

// ISSUE-017 단순 실패 안내. 11/12부터 Figma S-22d·S-22v 큰글씨 카드(MarketNoticeCard).

export default function MarketQtyNotice({ open, title, body, onClose }) {
  const lines = String(body || '').split('\n').map((line) => line.trim()).filter(Boolean);
  // 왜: 제목과 안내만 읽는다. 버튼 글자는 읽지 않는다.
  useSpokenLines(Boolean(open), [title, ...lines]);

  if (!open) return null;

  // 11/12 큰글씨 카드 (Figma S-22d 주문 마감 · S-22v 주문 안 받음). 문구·버튼은 그대로([확인] = 닫기).
  // 왜: 공동구매에서만 쓰는 팝업이라 범위를 좁히지 않고 바로 바꾼다.
  return (
    <MarketNoticeCard
      title={title}
      body={body}
      titleId="qty-notice-title"
      actions={[{ label: '확인', main: true, onActivate: onClose }]}
    />
  );
}
