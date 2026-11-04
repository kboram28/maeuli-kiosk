// 낮은 신뢰도 문장을 키워드창에 보일지, 말 없이 다시 들을지 고른다.
import { LOW_CONFIDENCE_RETRY_SCREENS } from '../ai/keywordConfig';

/**
 * 화면과 확인창 스위치로 길을 고른다.
 * @returns {'retry'|'confirm'}
 */
export function lowConfidenceRoute(screen, confirmOn = true) {
  // 왜: 잠금·칩만·회원가입이거나 확인창을 끄면 [맞아요]를 누를 수 없다(28번 4)
  if (!confirmOn || LOW_CONFIDENCE_RETRY_SCREENS.includes(screen)) return 'retry';
  return 'confirm';
}
