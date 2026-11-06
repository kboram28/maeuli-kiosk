import { beforeEach, describe, expect, it } from 'vitest';
import {
  answerConfirm,
  askConfirm,
  clearForScreenChange,
  collapse,
  confirmYes,
  dropPending,
  expand,
  getKeywordBar,
  resetKeywordBar,
  dropLowConfidence,
  retryLowConfidence,
  retryPending,
  showListening,
  showRecognizing,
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

  it('말로 아니 하면 맞아요는 숨고 확인 질문은 남는다', async () => {
    const pending = askConfirm({
      ...turn,
      confirmText: '7일은 토요일이에요. 맞나요?',
      dateCheck: { text: '7일 수요일', date: '2026-11-07' },
    });
    expect(getKeywordBar().turn.confirmText).toBe('7일은 토요일이에요. 맞나요?');
    expect(getKeywordBar().turn.dateCheck.text).toBe('7일 수요일');
    answerConfirm({ kind: 'no' });
    const bar = getKeywordBar();
    expect(bar.pending).toBe(false);
    expect(bar.phase).toBe('heard');
    expect(bar.open).toBe(true);
    await expect(pending).resolves.toEqual({ kind: 'no' });
  });

  it('말로 날짜를 고치면 fix 로 끝난다', async () => {
    const pending = askConfirm(turn);
    answerConfirm({ kind: 'fix', fix: '8일' });
    expect(getKeywordBar().phase).toBe('heard');
    expect(getKeywordBar().open).toBe(true);
    await expect(pending).resolves.toEqual({ kind: 'fix', fix: '8일' });
  });

  it('다시 말하기는 문장을 비우고 듣는 중으로 바꾼다', async () => {
    const pending = askConfirm({
      ...turn,
      lowConfidence: true,
      confidence: 0.32,
      sttTranscriptId: 'mock-stt-1',
    });
    expect(getKeywordBar().turn.lowConfidence).toBe(true);
    expect(getKeywordBar().turn.sttTranscriptId).toBe('mock-stt-1');
    expect(getKeywordBar().turn.confidence).toBe(0.32);
    retryLowConfidence();
    const bar = getKeywordBar();
    expect(bar.phase).toBe('listening');
    expect(bar.retry).toBe(true);
    expect(bar.turn).toBeNull();
    expect(bar.pending).toBe(false);
    await expect(pending).resolves.toEqual({ kind: 'retry' });
  });

  it('다시 말할게요는 확인을 dropped 로 끝내고 문장을 지운다', async () => {
    const pending = askConfirm(turn);
    expect(retryPending()).toBe(true);
    await expect(pending).resolves.toBe('dropped');
    const bar = getKeywordBar();
    expect(bar.turn).toBeNull();
    expect(bar.pending).toBe(false);
    expect(bar.retry).toBe(false);
  });

  it('기다리지 않을 때 다시 말할게요는 실패로 세지 않고 무시한다', () => {
    expect(retryPending()).toBe(false);
    expect(getKeywordBar().phase).toBe('empty');
  });

  it('낮은 신뢰도가 아닌 확인에서는 다시 말하기를 무시한다', async () => {
    const pending = askConfirm(turn);
    retryLowConfidence();
    expect(getKeywordBar().pending).toBe(true);
    expect(getKeywordBar().retry).toBe(false);
    expect(getKeywordBar().turn?.text).toBe(turn.text);
    confirmYes();
    await expect(pending).resolves.toBe('yes');
  });

  it('낮은 신뢰도만 버리고 일반 확인은 그대로 둔다', async () => {
    const low = askConfirm({ ...turn, lowConfidence: true });
    dropLowConfidence();
    expect(getKeywordBar().turn).toBeNull();
    expect(getKeywordBar().pending).toBe(false);
    await expect(low).resolves.toBe('dropped');

    const normal = askConfirm(turn);
    dropLowConfidence();
    expect(getKeywordBar().pending).toBe(true);
    expect(getKeywordBar().turn?.text).toBe(turn.text);
    confirmYes();
    await expect(normal).resolves.toBe('yes');
  });

  it('알아듣는 중이면 다시 듣기 표시를 끈다', () => {
    askConfirm({ ...turn, lowConfidence: true });
    retryLowConfidence();
    showRecognizing();
    expect(getKeywordBar().retry).toBe(false);
  });

  it('cutOff: true 로 들어온 turn 은 getKeywordBar().turn.cutOff 가 true', () => {
    askConfirm({ ...turn, cutOff: true });
    expect(getKeywordBar().turn.cutOff).toBe(true);
    dropPending();
  });

  it('낮은 신뢰도 확인은 버리면 문장도 없어진다', async () => {
    const pending = askConfirm({ ...turn, lowConfidence: true });
    dropLowConfidence();
    expect(getKeywordBar().turn).toBeNull();
    await expect(pending).resolves.toBe('dropped');
  });

  it('일반 확인은 버려도 직전 문장으로 남는다', async () => {
    const pending = askConfirm(turn);
    dropPending();
    const bar = getKeywordBar();
    expect(bar.turn?.text).toBe(turn.text);
    expect(bar.phase).toBe('sent');
    await expect(pending).resolves.toBe('dropped');
  });

  it('보낸 문장이 있으면 화면을 옮길 때 문장을 지운다', () => {
    askConfirm(turn);
    confirmYes();
    expect(getKeywordBar().phase).toBe('sent');
    clearForScreenChange();
    const bar = getKeywordBar();
    expect(bar.turn).toBeNull();
    expect(bar.phase).toBe('empty');
  });

  it('기다리던 확인은 화면을 옮기면 dropped 로 끝나고 문장도 없어진다', async () => {
    const pending = askConfirm(turn);
    clearForScreenChange();
    await expect(pending).resolves.toBe('dropped');
    expect(getKeywordBar().turn).toBeNull();
  });

  it('듣는 중에는 화면을 옮겨도 듣기 표시를 그대로 둔다', () => {
    showListening('D-06');
    clearForScreenChange();
    expect(getKeywordBar().phase).toBe('listening');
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
