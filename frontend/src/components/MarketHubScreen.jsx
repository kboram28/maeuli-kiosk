import basketIcon from '../assets/photo/tile-basket.svg';
import clipboardIcon from '../assets/photo/tile-clipboard.svg';
import AccessibleText from '../AccessibleText';
import { goIfMember, isMember } from '../guestAccess';
import { readMarketCart, saveMarketCart } from '../marketCart';
import { goToScreen } from '../screenFlow';
import { useSpokenLines } from '../kiosk/speech/announce';
import usePressFeedback from '../usePressFeedback';
import PhotoShell from './PhotoShell';

/*
 * D-00 공동구매 첫 화면 — Figma RUN009 (1168:9954)
 * 세로 카드 두 장 410×792 (100,628 / 570,628) · 아이콘 224 · 이름 44 Bold 라임 · 설명 40 Medium 흰색
 *  - 물품 고르기 → D-01 카탈로그 (비회원도 볼 수 있음)
 *  - 신청내역   → D-06 내 신청내역 (로그인 필요)
 */
function HubCard({ icon, label, caption, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-vcard photo-card-shadow${pressed ? ' is-pressed' : ''}`} {...handlers}>
      <img src={icon} alt="" width="224" height="224" />
      <AccessibleText as="strong">{label}</AccessibleText>
      <AccessibleText as="em">{caption}</AccessibleText>
    </button>
  );
}

export default function MarketHubScreen({ fontSizeMode, onToggleFontSize }) {
  const member = isMember();
  const note = member
    ? '이용을 마치면 메뉴에서\n로그아웃해주세요.'
    : '물품은 누구나 볼 수 있어요.\n신청과 내역 확인은 로그인 후 이용해요.';

  useSpokenLines(true, ['공동구매', '필요한 물품을 함께 사요.']);

  return (
    <PhotoShell
      scene="market"
      screen="D-00"
      member={member}
      menuBlur
      title="공동구매"
      guide="필요한 물품을 함께 사요."
      note={note}
      noteInset={member}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <div className="photo-vrow photo-vrow--two">
        <HubCard icon={basketIcon} label="물품 고르기" caption={'함께 살 물품을\n봐요'} onActivate={() => {
          // 허브에서 들어오면 지난 분류를 비우고 분류 고르기부터 연다.
          const cart = readMarketCart();
          saveMarketCart({ ...cart, pickCategory: '' });
          goToScreen('D-01');
        }} />
        <HubCard icon={clipboardIcon} label="신청내역" caption={'내가 신청한\n물품을 봐요'} onActivate={() => goIfMember('D-06', { entry: 'market' })} />
      </div>
    </PhotoShell>
  );
}
