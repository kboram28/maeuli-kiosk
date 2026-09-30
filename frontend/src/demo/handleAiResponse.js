// AI 응답으로 화면만 옮긴다. 모집·지원·주문 저장은 여기서 다시 부르지 않는다.
import { goIfMember, isMember } from '../guestAccess';
import { HELP_DRAFT_KEY, NOTICE_ID_KEY, NOTICE_VERSION_KEY } from '../kioskSession';
import { goToScreen, getScreenFromUrl, resolveScreen } from '../screenFlow';
import { endSession } from '../kiosk/session/endSession';
import { AI_RECORD_FALLBACK, AI_SCREEN_MAP, HELP_RESULT_ACTIONS } from './aiScreenMap';
import { writeAiHandoff } from './aiHandoff';
import { helpDraftFromAi } from './helpDraftFromAi';

let endStarted = false;

const TOGETHER_ACTIONS = ['PUMASI_MY_APPLICATION_LIST', 'PUMASI_CANCEL_LIST', 'PUMASI_CANCEL_COMPLETED'];
const COLLECT_ACTIONS = ['PUMASI_REQUEST_COLLECTING', 'PUMASI_REQUEST_COLLECTED'];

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

function goInternal(figmaOrCode, audio) {
  goToScreen(resolveScreen(figmaOrCode), audio);
}

function readStoredDraft() {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(HELP_DRAFT_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function blank(value) {
  return value == null || value === '';
}

// 할 일·날짜·시간 → E-02, 장소·인원·준비물 → E-03, 모두 있으면 확인(E-04).
function recruitScreen(draft) {
  if (blank(draft.task) || blank(draft.workDate) || blank(draft.timeSlot)) return 'E-02';
  if (blank(draft.place) || blank(draft.headcount) || blank(draft.equipment)) return 'E-03';
  return 'E-04';
}

function goMemberScreen(target, audio) {
  if (!isMember()) {
    goIfMember(target, audio);
    return;
  }
  goToScreen(target, audio);
}

function mineTab(action) {
  if (TOGETHER_ACTIONS.includes(action)) return 'together';
  if (HELP_RESULT_ACTIONS.includes(action)) return 'recruit';
  if (typeof action === 'string' && action.startsWith('PUMASI_REQUEST_')) return 'recruit';
  return null;
}

// 이미 내 품앗이면 탭만 바꾸고, 아니면 넘길 값을 저장한 뒤 연다.
function openMine(tab, audio, report) {
  const detail = { tab };
  if (report) detail.openReport = report.id ?? null;
  if (isMember() && getScreenFromUrl() === 'E-10') {
    window.dispatchEvent(new CustomEvent('kiosk-help-tab', { detail }));
    return;
  }
  writeAiHandoff(detail);
  goMemberScreen('E-10', audio);
}

function applyHelpDraft(res, action, audio) {
  if (!COLLECT_ACTIONS.includes(action)) return false;
  const incoming = helpDraftFromAi(res);
  if (!incoming) return false;
  const merged = { ...readStoredDraft(), ...incoming, aiFilled: Object.keys(incoming) };
  window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(merged));
  const target = recruitScreen(merged);
  if (isMember() && getScreenFromUrl() === target) {
    window.dispatchEvent(new Event('kiosk-help-draft'));
    return true;
  }
  goMemberScreen(target, audio);
  return true;
}

/**
 * 화면만 옮긴다. fromAi 이면 답 소리를 끊지 않는다.
 * should_end 또는 F-03 이면 종료만 하고, 표에 없는 화면은 이동하지 않는다.
 */
export async function handleAiResponse(res, { fromAi = false } = {}) {
  const screen = field(res, 'screen');
  const action = field(res, 'action');
  const shouldEnd = res?.should_end === true || res?.shouldEnd === true;
  const rule = ruleFor(screen);
  // AI가 연 화면에서는 답을 이어서 읽게 한다.
  const audio = fromAi ? { keepAudio: true } : {};

  if (shouldEnd || rule?.end || screen === 'F-03') {
    if (endStarted) return;
    endStarted = true;
    try {
      await endSession({ reason: 'speech' });
    } finally {
      endStarted = false;
    }
    return;
  }

  // 수집 중인 값은 저장 API 없이 초안에만 합친다. 등록은 COMPLETED 때 기존 E-05 로 간다.
  if (applyHelpDraft(res, action, audio)) return;

  if (HELP_RESULT_ACTIONS.includes(action)) {
    openMine('recruit', audio, { id: field(res, 'helpRequestId') });
    return;
  }

  if (!rule) {
    if (screen) console.warn('[ai] 표에 없는 화면이라 이동하지 않아요', screen);
    return;
  }

  let target = resolveScreen(rule.to);
  // 공지 번호가 같이 오면 목록이 아니라 그 공지 내용으로 연다.
  if (target === 'C-01') {
    const noticeId = field(res, 'noticeId');
    const versionNo = field(res, 'noticeVersionNo');
    if (noticeId && versionNo) {
      window.sessionStorage.setItem(NOTICE_ID_KEY, String(noticeId));
      window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(versionNo));
      target = 'C-02';
    }
  }

  if (rule.load) {
    const id = field(res, rule.id);
    if (!id) {
      goInternal(AI_RECORD_FALLBACK[rule.load], audio);
      return;
    }
    writeAiHandoff({ load: rule.load, id });
  }

  const tab = mineTab(action);
  if (target === 'E-10' && tab) {
    openMine(tab, audio);
    return;
  }

  if (rule.member && !isMember()) {
    goIfMember(target, audio);
    return;
  }
  goToScreen(target, audio);
}
