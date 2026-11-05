// 수량 저장 실패를 화면 처리 종류로 가른다. ISSUE-017(11/05): 저장 여부 모름과 단순 실패를 같은 상태로 두지 않는다.

import { isSessionEnded, needsIdentity } from '../../guestAccess';
import { isSaveUnknown } from '../saveFailure';

export function qtyFailureKind(err) {
  // 왜: 세션이 끝나면 전역 팝업이 대기 화면으로 보내므로, 수량 화면은 아무것도 하지 않는다.
  if (isSessionEnded(err)) return 'session';
  // 왜: 본인 확인이 다시 필요하면 지금처럼 그 화면만 연다.
  if (needsIdentity(err)) return 'identity';
  // 왜: 우리가 끊은 요청(ABORTED)은 실패가 아니라서 안내하지 않는다.
  if (err?.code === 'ABORTED') return 'ignore';
  // 왜: 500·끊김은 서버에 닿았는지 모른다. 저장 안 된 것으로 되돌리면 실제와 어긋난다.
  if (isSaveUnknown(err)) return 'unknown';
  // 왜: 4xx 업무 오류는 서버가 받지 않은 것이 확실하다.
  return 'failed';
}

export function serverQtyOf(remote, productId) {
  // 왜: 장바구니는 「몇 개로 맞춰라」라서 서버 수량만 보면 저장됐는지 안다.
  if (!productId) return 0;
  return (remote?.items || []).reduce((sum, item) => {
    // 왜: 별도 물품은 product_id 가 없어 이 상품 수량에 넣지 않는다.
    if (!item?.product_id || item.product_id !== productId) return sum;
    return sum + (Number(item.quantity) || 0);
  }, 0);
}

export function failedQtyMessage(err) {
  // 왜: 마감은 서버 문장 대신 시안(S-22d)에 적힌 안내를 그대로 보여 준다.
  if (err?.code === 'ORDER_DEADLINE_PASSED') {
    return {
      title: '주문 시간이 지났어요',
      body: '이번 주문은 마감됐어요.\n방문 날 마트 직원에게 말씀해 주세요.',
    };
  }
  // 왜: 방문이 닫힌 경우도 시안(S-22v) 문구로 고정한다.
  if (err?.code === 'VISIT_NOT_OPEN') {
    return {
      title: '지금은 주문을 받지 않아요',
      body: '방문 일정이 취소됐거나 주문이 끝났어요.\n다음 방문을 확인해 주세요.',
    };
  }
  return {
    title: '담지 못했어요',
    body: err?.sentences?.[0] || '잠시 뒤 다시 눌러 주세요.',
  };
}

// 왜: 실패 뒤 화면에 남길 수량을 화면 밖에서 시험한다. unknown 은 누른 값, failed 는 마지막 저장 값.
export function nextQtyAfterFailure(kind, savedQty, shownQty) {
  if (kind === 'failed') return savedQty;
  if (kind === 'unknown') return shownQty;
  return shownQty;
}
