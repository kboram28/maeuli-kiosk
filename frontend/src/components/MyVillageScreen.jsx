import megaphoneIcon from '../assets/photo/megaphone.svg';
import handshakeIcon from '../assets/photo/handshake.svg';
import basketIcon from '../assets/photo/basket.svg';
import AccessibleText from '../AccessibleText';
import { isMember } from '../guestAccess';
import { useSpokenLines } from '../kiosk/speech/announce';
import usePressFeedback from '../usePressFeedback';
import PhotoShell from './PhotoShell';

// A-10 · S-00c 내 마을이. 999:3415
const CARDS = [
  { label: '마을공지', caption: '마을 소식\n확인하기', icon: megaphoneIcon, screen: 'C-01' },
  { label: '품앗이', caption: '이웃과\n일손 나누기', icon: handshakeIcon, screen: 'E-01' },
  { label: '공동구매', caption: '함께\n물건 사기', icon: basketIcon, screen: 'D-01' },
];

function MenuCard({ icon, label, caption, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-vcard photo-card-shadow${pressed ? ' is-pressed' : ''}`} {...handlers}>
      <img src={icon} alt="" width="224" height="224" />
      <AccessibleText as="strong">{label}</AccessibleText>
      <AccessibleText as="em">{caption}</AccessibleText>
    </button>
  );
}

export default function MyVillageScreen({ fontSizeMode, onToggleFontSize }) {
  const member = isMember();
  const note = member
    ? '이용을 마치면 메뉴에서\n로그아웃해주세요.'
    : '자세히 보기와 신청은\n로그인 후 이용할 수 있어요.';

  useSpokenLines(true, [
    '내 마을이',
    '원하는 메뉴를 눌러주세요.',
    ...(member
      ? ['이용을 마치면 메뉴에서', '로그아웃해주세요.']
      : ['자세히 보기와 신청은', '로그인 후 이용할 수 있어요.']),
  ]);

  return (
    <PhotoShell
      scene="intro"
      screen="A-10"
      member={member}
      menuBlur
      title="내 마을이"
      guide="원하는 메뉴를 눌러주세요."
      note={note}
      noteInset={member}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <div className="photo-vrow photo-vrow--three">
        {CARDS.map((card) => (
          <MenuCard
            key={card.screen}
            icon={card.icon}
            label={card.label}
            caption={card.caption}
            onActivate={() => {
              window.dispatchEvent(new CustomEvent('kiosk-action', {
                detail: { screen: 'A-10', label: card.label },
              }));
            }}
          />
        ))}
      </div>
    </PhotoShell>
  );
}
