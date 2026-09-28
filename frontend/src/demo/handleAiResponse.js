// AI 응답으로 화면만 옮긴다. 모집·지원·주문 저장은 여기서 다시 부르지 않는다.
import { goIfMember, isMember } from '../guestAccess';
import { goToScreen, resolveScreen } from '../screenFlow';
import { endSession } from '../kiosk/session/endSession';
import { AI_RECORD_FALLBACK, AI_SCREEN_MAP } from './aiScreenMap';
import { writeAiHandoff } from './aiHandoff';

const WAIT_MS = 1500;
let endStarted = false;

function wait(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

// 클라이언트는 아직 snake_case 다. camelCase 가 오면 그것도 읽는다.
function field(res, camel) {
  if (res?.[camel] != null && res[camel] !== '') return res[camel];
  const snake = camel.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const value = res?.[snake];
  return value == null || value === '' ? null : value;
}

function ruleFor(screen) {
  if (!screen) return null;
  if (AI_SCREEN_MAP[screen]) return AI_SCREEN_MAP[screen];
  const found = Object.values(AI_SCREEN_MAP).find((rule) => rule.to === screen);
  return found || null;
}

function goInternal(figmaOrCode) {
  goToScreen(resolveScreen(figmaOrCode));
}

/**
 * res.response 를 읽은 뒤에 부른다.
 * should_end 또는 F-03 이면 종료만 하고, 표에 없는 화면은 이동하지 않는다.
 */
export async function handleAiResponse(res) {
  const screen = field(res, 'screen');
  const shouldEnd = res?.should_end === true || res?.shouldEnd === true;
  const rule = ruleFor(screen);

  if (shouldEnd || rule?.end || screen === 'F-03') {
    if (endStarted) return;
    endStarted = true;
    await wait(WAIT_MS);
    try {
      await endSession({ reason: 'speech' });
    } finally {
      endStarted = false;
    }
    return;
  }

  if (!rule) {
    if (screen) console.warn('[ai] 표에 없는 화면이라 이동하지 않아요', screen);
    return;
  }

  await wait(WAIT_MS);

  const target = resolveScreen(rule.to);
  if (rule.load) {
    const id = field(res, rule.id);
    if (!id) {
      goInternal(AI_RECORD_FALLBACK[rule.load]);
      return;
    }
    writeAiHandoff({ load: rule.load, id });
  }

  if (rule.member && !isMember()) {
    goIfMember(target);
    return;
  }
  goToScreen(target);
}
