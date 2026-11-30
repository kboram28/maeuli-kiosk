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
// 11/30 PM 승인 문구(「카페」 → 「매장」: 돈가스집·커피집 두 곳을 한 말로 — 동동 확정). 줄바꿈 위치는 Figma 시안 D1과 같다
const EDU_INTRO = '매장에서 메뉴를 고르고\n주문하는 방법을 연습해요.';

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

  // 11/30 시안 D1(동동 확정): 「한번 눌러보세요.」는 뺀다 — 흰 박스가 무엇을 연습하는지 알려 주므로.
  // 소리도 화면과 같은 순서로 읽는다: 제목 → 안내 → 흰 박스 문장
  useSpokenLines(true, ['키오스크 교육', '키오스크 사용법을 알려드려요.', EDU_INTRO.replace('\n', ' ')]);

  return (
    <PhotoShell
      scene="intro"
      screen="K-01"
      member={member}
      menuBlur
      title="키오스크 교육"
      guide="키오스크 사용법을 알려드려요."
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {/* 11/30 PM 승인 · 시안 D1: 무엇을 연습하는지 알려 주는 흰 박스.
          모양·자리·크기는 홈 「내 소식」 박스(.home-news, 455 · 952×390)와 같게 — 홈에서 넘어와도 화면이 덜 바뀐다.
          data-geometry-lock: 큰 글씨일 때 박스 크기는 그대로 두고 글자만 키운다(useAutoFit) */}
      <section className="edu-intro-box" data-geometry-lock aria-label="무엇을 연습하나요">
        <AccessibleText className="edu-intro-text">{EDU_INTRO}</AccessibleText>
      </section>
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
