// @vitest-environment jsdom
// longPressRelease — 길게 눌렀다 뗀 것도 짧은 누름과 같게 처리되는지 확인
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONG_MS, WAIT_NATIVE_MS,
  handleClick, handleContextMenu, handlePointerCancel, handlePointerDown, handlePointerUp,
  _resetLongPressForTest,
} from './longPressRelease';

// 버튼 하나를 (0,0)~(100,100) 자리에 둔다
function makeButton() {
  const btn = document.createElement('button');
  btn.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 100 });
  document.body.appendChild(btn);
  return btn;
}

// 포인터 이벤트 흉내 (jsdom 에는 PointerEvent 가 없어 필요한 값만 담는다)
const ev = (target, x, y, extra = {}) => ({
  target, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', button: 0, isPrimary: true, ...extra,
});

describe('longPressRelease', () => {
  let btn;
  let onClick;
  beforeEach(() => {
    vi.useFakeTimers();
    _resetLongPressForTest();
    document.body.innerHTML = '';
    btn = makeButton();
    onClick = vi.fn();
    btn.addEventListener('click', onClick);
  });
  afterEach(() => vi.useRealTimers());

  it('길게 누르고 버튼 안에서 떼면 click 한 번', () => {
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 300);
    handlePointerUp(ev(btn, 52, 51));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('짧게 누르면 대신 보내지 않는다 (브라우저 click 에 맡김)', () => {
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(100);
    handlePointerUp(ev(btn, 50, 50));
    vi.advanceTimersByTime(WAIT_NATIVE_MS * 2);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('브라우저가 click 을 스스로 보냈으면 두 번 누르지 않는다', () => {
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 50, 50));
    handleClick({ target: btn }); // 브라우저 click
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled(); // 우리 쪽 click 은 안 나감
  });

  it('버튼 밖에서 떼면 누름 아님', () => {
    handlePointerDown(ev(btn, 90, 90));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 110, 95));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('누른 채 밀었으면 누름 아님', () => {
    handlePointerDown(ev(btn, 10, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 80, 50));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('잠긴 버튼은 누르지 않는다', () => {
    btn.disabled = true;
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 50, 50));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('기다리는 사이 화면이 바뀌어 버튼이 사라지면 누르지 않는다', () => {
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 50, 50));
    btn.remove();
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('pointercancel 이 오면 누름 아님', () => {
    handlePointerDown(ev(btn, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerCancel(ev(btn, 50, 50));
    handlePointerUp(ev(btn, 50, 50));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('마우스는 건드리지 않는다 (원래 click 이 옴)', () => {
    handlePointerDown(ev(btn, 50, 50, { pointerType: 'mouse' }));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 50, 50, { pointerType: 'mouse' }));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('버튼 안 글자를 눌러도 버튼으로 처리', () => {
    const span = document.createElement('span');
    btn.appendChild(span);
    handlePointerDown(ev(span, 50, 50));
    vi.advanceTimersByTime(LONG_MS + 100);
    handlePointerUp(ev(btn, 50, 50));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('길게 누르기·오른쪽 클릭 메뉴는 모두 막는다 (키오스크 화면 전용)', () => {
    const touchMenu = { pointerType: 'touch', preventDefault: vi.fn() };
    handleContextMenu(touchMenu);
    expect(touchMenu.preventDefault).toHaveBeenCalled();
    const mouseMenu = { pointerType: 'mouse', preventDefault: vi.fn() };
    handleContextMenu(mouseMenu);
    expect(mouseMenu.preventDefault).toHaveBeenCalled();
  });

  it('마우스로 잡히는 터치 모니터: 꾹 눌러 오른쪽 클릭이 와도 누름 한 번', () => {
    handlePointerDown(ev(btn, 50, 50, { pointerType: 'mouse', button: 2 }));
    vi.advanceTimersByTime(1500);
    handlePointerUp(ev(btn, 50, 50, { pointerType: 'mouse', button: 2 }));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('오른쪽 버튼이라도 버튼 밖에서 떼면 누름 아님', () => {
    handlePointerDown(ev(btn, 50, 50, { pointerType: 'mouse', button: 2 }));
    handlePointerUp(ev(btn, 150, 50, { pointerType: 'mouse', button: 2 }));
    vi.advanceTimersByTime(WAIT_NATIVE_MS);
    expect(onClick).not.toHaveBeenCalled();
  });
});
