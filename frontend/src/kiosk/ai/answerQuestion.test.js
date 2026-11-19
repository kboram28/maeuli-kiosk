// @vitest-environment jsdom
// AI 확인 질문 뒤 짧은 대답 바로 보내기 — 상태 함수 (11/19 PM B안)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  answeredLine,
  armQuestion,
  currentQuestion,
  matchShortAnswer,
  readyQuestion,
  releaseQuestion,
  takeQuestionAnswer,
} from './answerQuestion';
import { HELP_ID_KEY } from '../../kioskSession';

const heard = (text, extra = {}) => ({ text, confidence: 0.92, lowConfidence: false, screen: 'E-08', ...extra });

describe('짧은 대답 낱말 (PM 확정 목록)', () => {
  it('긍정 6개·부정 3개만, 앞뒤 문장부호는 무시', () => {
    ['응', '네', '예', '맞아요', '그래', '좋아요'].forEach((w) => expect(matchShortAnswer(w)?.kind).toBe('yes'));
    ['아니', '아니요', '아뇨'].forEach((w) => expect(matchShortAnswer(w)?.kind).toBe('no'));
    expect(matchShortAnswer(' 응. ')).toEqual({ word: '응', kind: 'yes' });
    expect(matchShortAnswer('응 그리고 우유도')).toBeNull();
    expect(matchShortAnswer('맞아')).toBeNull(); // 목록 밖은 기존 확인으로
    expect(matchShortAnswer('')).toBeNull();
  });

  it('표시 글은 받침에 맞춰 「으로/로」', () => {
    expect(answeredLine('응')).toBe('「응」으로 답했어요');
    expect(answeredLine('아니')).toBe('「아니」로 답했어요');
    expect(answeredLine('네')).toBe('「네」로 답했어요');
    expect(answeredLine('맞아요')).toBe('「맞아요」로 답했어요');
  });
});

describe('질문 걸기·유효·소진', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    releaseQuestion();
    window.sessionStorage.setItem(HELP_ID_KEY, 'HR001');
    armQuestion({ kind: 'pumasi_apply', id: 'HR001', text: "'풀 뽑기' 품앗이에 지원하시겠어요?" });
  });

  it('E-08 에서 소리가 끝난 뒤 듣기가 시작돼야 유효하고, 「응」은 한 번만 나온다', () => {
    expect(takeQuestionAnswer(heard('응'))).toBeNull(); // 아직 유효 전 → 기존 확인 (그리고 소진됨)
    armQuestion({ kind: 'pumasi_apply', id: 'HR001', text: '' });
    readyQuestion({ screen: 'E-08', speaking: false });
    expect(takeQuestionAnswer(heard('응'))).toMatchObject({ word: '응', kind: 'yes' });
    expect(takeQuestionAnswer(heard('응'))).toBeNull(); // 두 번째 「응」은 다시 실행되지 않는다
  });

  it('소리가 나오는 중이거나 E-08 이 아니면 유효로 두지 않는다', () => {
    readyQuestion({ screen: 'E-08', speaking: true });
    expect(currentQuestion().ready).toBe(false);
    readyQuestion({ screen: 'E-07', speaking: false });
    expect(currentQuestion().ready).toBe(false);
  });

  it('확인 화면이 다른 품앗이를 열고 있으면 쓰지 않는다', () => {
    readyQuestion({ screen: 'E-08', speaking: false });
    window.sessionStorage.setItem(HELP_ID_KEY, 'HR999');
    expect(takeQuestionAnswer(heard('응'))).toBeNull();
  });

  it('신뢰도가 낮거나 숫자가 없으면 기존 확인으로', () => {
    readyQuestion({ screen: 'E-08', speaking: false });
    expect(takeQuestionAnswer(heard('응', { lowConfidence: true }))).toBeNull();
    armQuestion({ kind: 'pumasi_apply', id: 'HR001', text: '' });
    readyQuestion({ screen: 'E-08', speaking: false });
    expect(takeQuestionAnswer(heard('응', { confidence: null }))).toBeNull();
  });

  it('다른 말이 오면 풀리고, 그 뒤의 「응」도 바로 가지 않는다', () => {
    readyQuestion({ screen: 'E-08', speaking: false });
    expect(takeQuestionAnswer(heard('응 그리고 우유도'))).toBeNull();
    expect(currentQuestion()).toBeNull();
    expect(takeQuestionAnswer(heard('응'))).toBeNull();
  });

  it('풀린 뒤(터치·화면 이동·세션 종료)에는 쓰지 않는다', () => {
    readyQuestion({ screen: 'E-08', speaking: false });
    releaseQuestion();
    expect(takeQuestionAnswer(heard('응'))).toBeNull();
  });
});
