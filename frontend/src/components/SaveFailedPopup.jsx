import { createPortal } from 'react-dom';
import { useSpokenLines } from '../kiosk/speech/announce';
import MarketNoticeCard from './MarketNoticeCard';

// P-04 · S-22s 저장 실패 (ST-5). 저장됐는지 모를 때 확인하고 다시 시도하게 한다.
// 확인하는 동안은 두 버튼을 잠근다. 진행률·남은 시간은 보이지 않는다.

// 왜: 화면 제목과 음성 첫 줄을 한 문장으로 맞춘다. UX-018 PM 11/02 확정.
export const SAVE_UNKNOWN_TITLE = '저장됐는지 확인이 필요해요';

// 11/13: 모든 화면(공동구매·품앗이 홈·모집·함께하기)이 큰글씨 안내 카드(Figma S-22s · MarketNoticeCard)를 쓴다.
// 왜: 품앗이 화면에서 옛 작은 팝업이 뜨고 흐림막이 헤더까지 덮었다. 이 카드는 흐림막이 헤더 아래(258)부터다.
// 예전 호출에 남은 variant="market" 은 받지 않는다(넘겨도 무시됨).
export default function SaveFailedPopup({ open, checking, onCheck, onLater }) {
  useSpokenLines(open && !checking, [SAVE_UNKNOWN_TITLE, '다시 확인해 주세요.']);

  if (!open) return null;

  const card = (
    <MarketNoticeCard
      title={SAVE_UNKNOWN_TITLE}
      titleId="save-failed-title"
      body={checking ? '확인하고 있어요' : '다시 확인해 주세요.'}
      actions={[
        { label: '나중에 하기', disabled: checking, onActivate: onLater },
        { label: '다시 확인하기', main: true, disabled: checking, onActivate: onCheck },
      ]}
    />
  );
  // 왜: 품앗이 모집·홈에서는 이 팝업이 내용 카드 안에 들어 있어, 카드 기준 자리(흐림 258 · 카드 y640)가 밀린다.
  // 공통 팝업 틀(CommonUiLayer portal)처럼 늘 화면 틀(.photo-shell)에 붙여 화면 기준 자리를 쓴다. 틀이 없으면 그 자리에 그린다.
  const host = typeof document !== 'undefined' ? document.querySelector('.photo-shell') : null;
  return host ? createPortal(card, host) : card;
}
