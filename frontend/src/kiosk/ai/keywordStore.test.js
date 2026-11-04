import { beforeEach, describe, expect, it } from 'vitest';
import {
  askConfirm,
  collapse,
  confirmYes,
  dropPending,
  expand,
  getKeywordBar,
  resetKeywordBar,
  showListening,
} from './keywordStore';

const turn = { text: '이번 주 이장님 공지가 뭐야?', intent: 'NOTICE_BROWSE', keywords: [] };

describe('키워드 확인 상태', () => {
  beforeEach(() => {
    resetKeywordBar();
  });

  it('접었다가 다시 열어도 확인이 남고 맞아요로 끝난다', async () => {
    const pending = askConfirm(turn);
    collapse();
    expect(getKeywordBar().open).toBe(false);
    expect(getKeywordBar().pending).toBe(true);
    expand();
    expect(getKeywordBar().open).toBe(true);
    expect(getKeywordBar().pending).toBe(true);
    expect(getKeywordBar().phase).toBe('confirm');
    confirmYes();
    await expect(pending).resolves.toBe('yes');
    expect(getKeywordBar().pending).toBe(false);
    expect(getKeywordBar().open).toBe(false);
  });

  it('askConfirm 두 번이면 첫 확인은 dropped 다', async () => {
    const first = askConfirm(turn);
    const second = askConfirm({ ...turn, text: '다음 문장' });
    await expect(first).resolves.toBe('dropped');
    expect(getKeywordBar().pending).toBe(true);
    expect(getKeywordBar().turn?.text).toBe('다음 문장');
    confirmYes();
    await expect(second).resolves.toBe('yes');
  });

  it('화면이 D-06 일 때 showListening(\'D-06\') → open 이 true', () => {
    showListening('D-06');
    expect(getKeywordBar().open).toBe(true);
  });

  it('화면이 A-09 일 때 showListening(\'A-09\') → open 이 false (잠금 유지)', () => {
    showListening('A-09');
    expect(getKeywordBar().open).toBe(false);
  });

  it('cutOff: true 로 들어온 turn 은 getKeywordBar().turn.cutOff 가 true', () => {
    askConfirm({ ...turn, cutOff: true });
    expect(getKeywordBar().turn.cutOff).toBe(true);
    dropPending();
  });

  it('버리면 dropped 이고 문장은 남으며 맞아요 조건은 꺼진다', async () => {
    const pending = askConfirm(turn);
    dropPending();
    await expect(pending).resolves.toBe('dropped');
    const bar = getKeywordBar();
    expect(bar.turn?.text).toBe(turn.text);
    expect(bar.pending).toBe(false);
    expect(bar.phase).toBe('sent');
  });
});
