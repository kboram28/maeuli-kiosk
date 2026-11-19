// @vitest-environment jsdom
// AI 「'풀 뽑기' 품앗이에 지원하시겠어요?」(pumasi_apply_confirm) 는 손으로 할 때처럼 확인 화면(E-08)을 연다 — 11/19
// 왜: 상세(E-07)를 열면 [함께하기] 버튼이 보여, 소리는 묻는데 화면은 누르라고 해서 어긋났다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 소리·세션 종료는 이 시험과 상관없으니 가짜로 바꾼다(서버·스피커를 부르지 않게)
vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';
import { readAiHandoff } from './aiHandoff';
import { currentQuestion, releaseQuestion } from './answerQuestion';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { HELP_APPLY_KEY, HELP_ID_KEY } from '../../kioskSession';

const CONFIRM = {
  action: 'pumasi_apply_confirm',
  screen: 'E-07', // 서버 화면표가 아직 E-07 이어도 Front 는 확인(E-08)을 연다
  help_request_id: 'HR001',
  response: "'풀 뽑기' 품앗이에 지원하시겠어요?\n날짜: 2026-11-23\n시간: 종일\n장소: 경로당 앞",
};

describe('AI 지원 확인 질문 → 확인 화면(E-08)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    releaseQuestion();
    goToScreen('E-06');
  });

  it('번호가 오면 E-08 로 가고, 그 품앗이 번호와 「AI 가 연 확인」 표시를 남긴다', async () => {
    await handleAiResponse(CONFIRM, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-08');
    expect(window.sessionStorage.getItem(HELP_ID_KEY)).toBe('HR001');
    expect(readAiHandoff()).toMatchObject({ load: 'helpApplyConfirm', id: 'HR001' });
    // 11/19 PM B안: 이 질문에 짧은 대답을 받을 준비(아직 유효 전 — 소리가 끝나고 듣기가 시작돼야 유효)
    expect(currentQuestion()).toMatchObject({ kind: 'pumasi_apply', id: 'HR001', ready: false });
  });

  it('AI 가 화면을 E-08 로 보내도 같게 동작하고, 「표에 없는 화면」으로 보지 않는다', async () => {
    const res = { ...CONFIRM, screen: 'E-08', awaiting_answer: true };
    await handleAiResponse(res, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-08');
    expect(currentQuestion()).toMatchObject({ id: 'HR001' });
    expect(aiResponseNeedsLook(res)).toBe(false);
  });

  it('awaiting_answer 가 false 면 E-08 은 열되 짧은 대답 바로 보내기는 걸지 않는다', async () => {
    await handleAiResponse({ ...CONFIRM, screen: 'E-08', awaiting_answer: false }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-08');
    expect(currentQuestion()).toBeNull();
  });

  it('다른 AI 답이 오면 걸어 둔 질문은 풀린다', async () => {
    await handleAiResponse(CONFIRM, { fromAi: true });
    await handleAiResponse({ action: 'pumasi_apply_selection', screen: 'E-06', response: '알겠습니다. 다른 품앗이를 골라 주세요.' }, { fromAi: true });
    expect(currentQuestion()).toBeNull();
  });

  it('지난 미리보기가 남아 있으면 지운다(다른 품앗이의 겹침 안내가 섞이지 않게)', async () => {
    window.sessionStorage.setItem(HELP_APPLY_KEY, JSON.stringify({ checks: { slot_duplicate: true } }));
    await handleAiResponse(CONFIRM, { fromAi: true });
    expect(window.sessionStorage.getItem(HELP_APPLY_KEY)).toBeNull();
  });

  it('고른 품앗이(PUMASI_APPLY_SELECTED)는 지금처럼 상세(E-07)를 연다', async () => {
    await handleAiResponse({ action: 'PUMASI_APPLY_SELECTED', screen: 'E-07', help_request_id: 'HR002' }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-07');
    expect(readAiHandoff()?.load).not.toBe('helpApplyConfirm');
  });

  it('번호 없이 문장만 오면 지금처럼 목록에서 같은 할 일을 찾는다', async () => {
    await handleAiResponse({ ...CONFIRM, help_request_id: null }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-06');
    expect(readAiHandoff()).toMatchObject({ load: 'helpApplyDetail', task: '풀 뽑기', workDate: '2026-11-23' });
  });
});
