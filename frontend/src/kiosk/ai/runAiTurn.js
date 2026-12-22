// 말 한 번을 AI 에 보내고 자막·이동·읽기까지 끝낸다.
// 조종 창과 듣기(voice)가 같이 쓴다. 채널이나 voice 파일은 여기서 가져오지 않는다.
import { getSessionToken } from '../../api/client';
import { postAiChat } from '../../api/kiosk';
import { ensureSession } from '../../ensureSession';  // [백엔드 추가] 261222 — 보안 점검 C: 서버가 세션 없는 AI 대화를 거절한다
import { MARKET_CART_CLEARED_KEY, SESSION_ID_KEY } from '../../kioskSession';
import { BUSY, emit, markActivity, markBusy, setAiStatus } from '../events';
import { announce } from '../speech/announce';
import { addCaption } from './captions';
import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';
import { getScreenFromUrl } from '../../screenFlow';
import { currentScreenContext } from './screenContext'; // /api/ai/chat 에 실을 지금 화면
import { tryVoiceNav, tryLeaveAnswer } from '../menu/voiceNav'; // 「뒤로 가」「처음으로」 바로 이동

const THREAD_KEY = 'kiosk-ai-thread';
const BUSY_LIMIT_MS = 45000;

// 앞 답이 끝나기 전에 다음 말이 들어오면 거절한다. 한 탭에 잠금은 하나다.
let busy = false;
let busyGen = 0;
let busyTimer = null;

function answerSentences(res, answer) {
  const list = res?.response_sentences;
  if (Array.isArray(list) && list.length) return list;
  return [answer];
}

function clearBusyWatch() {
  if (busyTimer) window.clearTimeout(busyTimer);
  busyTimer = null;
}

// 소리 재생이 끝나지 않으면 세션 타이머가 영원히 멈추지 않게 45초 뒤 잠금을 푼다.
function armBusyWatch(gen) {
  clearBusyWatch();
  busyTimer = window.setTimeout(() => {
    if (gen !== busyGen || !busy) return;
    busy = false;
    // stalled 는 평소의 잠금 해제와 구분한다. 조종 창이 「읽는 중」 안내만 지우게 한다.
    emit(BUSY, { busy: false, stalled: true });
    markActivity();
    console.warn('[ai] 답변 읽기가 45초를 넘겨 화면 잠금을 풀어요');
  }, BUSY_LIMIT_MS);
}

function emptyResult(answer = '') {
  return {
    ok: false,
    answer,
    screen: null,
    action: null,
    moved: null,
    shouldEnd: false,
    res: null,
    unknown: false,
  };
}

/**
 * @param {string} text
 * @param {{ source?: 'voice' | 'operator', canMove?: () => boolean, sttTranscriptId?: string|null }} [options]
 * source 는 말을 넣은 쪽이다. 잠금·순서는 양쪽이 같다. 3단계에서 터치를 가를 때 쓴다.
 * canMove 가 false 면 화면은 그대로 두고 자막과 소리만 낸다.
 * sttTranscriptId 는 이 문장을 낸 음성 인식. 조종 창·글자 입력은 null.
 */
export async function runAiTurn(text, { source = 'operator', canMove = () => true, sttTranscriptId = null } = {}) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return emptyResult();
  if (busy) return { busy: true };

  // 「뒤로 가」「처음으로」는 AI 에 보내지 않고 버튼과 같은 이동을 바로 한다(voiceNav).
  // 조종 창에서 친 글자, 키워드 확인창에서 [맞아요]를 누른 말도 여기로 온다. 화면을 옮겨도 될 때만.
  if (canMove() !== false) {
    // F-02(작성하던 내용을 그만둘까요?)의 「네·나갈래」「아니·계속 쓸래」는 버튼과 같게 바로 처리한다(FE-F12 11/10)
    const answer = tryLeaveAnswer(trimmed);
    if (answer) {
      addCaption('user', `나 : ${trimmed}`); // 문자로 보기에 남긴다
      return {
        ...emptyResult(),
        ok: true,
        action: answer === 'leave' ? 'LEAVE_DRAFT' : 'KEEP_DRAFT', // 조종 창 로그에 보이는 이름(프론트 전용)
        moved: getScreenFromUrl(),
      };
    }
    const navKind = tryVoiceNav(trimmed);
    if (navKind) {
      addCaption('user', `나 : ${trimmed}`); // 문자로 보기에 남긴다
      return {
        ...emptyResult(),
        ok: true,
        action: navKind === 'back' ? 'GO_BACK' : 'GO_HOME', // 조종 창 로그에 보이는 이름(AI 요청 이름과 같게)
        moved: getScreenFromUrl(),
      };
    }
  }

  busy = true;
  const gen = ++busyGen;
  markActivity();
  markBusy(true);
  armBusyWatch(gen);
  try {
    // 답을 기다리는 동안은 듣는 중이 아니라 처리 중이다.
    setAiStatus('process');
    addCaption('user', `나 : ${trimmed}`);
    let threadId = window.sessionStorage.getItem(THREAD_KEY) || '';
    if (!threadId) {
      threadId = crypto.randomUUID?.() || `th-${Date.now()}`;
      window.sessionStorage.setItem(THREAD_KEY, threadId);
    }
    // 왜(11/17 A-04F): 답을 받는 사이에 화면이 바뀌어도, 요청할 때 보낸 화면 코드로 제안을 떠났는지 판단한다.
    const asked = currentScreenContext();
    const marketCartCleared = window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY) === '1';
    // [백엔드 추가] 261222 — 보안 점검 C: 세션을 만들기 전에 말을 걸어도 되도록 먼저 세션을 확보한다
    // (서버가 세션 없는 대화를 SESSION_INVALID 로 거절하므로, 없으면 "세션 끝남" 안내로 잘못 빠진다)
    await ensureSession().catch(() => {});
    const res = await postAiChat({
      message: trimmed,
      threadId,
      sessionId: window.sessionStorage.getItem(SESSION_ID_KEY) || '',
      sessionToken: getSessionToken() || '',
      // 보내는 순간의 화면 코드·대상 ID — AI 가 「몇 번째 공지」를 지금 화면 목록에서 세고, 화면이 바뀌면 기다리던 질문을 지운다
      ...asked,
      // 왜(11/18): 음성으로 나온 문장만 그 인식 id 를 싣는다. 없으면 postAiChat 이 칸을 뺀다.
      sttTranscriptId,
      marketCartCleared,
    });
    if (marketCartCleared) window.sessionStorage.removeItem(MARKET_CART_CLEARED_KEY);
    // 왜(11/19): 응답을 받은 뒤에 끈다. 요청이 실패하면 다음 요청에 다시 실린다
    const nextThread = res?.thread_id || res?.threadId;
    if (nextThread) window.sessionStorage.setItem(THREAD_KEY, nextThread);
    const answer = res?.response || '';
    // 종료는 인사를 끝까지 들은 뒤에 대기 화면으로 간다. 음성으로 들어온 답만 끝난 뒤 듣기를 켠다.
    const shouldEnd = res?.shouldEnd === true || res?.should_end === true || res?.screen === 'F-03';
    // 종료 답 뒤에는 다시 듣지 않는다. 작별이 끝난 뒤 마이크를 열지 않기 위해서다.
    const enrollQuiet = res?.action === 'FACE_ENROLL_YES' || res?.action === 'FACE_ENROLL_NO';
    const sayAnswer = () => {
      // 왜(11/17 A-04F): 동의 화면과 선 멘트가 바로 읽는다. AI 가 문장을 보내도 자막·소리·듣기를 겹치지 않는다.
      if (enrollQuiet) return Promise.resolve(false);
      return announce(answerSentences(res, answer), {
        speech: res?.speech_sentences ?? undefined,   // 추가: 있으면 이것만 읽고, 자막은 그대로 전체
        listenAfter: source === 'voice' && !shouldEnd,
        // 왜: 화면을 먼저 연 뒤 답을 읽으므로, 새 화면 멘트가 이 답을 끊으면 안 된다. 10/15
        priority: 'ai',
      });
    };
    let moved = null;
    const allowMove = canMove() !== false;
    if (shouldEnd) {
      await sayAnswer();
      if (allowMove) moved = await handleAiResponse(res || {}, { sentScreen: asked.screen });
    } else if (allowMove) {
      // 화면을 먼저 연 뒤에 그 위에서 답을 읽는다.
      try {
        moved = await handleAiResponse(res || {}, { fromAi: true, sentScreen: asked.screen });
      } catch (error) {
        console.warn('[ai] 화면 이동 실패', error);
        moved = null;
      }
      await sayAnswer();
    } else {
      // 터치가 화면을 가져간 뒤에는 자막과 소리만 남긴다.
      await sayAnswer();
    }
    const unknown = aiResponseNeedsLook(res || {});
    if (unknown) console.warn('[ai] 표에 없거나 초안을 못 읽은 응답', res);
    return {
      ok: true,
      answer,
      screen: res?.screen || null,
      action: res?.action || null,
      moved: moved || null,
      shouldEnd,
      res,
      unknown,
    };
  } catch (error) {
    // 세션이 끝났으면 P-01 팝업이 읽는다. 실패 문장을 겹쳐 읽지 않는다.
    if (error?.code === 'SESSION_INVALID') return emptyResult();
    const sentence = error?.sentences?.[0] || '답을 가져오지 못했어요.';
    // 실패 문장도 자막과 소리로 남긴다. 듣기는 켜지 않는다.
    await announce([sentence], {
      listenAfter: false,
      // 왜: 실패 문장도 이번 AI 차례의 결과라 화면 멘트보다 먼저 읽는다. 10/15
      priority: 'ai',
    });
    return emptyResult(sentence);
  } finally {
    clearBusyWatch();
    if (gen === busyGen) {
      busy = false;
      markBusy(false);
      markActivity();
    }
  }
}
