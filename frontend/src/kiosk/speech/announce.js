// 화면에 안내를 내고 같은 문장을 읽는다. 자막만 두고 소리를 빼먹지 않으려고 이 함수만 쓴다.
import { useEffect, useRef, useState } from 'react';
import { addCaption } from '../ai/captions';
import { LISTEN_REQUEST, emit, setAiStatus } from '../events';
import { getPlayToken, isSpeaking, speak, stopSpeaking } from './speak';

function linesOf(value) {
  const source = Array.isArray(value) ? value : [value];
  return source.map((line) => String(line || '').trim()).filter(Boolean);
}

/**
 * 자막을 먼저 쌓고, 그다음 읽는다.
 * caption 이 꺼지면 이미 화면에 있는 문장이라 자막은 다시 안 쌓는다.
 * listenAfter 는 끝까지 읽었을 때만. 양보·멈춤이면 듣기를 켜지 않는다.
 * 소리 스위치는 여기서 보지 않는다. speak 한 곳만 본다.
 * @returns {Promise<boolean>} 끝까지 읽으면 true
 */
export async function announce(lines, {
  speech,
  caption = true,
  listenAfter = false,
  status = true,
  priority = 'normal',
  onToken,
  onLine,
} = {}) {
  const list = linesOf(lines);
  // speech 를 안 넘기면 화면에 낸 줄과 같은 줄을 읽는다.
  const spoken = speech ?? list;
  if (caption) {
    for (const line of list) addCaption('ai', `마을이 : ${line}`);
  }
  if (status) setAiStatus('speak');
  let myToken = null;
  const ok = await speak(spoken, {
    priority,
    onLine,
    onToken: (token) => {
      myToken = token;
      onToken?.(token);
    },
  });
  // 왜: 끊긴 앞 멘트가 늦게 끝나며 새 멘트의 「말하는 중」 표시를 지우지 않게. 소리 꺼짐처럼 토큰이 없으면 끝까지 읽힌 경우만 끈다. 10/15
  // 왜: 화면이 자기 소리를 끄고 뒤를 이을 멘트가 없으면 말하는 중 표시를 끈다. 새 멘트가 이미 읽고 있으면 건드리지 않는다. 10/15
  if (status && (ok || getPlayToken() === myToken || !isSpeaking())) setAiStatus('idle');
  // 왜: 전역 멈춤 표시는 다음 멘트가 덮어쓴다. 이 멘트가 끝까지 읽혔을 때만 듣기를 연다. 10/15
  if (ok && listenAfter) emit(LISTEN_REQUEST);
  return ok;
}

// 왜: 들어올 때 붙여 읽을 줄만 있고 화면 문장이 없을 때(E-10) 쓰는 이름표. 화면 문장과 겹치지 않는 값이면 된다
const ENTRY_ONLY_KEY = '\u0000entry';

/**
 * 화면에 들어온 뒤 「한 번만」 붙여 읽을 줄을 만든다. 화면 컴포넌트가 새로 그려질 때(=화면에 들어올 때) 새로 생긴다.
 * useSpokenLines 의 entry 옵션으로 넘기면, 그 화면에서 처음 읽는 멘트 끝에 이 줄이 붙는다.
 * - 끝까지 읽혔거나(소리 꺼짐 포함) 이 줄을 틀기 시작했으면 「읽음」이 된다 → 팝업을 닫거나 칸을 오가도 다시 읽지 않는다
 * - 앞 멘트가 끊겨 이 줄까지 못 갔으면 그대로 남아 다음 멘트 끝에 붙는다(한 번은 꼭 듣게)
 * 왜: 같은 화면에서 인사와 안내를 따로 읽으면 소리가 겹친다. 한 흐름으로 이어 읽는다(11/15 PM 확정 C안)
 * @param {string|string[]} lines 붙일 줄
 */
export function useEntryGuide(lines) {
  const ref = useRef(null);
  if (ref.current === null) ref.current = { lines: linesOf(lines), done: false };
  return ref.current;
}

/**
 * 팝업·오류처럼 글자가 이미 보일 때. 열릴 때 한 번만 읽는다. 기본 순위는 screen.
 * entry 를 넘기면(useEntryGuide) 아직 안 읽은 들어올 때 안내를 끝에 붙여 읽는다.
 * 왜: 붙일지 말지는 이름표(key)에 넣지 않는다. 넣으면 안내를 읽은 뒤 다시 그려질 때 이름표가 바뀌어 화면 문장을 또 읽는다
 */
export function useSpokenLines(active, lines, { priority = 'screen', entry = null } = {}) {
  const own = active ? linesOf(lines).join('\n') : '';
  // 왜: 화면 문장이 없어도 들어올 때 안내는 읽어야 한다. 이 이름표는 한 번 정해지면 바뀌지 않아 다시 읽지 않는다
  const key = own || (active && entry ? ENTRY_ONLY_KEY : '');
  useEffect(() => {
    if (!key) return undefined;
    const base = key === ENTRY_ONLY_KEY ? [] : key.split('\n');
    const tail = entry && !entry.done ? entry.lines : [];
    const all = [...base, ...tail];
    if (!all.length) return undefined;
    const tailAt = tail.length ? base.length : -1; // 왜: 붙인 안내의 첫 줄 번호. 이 줄을 틀기 시작하면 읽은 것으로 본다
    let myToken = null;
    let cut = false;
    announce(all, {
      caption: false,
      listenAfter: false,
      priority,
      onToken: (token) => { myToken = token; },
      onLine: (index) => {
        if (tailAt >= 0 && index >= tailAt) entry.done = true;
      },
    }).then((ok) => {
      // 왜: 소리 꺼짐은 줄 신호 없이 true 로 끝난다. 이것도 「들어올 때 한 번」을 쓴 것으로 본다. 끊김·양보는 남겨 다음에 붙인다
      if (ok && !cut && tailAt >= 0) entry.done = true;
    });
    // 왜: 화면·팝업이 닫히면 내가 시작한 소리만 끈다. 무조건 끄면 AI 답까지 끊긴다. StrictMode 첫 실행 소리도 여기서 꺼진다. 10/15
    return () => {
      cut = true;
      if (myToken != null) stopSpeaking(myToken);
    };
    // 왜: entry 는 화면에 머무는 동안 같은 상자다. 상자 안 done 만 바뀌므로 다시 읽을 이유가 아니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, priority]);
}

/**
 * 화면 문장을 읽으면서 「지금 몇 번째 줄을 읽는지」를 돌려준다. 동의 화면 읽는 순서 강조용. 11/09
 * - line : 지금 소리가 나는 줄 번호. 읽기 전·끝난 뒤·멈춘 뒤·소리 꺼짐이면 -1
 * - reached : 지금까지 소리를 틀기 시작한 가장 뒤 줄 번호. 소리 꺼짐·실패로 한 줄도 못 읽으면 -1
 * 소리 스위치·순위 양보는 speak 가 정한다. 여기서는 신호만 받아 적는다.
 */
export function useReadAlong(active, lines, { priority = 'screen' } = {}) {
  const key = active ? linesOf(lines).join('\n') : '';
  const [state, setState] = useState({ key: '', line: -1, reached: -1 });
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    let myToken = null;
    setState({ key, line: -1, reached: -1 });
    announce(key.split('\n'), {
      caption: false,
      listenAfter: false,
      priority,
      onToken: (token) => { myToken = token; },
      onLine: (index) => {
        if (!alive) return;
        setState((prev) => ({ key, line: index, reached: Math.max(prev.key === key ? prev.reached : -1, index) }));
      },
    }).then(() => {
      // 왜: 끝까지 읽었든 멈췄든 소리가 더 안 나니 강조는 끈다. 어디까지 읽었는지(reached)는 남긴다.
      if (alive) setState((prev) => ({ ...prev, key, line: -1 }));
    });
    // 왜: 화면이 닫히면 내가 시작한 소리만 끈다(useSpokenLines 와 같음).
    return () => {
      alive = false;
      if (myToken != null) stopSpeaking(myToken);
    };
  }, [key, priority]);
  // 왜: 문장이 바뀐 첫 렌더에서 옛 줄 번호가 잠깐 보이지 않게 한다.
  if (state.key !== key) return { line: -1, reached: -1 };
  return { line: state.line, reached: state.reached };
}

/** 화면에 뜬 오류 한 줄. 비우면 읽지 않는다. */
export function useSpokenError(message) {
  useSpokenLines(Boolean(String(message || '').trim()), [message]);
}
