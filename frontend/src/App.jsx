import { useEffect, useState } from 'react';
import AccessibleText, { AccessibilityContext, useAutoFit } from './AccessibleText';
import PrototypeNavigator from './PrototypeNavigator';
import { getScreenFromUrl, goToScreen } from './screenFlow';
import { ROUTES } from './flowRoutes';
import useFlowNavigation from './useFlowNavigation';
import usePressFeedback from './usePressFeedback';
import ScreenBody from './components/ScreenBody';
import SpeechBanner from './components/SpeechBanner';
import ChoiceGrid from './components/ChoiceGrid';
import NoticeBox from './components/NoticeBox';
import UserSpeech from './components/UserSpeech';
import SummaryCard from './components/SummaryCard';
import InfoCard from './components/InfoCard';
import IdleScreen from './components/IdleScreen';
import BirthDateScreen from './components/BirthDateScreen';
import PinScreen from './components/PinScreen';
import IdentityConfirmedScreen from './components/IdentityConfirmedScreen';
import HomeMenuScreen from './components/HomeMenuScreen';
import NoticeListScreen from './components/NoticeListScreen';
import NoticeDetailScreen from './components/NoticeDetailScreen';
import { AUDIO_ON } from './api/fallbackText';

// A-01 대기 상태 아이콘 (Figma 4:16, #4A5A52 원) — 임시 URL(7일 만료) 대신 로컬 파일 사용
const VOICE_INDICATOR_URL = '/assets/voice-idle.svg';

function TopBar({ screenCode = 'A-01' }) {
  return (
    <header className="top-bar" data-node-id="4:3">
      <p className="brand" data-node-id="4:4">마을이</p>
      <p className="screen-code" data-node-id="4:5">{screenCode}</p>
    </header>
  );
}

/*
 * KioskButton — 하단 보조 버튼 (다시 들려줘 / 그만할래요 / 성함으로 할래요 등)
 * 누르면 눌린 모습(.is-pressed)을 300ms 보여준 뒤 onClick을 실행한다 (usePressFeedback).
 * '글씨 크게'만 예외: pressFeedback={false}로 눌림 표시를 끄고,
 * 지금처럼 켜짐/꺼짐 상태(is-selected + aria-pressed)만 보여준다.
 */
function KioskButton({ children, onClick, active = false, pressFeedback = true }) {
  const { pressed, handlers } = usePressFeedback(onClick, { enabled: pressFeedback });

  return (
    <button
      className={`kiosk-button${active ? ' is-selected' : ''}${pressed ? ' is-pressed' : ''}`}
      type="button"
      data-geometry-lock
      aria-busy={pressed || undefined}
      aria-pressed={pressFeedback ? undefined : active}
      onClick={pressFeedback ? undefined : onClick}
      {...handlers}
    >
      <AccessibleText as="span">{children}</AccessibleText>
    </button>
  );
}

/* 소리가 있어야만 뜻이 있는 버튼들. MVP(AUDIO_ON=false)에서는 화면에서 뺀다. */
const AUDIO_ONLY_LABELS = ['소리 크게', '다시 들려줘', '다시 읽어줘', '잠깐 멈춰'];

function VoiceBar({ statusText = '말씀하시면 들을게요', statusIconUrl = VOICE_INDICATOR_URL, actionLabels = ['소리 크게', '글씨 크게'], fontSizeMode = 'normal', onToggleFontSize }) {
  // ★ MVP는 소리도 음성 인식도 없다 → 「말씀하시면 들을게요」 같은 상태 줄과
  //   소리 관련 버튼을 숨긴다. 최종에 AUDIO_ON을 켜면 원래대로 돌아온다.
  const visibleLabels = AUDIO_ON
    ? actionLabels
    : actionLabels.filter((l) => !AUDIO_ONLY_LABELS.includes(l));
  const showStatus = AUDIO_ON;
  const handleAccessibilityAction = (label) => {
    if (label === '글씨 크게' && onToggleFontSize) {
      onToggleFontSize();
      return;
    }

    // '글씨 크게'는 연결표가 아니라 여기서 직접 처리한다.
    // 나머지 버튼은 kiosk-action 이벤트만 보내고, 화면 전환은 useFlowNavigation이 담당한다.
    // detail은 { screen, label } 객체로 보낸다 (늦은 이벤트 오작동 방지용 화면 코드 포함).
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: getScreenFromUrl(), label },
    }));
  };

  return (
    <footer className={`voice-bar${showStatus ? '' : ' voice-bar--no-audio'}`} data-node-id="4:14">
      {showStatus ? (
        <div className="voice-status" data-node-id="4:15" role="status" aria-live="polite" data-geometry-lock>
          <img src={statusIconUrl} alt="" width="34" height="34" />
          <AccessibleText>{statusText}</AccessibleText>
        </div>
      ) : null}
      <div className="secondary-actions" data-node-id="4:18">
        {visibleLabels.map((label) => (
          <KioskButton
            key={label}
            active={label === '글씨 크게' && fontSizeMode === 'large'}
            pressFeedback={label !== '글씨 크게'}
            onClick={() => handleAccessibilityAction(label)}
          >
            {label}
          </KioskButton>
        ))}
      </div>
    </footer>
  );
}

function A01Screen({ fontSizeMode, onToggleFontSize }) {
  return <IdleScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A02Screen() {
  return <BirthDateScreen />;
}

function A03Screen() {
  return <PinScreen />;
}

function A04Screen({ fontSizeMode, onToggleFontSize }) {
  return <IdentityConfirmedScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function A05Screen({ fontSizeMode, onToggleFontSize }) {
  return <HomeMenuScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function B01Content() {
  return (
    <ScreenBody
      nodeId="5:6"
      className="b01-content"
      banner={(
        <SpeechBanner nodeId="5:7">
          무엇을 도와드릴까요?<br />말씀만 하시면 돼요.
        </SpeechBanner>
      )}
    >
      <ChoiceGrid
        nodeId="5:10"
        choices={[
          { nodeId: '5:12', number: '1', label: '마을 소식' },
          { nodeId: '5:15', number: '2', label: '마트 주문' },
          { nodeId: '5:19', number: '3', label: '품앗이' },
          { nodeId: '5:22', number: '4', label: '내 신청 현황' },
        ]}
      />
    </ScreenBody>
  );
}

function B01Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="B-01" />
      <B01Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

function B02Content() {
  return (
    <ScreenBody
      nodeId="5:38"
      className="b02-content"
      banner={(
        <SpeechBanner nodeId="5:39" single>
          네, 말씀하세요.
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="5:46">“우유 좀 시켜주게”</UserSpeech>
      )}
    >
      <InfoCard
        nodeId="5:42"
        title="천천히 말씀하셔도 돼요"
        label="듣기 안내"
        lines={[
          '말씀 도중에 끊지 않아요',
          '다 하시면 잠깐 기다려 주세요',
        ]}
      />
    </ScreenBody>
  );
}

function B02Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="B-02" />
      <B02Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

function B03Content() {
  return (
    <ScreenBody
      nodeId="5:62"
      className="b03-content"
      banner={(
        <SpeechBanner nodeId="5:63" single>
          말씀하신 내용을 정리하고 있어요
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="5:74">“우유 좀 시켜주게”</UserSpeech>
      )}
    >
      <SummaryCard
        nodeId="5:66"
        title="지금까지 들은 내용"
        rows={[
          { nodeId: '5:68', label: '무엇', value: '우유 주문' },
          { nodeId: '5:71', label: '수량', value: '아직 안 정했어요' },
        ]}
      />
    </ScreenBody>
  );
}

function B03Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="B-03" />
      <B03Content />
      <VoiceBar
        statusText="생각하고 있어요 · 조금만 기다려 주세요"
        statusIconUrl="/assets/voice-thinking.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

function B04Content() {
  return (
    <ScreenBody
      nodeId="5:90"
      className="b04-content"
      banner={(
        <SpeechBanner nodeId="5:91">
          잘 못 들었어요.<br />한 번만 더 말씀해 주세요.
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="5:109">“(잘 들리지 않았어요)”</UserSpeech>
      )}
    >
      <ChoiceGrid
        nodeId="5:94"
        choices={[
          { nodeId: '5:96', number: '1', label: '마을 소식' },
          { nodeId: '5:99', number: '2', label: '마트 주문' },
          { nodeId: '5:103', number: '3', label: '품앗이' },
          { nodeId: '5:106', number: '4', label: '내 신청 현황' },
        ]}
      />
    </ScreenBody>
  );
}

function B04Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="B-04" />
      <B04Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['천천히 다시', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

function B05Content() {
  return (
    <ScreenBody
      nodeId="5:125"
      className="b05-content"
      banner={(
        <SpeechBanner nodeId="5:126">
          우유 주문은 아직 접수하지 않았어요.<br />그냥 두고 품앗이로 갈까요?
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="5:139">“아 잠깐, 품앗이부터 해야겠다”</UserSpeech>
      )}
    >
      <SummaryCard
        nodeId="5:129"
        title="하던 일 — 우유 주문"
        rows={[
          { nodeId: '5:131', label: '상태', value: '접수 전' },
          { nodeId: '5:134', label: '내용', value: '서울우유 1L · 수량 미정' },
        ]}
      />
      <NoticeBox nodeId="5:137" label="저장 안내">
        두고 가면 이 내용은 저장하지 않아요.
      </NoticeBox>
    </ScreenBody>
  );
}

function B05Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="B-05" />
      <B05Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['두고 가기', '취소하기']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

function C01Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeListScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C02Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="detail" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C03Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="answer" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C04Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="no_answer" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

function C05Screen({ fontSizeMode, onToggleFontSize }) {
  return <NoticeDetailScreen mode="relay" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;
}

/* ===== D-01 이번 주문 회차 (Figma 7:2) ===== */
function D01Content() {
  return (
    <ScreenBody
      nodeId="7:6"
      className="d01-content"
      banner={(
        <SpeechBanner nodeId="7:7">
          이번 주문은 금요일 오전까지 받아요.<br />어떤 걸 주문하시겠어요?
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="7:24">“우유 좀 시켜주게”</UserSpeech>
      )}
    >
      <SummaryCard
        nodeId="7:10"
        title="이번 주문 회차"
        rows={[
          { nodeId: '7:12', label: '마트', value: '해보 하나로마트' },
          { nodeId: '7:15', label: '마감', value: '9월 18일 금요일 오전 10시' },
          { nodeId: '7:18', label: '받는 날', value: '9월 19일 토요일' },
          { nodeId: '7:21', label: '받는 곳', value: '마을회관 앞' },
        ]}
      />
    </ScreenBody>
  );
}

function D01Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-01" />
      <D01Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* ===== D-02 상품 안내 (Figma 7:36) ===== */
function D02Content() {
  return (
    <ScreenBody
      nodeId="7:40"
      className="d02-content"
      banner={(
        <SpeechBanner nodeId="7:41" single>
          우유는 이런 게 있어요.
        </SpeechBanner>
      )}
    >
      {/* 상품 카드 (7:44): data-geometry-lock은 카드 전체에 하나만 */}
      <section className="d02-product-card" data-node-id="7:44" data-geometry-lock aria-label="상품 안내">
        <div className="d02-photo" data-node-id="7:45">
          {/* 자리표시 글자: 읽는 글자가 아니라서 AccessibleText 대신 aria-hidden span */}
          <span className="d02-photo-placeholder" aria-hidden="true">사진</span>
        </div>
        <div className="d02-info" data-node-id="7:47">
          <AccessibleText className="d02-info-name">서울우유 1L</AccessibleText>
          <AccessibleText className="d02-info-line">판매 단위 — 한 개(1L)</AccessibleText>
          <AccessibleText className="d02-info-line">가격 2,900원 · 9월 14일 오전 9시 확인</AccessibleText>
          <AccessibleText className="d02-info-line">받는 곳 — 마을회관 앞</AccessibleText>
        </div>
      </section>
      <ChoiceGrid
        nodeId="7:52"
        choices={[
          { nodeId: '7:54', number: '1', label: '이걸로 할래' },
          { nodeId: '7:57', number: '2', label: '다른 것도 봐' },
        ]}
      />
    </ScreenBody>
  );
}

function D02Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-02" />
      <D02Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* ===== D-03 수량 확인 (모호한 단위) (Figma 7:69) ===== */
function D03Content() {
  return (
    <ScreenBody
      nodeId="7:73"
      className="d03-content"
      banner={(
        <SpeechBanner nodeId="7:74">
          “한 판”이면 몇 개를 말씀하시는 걸까요?
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="7:92">“우유 한 판 주게”</UserSpeech>
      )}
    >
      <ChoiceGrid
        nodeId="7:77"
        choices={[
          { nodeId: '7:79', number: '1', label: '6개' },
          { nodeId: '7:82', number: '2', label: '10개' },
          { nodeId: '7:86', number: '3', label: '12개' },
          { nodeId: '7:89', number: '4', label: '직접 말할래' },
        ]}
      />
    </ScreenBody>
  );
}

function D03Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-03" />
      <D03Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* ===== D-04 주문 전체 재확인 (Figma 7:104) ===== */
function D04Content() {
  return (
    <ScreenBody
      nodeId="7:108"
      className="d04-content"
      banner={(
        <SpeechBanner nodeId="7:109">
          이렇게 주문할게요.<br />맞으면 “맞아”라고 말씀해 주세요.
        </SpeechBanner>
      )}
    >
      <SummaryCard
        nodeId="7:112"
        title="주문 확인"
        rows={[
          { nodeId: '7:114', label: '상품', value: '서울우유 1L' },
          { nodeId: '7:117', label: '수량', value: '6개' },
          { nodeId: '7:120', label: '금액', value: '17,400원' },
          { nodeId: '7:123', label: '받는 날', value: '9월 19일 토요일' },
          { nodeId: '7:126', label: '받는 곳', value: '마을회관 앞' },
        ]}
      />
      <NoticeBox nodeId="7:129" label="저장 안내" single>
        “맞아”라고 하시기 전에는 저장하지 않아요.
      </NoticeBox>
    </ScreenBody>
  );
}

function D04Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-04" />
      <D04Content />
      <VoiceBar
        statusText="듣고 있어요"
        statusIconUrl="/assets/voice-listening.svg"
        actionLabels={['맞아요', '고칠래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* ===== D-05 주문 접수 완료 (Figma 7:140) ===== */
function D05Content() {
  return (
    <ScreenBody
      nodeId="7:144"
      className="d05-content"
      banner={(
        <SpeechBanner nodeId="7:145">
          주문을 받았어요.<br />번호는 12번이에요.
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="7:161">“맞아”</UserSpeech>
      )}
    >
      <SummaryCard
        nodeId="7:148"
        title="접수 번호 12"
        rows={[
          { nodeId: '7:150', label: '상품', value: '서울우유 1L · 6개' },
          { nodeId: '7:153', label: '상태', value: '마을 안에서 접수됨' },
          { nodeId: '7:156', label: '다음', value: '금요일 마감 뒤 마트에 전달' },
        ]}
      />
      <NoticeBox nodeId="7:159" label="전달 안내">
        아직 마트에 전달하기 전이에요. 전달되면 다시 알려드릴게요.
      </NoticeBox>
    </ScreenBody>
  );
}

function D05Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-05" />
      <D05Content />
      <VoiceBar
        statusText="말하는 중이에요"
        statusIconUrl="/assets/voice-speaking.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* ===== D-06 내 주문 상태 (Figma 7:173) ===== */
const D06_STEPS = [
  { nodeId: '7:182', name: '마을 접수', status: '9월 14일 완료', done: true },
  { nodeId: '7:186', name: '마트에 전달', status: '9월 18일 완료', done: true },
  { nodeId: '7:190', name: '마트 확인', status: '기다리는 중', done: false },
  { nodeId: '7:194', name: '배송', status: '아직', done: false },
  { nodeId: '7:198', name: '받기', status: '아직', done: false },
];

function D06Content() {
  return (
    <ScreenBody
      nodeId="7:177"
      className="d06-content"
      banner={(
        <SpeechBanner nodeId="7:178" single>
          우유 주문은 지금 여기까지 왔어요.
        </SpeechBanner>
      )}
      footer={(
        <UserSpeech nodeId="7:204">“내 주문 어떻게 됐나?”</UserSpeech>
      )}
    >
      {/* 진행 단계 (7:181): data-geometry-lock은 목록 전체에 하나만 */}
      <div className="d06-step-list" data-node-id="7:181" data-geometry-lock role="group" aria-label="진행 단계">
        {D06_STEPS.map((step) => (
          <div
            className={`d06-step${step.done ? ' d06-step--done' : ''}`}
            data-node-id={step.nodeId}
            key={step.nodeId}
          >
            <span className="d06-step-dot" aria-hidden="true" />
            <AccessibleText className="d06-step-name">{step.name}</AccessibleText>
            <AccessibleText className="d06-step-status">{step.status}</AccessibleText>
          </div>
        ))}
      </div>
      <NoticeBox nodeId="7:202" label="전달 표기 안내" single>
        마트에 실제로 전달된 것까지만 “전달”로 적어요.
      </NoticeBox>
    </ScreenBody>
  );
}

function D06Screen({ fontSizeMode, onToggleFontSize }) {
  return (
    <>
      <TopBar screenCode="D-06" />
      <D06Content />
      <VoiceBar
        statusText="말하는 중이에요"
        statusIconUrl="/assets/voice-speaking.svg"
        actionLabels={['다시 들려줘', '그만할래요']}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    </>
  );
}

/* 화면 코드 → 컴포넌트 매핑 (새 화면은 여기에만 추가) */
const SCREENS = {
  'A-01': A01Screen,
  'A-02': A02Screen,
  'A-03': A03Screen,
  'A-04': A04Screen,
  'A-05': A05Screen,
  'B-01': B01Screen,
  'B-02': B02Screen,
  'B-03': B03Screen,
  'B-04': B04Screen,
  'B-05': B05Screen,
  'C-01': C01Screen,
  'C-02': C02Screen,
  'C-03': C03Screen,
  'C-04': C04Screen,
  'C-05': C05Screen,
  'D-01': D01Screen,
  'D-02': D02Screen,
  'D-03': D03Screen,
  'D-04': D04Screen,
  'D-05': D05Screen,
  'D-06': D06Screen,
};

export default function App() {
  const FONT_SIZE_STORAGE_KEY = 'kiosk-font-size';
  const [scale, setScale] = useState(1);
  const [screen, setScreen] = useState(getScreenFromUrl());
  const [fontSizeMode, setFontSizeMode] = useState(() => (
    window.localStorage.getItem(FONT_SIZE_STORAGE_KEY) === 'large' ? 'large' : 'normal'
  ));

  const toggleFontSize = () => {
    setFontSizeMode((currentMode) => currentMode === 'large' ? 'normal' : 'large');
  };

  useEffect(() => {
    const handleScreenChange = () => setScreen(getScreenFromUrl());

    if (new URLSearchParams(window.location.search).get('screen') !== screen) {
      goToScreen(screen, { replace: true });
    }

    window.addEventListener('popstate', handleScreenChange);
    return () => window.removeEventListener('popstate', handleScreenChange);
  }, [screen]);

  useEffect(() => {
    const updateScale = () => {
      setScale(Math.min(window.innerWidth / 1080, window.innerHeight / 1920));
    };

    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, fontSizeMode);
  }, [fontSizeMode]);

  // 글씨 크게: 박스 크기 고정 + 박스 단위 자동 맞춤 (AccessibleText.jsx)
  useAutoFit(fontSizeMode, screen);

  // 화면 전환 연결: 버튼 kiosk-action 이벤트 + 본문 빈 곳 터치('@tap') 처리
  useFlowNavigation(screen);

  // 화면 코드에 맞는 컴포넌트 (없으면 A-01). 함수 호출 대신 JSX로 렌더링해야 React가 화면을 구분함
  const CurrentScreen = SCREENS[screen] ?? A01Screen;

  // 이 화면에 '@tap' 연결이 있으면 본문에 손가락 커서만 표시 (보이는 디자인은 그대로)
  const hasTapRoute = Boolean(ROUTES[screen]?.['@tap']);

  return (
    <div className="kiosk-stage">
      <div className="kiosk-frame-holder" style={{ width: 1080 * scale, height: 1920 * scale }}>
        <main
          className={`kiosk-frame screen-${screen}${fontSizeMode === 'large' ? ' font-size-large' : ''}${hasTapRoute ? ' has-tap-route' : ''}`}
          data-node-id="4:2"
          style={{ transform: `scale(${scale})` }}
        >
          <AccessibilityContext.Provider value={fontSizeMode}>
            <CurrentScreen fontSizeMode={fontSizeMode} onToggleFontSize={toggleFontSize} />
          </AccessibilityContext.Provider>
        </main>
      </div>
      <PrototypeNavigator currentScreen={screen} />
    </div>
  );
}
