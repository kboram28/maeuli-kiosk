// @vitest-environment jsdom
// 말로 내 정보(A-09) 칸·내가 모집한 품앗이 탭을 연다 (11/16)
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { MEMBER_NAME_KEY } from '../../kioskSession';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { MY_INFO_PANEL_EVENT, MY_INFO_PANEL_KEY } from '../face/myInfoNav';
import { readAiHandoff } from './aiHandoff';
import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';

describe('말로 내 정보·내가 모집한 품앗이', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('A-05');
  });

  const asMember = () => window.sessionStorage.setItem(MEMBER_NAME_KEY, '김영수');

  it('회원 · A-05 · OPEN_MY_APPLICATIONS 는 A-09 로 가고 칸 값은 history', async () => {
    asMember();
    const moved = await handleAiResponse({
      action: 'OPEN_MY_APPLICATIONS',
      screen: 'A-09',
    }, { fromAi: true });
    expect(moved).toBe('A-09');
    expect(getScreenFromUrl()).toBe('A-09');
    expect(window.sessionStorage.getItem(MY_INFO_PANEL_KEY)).toBe('history');
  });

  it('회원 · A-05 · OPEN_SAVED_NEWS 는 칸 값 welfare', async () => {
    asMember();
    const moved = await handleAiResponse({
      action: 'OPEN_SAVED_NEWS',
      screen: 'A-09',
    }, { fromAi: true });
    expect(moved).toBe('A-09');
    expect(window.sessionStorage.getItem(MY_INFO_PANEL_KEY)).toBe('welfare');
  });

  it('회원 · A-05 · OPEN_MY_INFO 는 A-09 로 가고 칸 값을 지운다', async () => {
    asMember();
    window.sessionStorage.setItem(MY_INFO_PANEL_KEY, 'history');
    const moved = await handleAiResponse({
      action: 'OPEN_MY_INFO',
      screen: 'A-09',
    }, { fromAi: true });
    expect(moved).toBe('A-09');
    expect(getScreenFromUrl()).toBe('A-09');
    expect(window.sessionStorage.getItem(MY_INFO_PANEL_KEY)).toBeNull();
  });

  it('비회원 · A-05 · OPEN_MY_APPLICATIONS 는 본인 확인으로 가고 칸 값 history 는 남는다', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_MY_APPLICATIONS',
      screen: 'A-09',
    }, { fromAi: true });
    expect(['A-02', 'A-06']).toContain(getScreenFromUrl());
    expect(moved).toBe(getScreenFromUrl());
    expect(window.sessionStorage.getItem(MY_INFO_PANEL_KEY)).toBe('history');
  });

  it('회원 · 이미 A-09 · OPEN_MY_APPLICATIONS 는 화면을 두고 칸 신호만 보낸다', async () => {
    asMember();
    goToScreen('A-09');
    let detail = null;
    const onPanel = (event) => { detail = event.detail; };
    window.addEventListener(MY_INFO_PANEL_EVENT, onPanel);
    const moved = await handleAiResponse({
      action: 'OPEN_MY_APPLICATIONS',
      screen: 'A-09',
    }, { fromAi: true });
    window.removeEventListener(MY_INFO_PANEL_EVENT, onPanel);
    expect(moved).toBe('A-09');
    expect(getScreenFromUrl()).toBe('A-09');
    expect(detail?.panel).toBe('history');
    expect(window.sessionStorage.getItem(MY_INFO_PANEL_KEY)).toBeNull();
  });

  it('회원 · E-10 · PUMASI_MY_REQUEST_LIST 는 내가 모집한 일 탭 신호를 보낸다', async () => {
    asMember();
    goToScreen('E-10');
    let detail = null;
    const onTab = (event) => { detail = event.detail; };
    window.addEventListener('kiosk-help-tab', onTab);
    const moved = await handleAiResponse({
      action: 'PUMASI_MY_REQUEST_LIST',
      screen: 'E-10',
    }, { fromAi: true });
    window.removeEventListener('kiosk-help-tab', onTab);
    expect(moved).toBe('E-10');
    expect(detail?.tab).toBe('recruit');
  });

  it('OPEN_MY_APPLICATIONS 는 조종 창을 주황색으로 칠하지 않는다', () => {
    expect(aiResponseNeedsLook({ action: 'OPEN_MY_APPLICATIONS', screen: 'A-09' })).toBe(false);
  });

  it('품앗이 화면에서 PUMASI_MY_APPLICATION_LIST 는 E-10 함께할 일 탭으로 간다', async () => {
    asMember();
    goToScreen('E-01');
    const moved = await handleAiResponse({
      action: 'PUMASI_MY_APPLICATION_LIST',
      screen: 'E-10',
    }, { fromAi: true });
    expect(moved).toBe('E-10');
    expect(getScreenFromUrl()).toBe('E-10');
    expect(readAiHandoff()?.tab).toBe('together');
  });
});
