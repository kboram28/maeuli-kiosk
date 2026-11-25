import katsuIcon from '../assets/photo/edu-katsu.svg';
import coffeeIcon from '../assets/photo/edu-coffee.svg';
import AccessibleText from '../AccessibleText';
import { isMember } from '../guestAccess';
import { useSpokenLines } from '../kiosk/speech/announce';
import usePressFeedback from '../usePressFeedback';
import PhotoShell from './PhotoShell';

// K-01 편의기능 > 키오스크 교육 — 11/25 동동 지시 (백엔드 팀원 요청: 편의기능에 키오스크 교육 화면)
// 홈(A-05)과 같은 틀·같은 카드 크기에 카드만 두 개. 누르면 연습 화면(K-02 동명카츠 · K-03 메가커피)으로 간다.
// 갈 곳은 flowRoutes 'K-01' 에서 정한다 — 버튼은 kiosk-action 만 보낸다(클릭 로그도 같이 남는다).
const CARDS = [
  { label: '동명카츠', caption: '키오스크\n연습하기', icon: katsuIcon, action: '동명카츠 키오스크 연습하기' },
  { label: '메가커피', caption: '키오스크\n연습하기', icon: coffeeIcon, action: '메가커피 키오스크 연습하기' },
];

function EduCard({ icon, label, caption, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-vcard photo-card-shadow${pressed ? ' is-pressed' : ''}`} {...handlers}>
      <img src={icon} alt="" width="224" height="224" />
      <AccessibleText as="strong">{label}</AccessibleText>
      <AccessibleText as="em">{caption}</AccessibleText>
    </button>
  );
}

export default function KioskEduMenuScreen({ fontSizeMode, onToggleFontSize }) {
  const member = isMember();

  useSpokenLines(true, ['키오스크 교육', '키오스크 사용법을 알려드려요.', '한번 눌러보세요.']);

  return (
    <PhotoShell
      scene="intro"
      screen="K-01"
      member={member}
      menuBlur
      title="키오스크 교육"
      guide={'키오스크 사용법을 알려드려요.\n한번 눌러보세요.'}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <div className="photo-vrow photo-vrow--two">
        {CARDS.map((card) => (
          <EduCard
            key={card.action}
            icon={card.icon}
            label={card.label}
            caption={card.caption}
            onActivate={() => {
              window.dispatchEvent(new CustomEvent('kiosk-action', {
                detail: { screen: 'K-01', label: card.action },
              }));
            }}
          />
        ))}
      </div>
    </PhotoShell>
  );
}
