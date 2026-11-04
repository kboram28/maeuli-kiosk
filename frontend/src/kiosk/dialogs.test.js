// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { blockingDialogOpen, coveringDialogOpen } from './dialogs';

function addDialog({ voiceAllowed = false, keywordIcon = false } = {}) {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  if (voiceAllowed) el.setAttribute('data-voice-allowed', '');
  if (keywordIcon) el.setAttribute('data-keyword-icon', '');
  document.body.appendChild(el);
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('blockingDialogOpen', () => {
  it('아무 팝업 없음 → false', () => {
    expect(blockingDialogOpen()).toBe(false);
  });

  it('data-voice-allowed 붙은 role="dialog" 하나만 → false', () => {
    addDialog({ voiceAllowed: true });
    expect(blockingDialogOpen()).toBe(false);
  });

  it('data-voice-allowed 팝업 + 일반 role="dialog" 2겹 → true', () => {
    addDialog({ voiceAllowed: true });
    addDialog();
    expect(blockingDialogOpen()).toBe(true);
  });

  it('일반 role="dialog" 하나 → true', () => {
    addDialog();
    expect(blockingDialogOpen()).toBe(true);
  });

  it('data-keyword-icon 팝업 하나 → covering false · blocking true', () => {
    addDialog({ keywordIcon: true });
    expect(coveringDialogOpen()).toBe(false);
    expect(blockingDialogOpen()).toBe(true);
  });

  it('data-keyword-icon 팝업 + 일반 팝업 → covering true', () => {
    addDialog({ keywordIcon: true });
    addDialog();
    expect(coveringDialogOpen()).toBe(true);
  });

  it('D-06처럼 data-voice-allowed 인 dialog 하나 → 듣기 차단 안 함', () => {
    addDialog({ voiceAllowed: true, keywordIcon: true });
    expect(blockingDialogOpen()).toBe(false);
    expect(coveringDialogOpen()).toBe(false);
  });

  it('D-06(voice-allowed) + 확인 팝업(keyword-icon) 2겹 → covering false · blocking true', () => {
    addDialog({ voiceAllowed: true });
    addDialog({ keywordIcon: true });
    expect(coveringDialogOpen()).toBe(false);
    expect(blockingDialogOpen()).toBe(true);
  });

  it('장바구니(voice-allowed) + 뺄까요(keyword-icon) 2겹 → covering false · blocking true', () => {
    addDialog({ voiceAllowed: true });
    addDialog({ keywordIcon: true });
    expect(coveringDialogOpen()).toBe(false);
    expect(blockingDialogOpen()).toBe(true);
  });

  it('D-06 + 일반 취소 확인 dialog → 듣기 차단', () => {
    addDialog({ voiceAllowed: true, keywordIcon: true });
    addDialog();
    expect(blockingDialogOpen()).toBe(true);
    expect(coveringDialogOpen()).toBe(true);
  });
});
