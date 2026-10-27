import { describe, expect, it } from 'vitest';
import { createIdleFaceGate } from './idleFaceGate';

function clock() {
  let time = 0;
  return {
    now: () => time,
    advance(ms) {
      time += ms;
    },
  };
}

describe('대기 화면 재로그인 막기', () => {
  it('needLeave 이면 아직 결과를 쓰지 않는다', () => {
    const gate = createIdleFaceGate({ needLeave: true, leaveMs: 2000, now: () => 0 });
    expect(gate.canUse()).toBe(false);
  });

  it('NO_FACE 가 leaveMs 만큼 이어져야 다시 쓴다', () => {
    const tick = clock();
    const gate = createIdleFaceGate({ needLeave: true, leaveMs: 2000, now: tick.now });
    gate.onStatus('NO_FACE');
    tick.advance(1999);
    gate.onStatus('NO_FACE');
    expect(gate.canUse()).toBe(false);
    tick.advance(1);
    gate.onStatus('NO_FACE');
    expect(gate.canUse()).toBe(true);
  });

  it('중간에 다른 상태가 오면 NO_FACE 시간을 처음부터 센다', () => {
    const tick = clock();
    const gate = createIdleFaceGate({ needLeave: true, leaveMs: 2000, now: tick.now });
    gate.onStatus('NO_FACE');
    tick.advance(1500);
    gate.onStatus('HOLDING');
    tick.advance(1500);
    gate.onStatus('NO_FACE');
    expect(gate.canUse()).toBe(false);
    tick.advance(2000);
    gate.onStatus('NO_FACE');
    expect(gate.canUse()).toBe(true);
  });

  it('requireLeave 뒤에는 다시 막는다', () => {
    const gate = createIdleFaceGate({ needLeave: false, leaveMs: 2000, now: () => 0 });
    expect(gate.canUse()).toBe(true);
    gate.requireLeave();
    expect(gate.canUse()).toBe(false);
  });
});
