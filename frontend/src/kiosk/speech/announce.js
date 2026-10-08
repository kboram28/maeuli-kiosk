// 화면에 안내를 내고 같은 문장을 읽는다. 자막만 두고 소리를 빼먹지 않으려고 이 함수만 쓴다.
import { useEffect } from 'react';
import { addCaption } from '../ai/captions';
import { LISTEN_REQUEST, emit, setAiStatus } from '../events';
import { speak, speakWasStopped } from './speak';

function linesOf(value) {
  const source = Array.isArray(value) ? value : [value];
  return source.map((line) => String(line || '').trim()).filter(Boolean);
}

/**
 * 자막을 먼저 쌓고, 그다음 읽는다.
 * caption 이 꺼지면 이미 화면에 있는 문장이라 자막은 다시 안 쌓는다.
 * listenAfter 는 끝까지 읽었을 때만. 멈춤(STOPPED)이면 듣기를 켜지 않는다.
 * 소리 스위치는 여기서 보지 않는다. speak 한 곳만 본다.
 * @returns {Promise<boolean>} 끝까지 읽으면 true
 */
export async function announce(lines, {
  speech,
  caption = true,
  listenAfter = false,
  status = true,
} = {}) {
  const list = linesOf(lines);
  // speech 를 안 넘기면 화면에 낸 줄과 같은 줄을 읽는다.
  const spoken = speech ?? list;
  if (caption) {
    for (const line of list) addCaption('ai', `마을이 : ${line}`);
  }
  if (status) setAiStatus('speak');
  const ok = await speak(spoken);
  if (status) setAiStatus('idle');
  if (ok && listenAfter && !speakWasStopped()) emit(LISTEN_REQUEST);
  return ok;
}

/** 팝업·오류처럼 글자가 이미 보일 때. 열릴 때 한 번만 읽는다. */
export function useSpokenLines(active, lines) {
  const key = active ? linesOf(lines).join('\n') : '';
  useEffect(() => {
    if (!key) return undefined;
    announce(key.split('\n'), { caption: false, listenAfter: false });
    return undefined;
  }, [key]);
}

/** 화면에 뜬 오류 한 줄. 비우면 읽지 않는다. */
export function useSpokenError(message) {
  useSpokenLines(Boolean(String(message || '').trim()), [message]);
}
