import { describe, expect, it } from 'vitest';
import { createLeaveWatch } from './leaveWatch';

function clock() {
  let time = 0;
  return {
    now: () => time,
    advance(ms) {
      time += ms;
    },
  };
}

function watchAt(tick) {
  return createLeaveWatch({ hideAfterMs: 1500, endAfterMs: 10000, now: tick.now });
}

describe('자리 비움 판단', () => {
  it('NO_FACE 1초는 그대로이고 1.5초면 자리 비움이다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1000);
    expect(watch.tick()).toBe('present');
    tick.advance(500);
    expect(watch.tick()).toBe('hidden');
  });

  it('자리 비움 9초 뒤 얼굴이 보이면 끝내지 않는다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1500);
    expect(watch.tick()).toBe('hidden');
    tick.advance(9000);
    watch.onStatus('FACE');
    expect(watch.tick()).toBe('present');
  });

  it('자리 비움 9초 뒤 말·터치가 오면 끝내지 않는다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1500);
    expect(watch.tick()).toBe('hidden');
    tick.advance(9000);
    watch.onActivity();
    expect(watch.tick()).toBe('present');
  });

  it('자리 비움 10초면 end 를 한 번만 준다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1500);
    expect(watch.tick()).toBe('hidden');
    tick.advance(10000);
    expect(watch.tick()).toBe('end');
    expect(watch.tick()).not.toBe('end');
  });

  it('보류 중에는 10초가 지나도 끝내지 않고, 풀린 뒤 다시 10초를 센다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1500);
    expect(watch.tick()).toBe('hidden');
    watch.setHold(true);
    tick.advance(10000);
    expect(watch.tick()).toBe('hidden');
    watch.setHold(false);
    tick.advance(9999);
    expect(watch.tick()).toBe('hidden');
    tick.advance(1);
    expect(watch.tick()).toBe('end');
  });

  it('NO_FACE 사이에 다른 코드가 오면 1.5초를 처음부터 센다', () => {
    const tick = clock();
    const watch = watchAt(tick);
    watch.onStatus('NO_FACE');
    tick.advance(1000);
    watch.onStatus('HOLDING');
    tick.advance(1000);
    watch.onStatus('NO_FACE');
    tick.advance(1499);
    expect(watch.tick()).toBe('present');
    tick.advance(1);
    expect(watch.tick()).toBe('hidden');
  });
});
