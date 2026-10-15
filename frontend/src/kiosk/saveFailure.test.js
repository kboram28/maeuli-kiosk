import { describe, expect, it, vi } from 'vitest';
import { isSaveUnknown, recheckSave } from './saveFailure';

describe('저장됐는지 모르는 실패', () => {
  it('서버 오류·끊김·500 이상·옛 SAVE_FAILED 는 true', () => {
    expect(isSaveUnknown({ code: 'INTERNAL_ERROR', status: 500 })).toBe(true);
    expect(isSaveUnknown({ code: 'NETWORK', status: 0 })).toBe(true);
    expect(isSaveUnknown({ code: 'UNKNOWN', status: 503 })).toBe(true);
    expect(isSaveUnknown({ code: 'SAVE_FAILED', status: 500 })).toBe(true);
  });

  it('중단·업무 오류·본인 확인·세션 끝남은 false', () => {
    expect(isSaveUnknown({ code: 'ABORTED', status: 0 })).toBe(false);
    expect(isSaveUnknown({ code: 'HELP_FULL', status: 409 })).toBe(false);
    expect(isSaveUnknown({ code: 'IDENTITY_NOT_VERIFIED', status: 403 })).toBe(false);
    expect(isSaveUnknown({ code: 'SESSION_INVALID', status: 401 })).toBe(false);
  });
});

describe('다시 확인하기', () => {
  it('저장돼 있으면 다시 보내지 않는다', async () => {
    const resend = vi.fn();
    const out = await recheckSave({ check: async () => ({ id: 'A' }), resend });
    expect(out).toEqual({ kind: 'saved', found: { id: 'A' } });
    expect(resend).not.toHaveBeenCalled();
  });

  it('조회가 실패하면 다시 보내지 않고 팝업을 둔다', async () => {
    const resend = vi.fn();
    const out = await recheckSave({ check: async () => { throw new Error('x'); }, resend });
    expect(out.kind).toBe('unknown');
    expect(resend).not.toHaveBeenCalled();
  });

  it('없으면 한 번만 다시 보낸다', async () => {
    const resend = vi.fn(async () => ({ ok: true }));
    const out = await recheckSave({ check: async () => null, resend });
    expect(out).toEqual({ kind: 'sent', res: { ok: true } });
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it('ALREADY_PROCESSED 면 한 번 더 보고 저장돼 있으면 완료로 본다', async () => {
    const check = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'B' });
    const out = await recheckSave({
      check,
      resend: async () => { throw { code: 'ALREADY_PROCESSED', status: 409 }; },
    });
    expect(out).toEqual({ kind: 'saved', found: { id: 'B' } });
  });

  it('또 모르면 팝업을 두고, 업무 오류면 그 오류를 돌려준다', async () => {
    const unknown = await recheckSave({
      check: async () => null,
      resend: async () => { throw { code: 'INTERNAL_ERROR', status: 500 }; },
    });
    expect(unknown.kind).toBe('unknown');
    const business = await recheckSave({
      check: async () => null,
      resend: async () => { throw { code: 'HELP_FULL', status: 409 }; },
    });
    expect(business).toEqual({ kind: 'error', error: { code: 'HELP_FULL', status: 409 } });
  });
});
