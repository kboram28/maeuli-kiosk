import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = {
    sessionStorage: storage,
    localStorage: storage,
    location: { search: '', pathname: '/' },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
});

import { isSessionEnded, needsIdentity } from '../../guestAccess';
import { failedQtyMessage, nextQtyAfterFailure, qtyFailureKind, serverQtyOf } from './cartQtyFailure';

describe('수량 저장 실패 종류 (ISSUE-017)', () => {
  it('끊김·500·내부 오류·옛 저장 실패는 저장 여부 모름', () => {
    expect(qtyFailureKind({ code: 'NETWORK', status: 0 })).toBe('unknown');
    expect(qtyFailureKind({ status: 500 })).toBe('unknown');
    expect(qtyFailureKind({ code: 'INTERNAL_ERROR', status: 500 })).toBe('unknown');
    expect(qtyFailureKind({ code: 'SAVE_FAILED', status: 500 })).toBe('unknown');
  });

  it('업무 오류는 저장 안 됨', () => {
    expect(qtyFailureKind({ code: 'ORDER_DEADLINE_PASSED', status: 409 })).toBe('failed');
    expect(qtyFailureKind({ code: 'VISIT_NOT_OPEN', status: 409 })).toBe('failed');
    expect(qtyFailureKind({ code: 'VALIDATION_FAILED', status: 422 })).toBe('failed');
    expect(qtyFailureKind({ code: 'RESOURCE_NOT_FOUND', status: 404 })).toBe('failed');
  });

  it('세션 끝남·본인 확인은 화면이 따로 처리하는 종류', () => {
    const ended = { code: 'SESSION_INVALID', status: 401 };
    const identity = { code: 'IDENTITY_NOT_VERIFIED', status: 403 };
    expect(isSessionEnded(ended)).toBe(true);
    expect(needsIdentity(identity)).toBe(true);
    expect(qtyFailureKind(ended)).toBe('session');
    expect(qtyFailureKind(identity)).toBe('identity');
    expect(qtyFailureKind({ code: 'ABORTED', status: 0 })).toBe('ignore');
  });

  it('서버 수량은 같은 상품을 더하고 별도 물품은 빼며 없으면 0', () => {
    const remote = {
      items: [
        { product_id: 'ramen', quantity: 1 },
        { product_id: 'ramen', quantity: 2 },
        { requested_name: '김', quantity: 4 },
      ],
    };
    expect(serverQtyOf(remote, 'ramen')).toBe(3);
    expect(serverQtyOf(remote, 'egg')).toBe(0);
    expect(serverQtyOf(remote, '')).toBe(0);
  });

  it('단순 실패 문구는 마감·방문 종료·서버 문장·빈 문장', () => {
    expect(failedQtyMessage({ code: 'ORDER_DEADLINE_PASSED' })).toEqual({
      title: '주문 시간이 지났어요',
      body: '이번 주문은 마감됐어요.\n방문 날 마트 직원에게 말씀해 주세요.',
    });
    expect(failedQtyMessage({ code: 'VISIT_NOT_OPEN' })).toEqual({
      title: '지금은 주문을 받지 않아요',
      body: '방문 일정이 취소됐거나 주문이 끝났어요.\n다음 방문을 확인해 주세요.',
    });
    expect(failedQtyMessage({ code: 'VALIDATION_FAILED', sentences: ['수량을 확인해 주세요.'] })).toEqual({
      title: '담지 못했어요',
      body: '수량을 확인해 주세요.',
    });
    expect(failedQtyMessage({ code: 'RESOURCE_NOT_FOUND' })).toEqual({
      title: '담지 못했어요',
      body: '잠시 뒤 다시 눌러 주세요.',
    });
  });

  it('저장 안 됨은 마지막 저장 수량, 모름은 화면 수량을 유지', () => {
    expect(nextQtyAfterFailure('failed', 0, 2)).toBe(0);
    expect(nextQtyAfterFailure('unknown', 0, 3)).toBe(3);
  });
});
