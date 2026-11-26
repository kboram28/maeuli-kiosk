// AI 응답으로 화면만 옮긴다. 모집·지원·주문 저장은 여기서 다시 부르지 않는다.
// 듣기(voice)와 화면 컴포넌트는 가져오지 않는다. 이동에 필요한 흐름만 쓴다.
import { RECRUIT_STEPS } from '../../recruitSteps';
import { clearAfterLogin, goIfMember, isMember, openIdentityHere } from '../../guestAccess';
import { saveNewsSearch, saveNoticeSearch } from '../notice/noticeSearch'; // 왜(11/10): 검색으로 읽어 준 공지 ID를 화면에 넘긴다 · 11/16 통합 검색
import { saveWelfareSearch } from '../welfare/welfareSearch'; // 왜(11/16): 복지 검색 ID는 공지 검색과 다른 저장에 둔다
import { FACE_DECLINED_KEY, HELP_APPLY_KEY, HELP_DRAFT_KEY, HELP_ID_KEY, NOTICE_ID_KEY, NOTICE_RETURN_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY, WELFARE_RETURN_KEY } from '../../kioskSession';
import { goToScreen, getScreenFromUrl, resolveScreen } from '../../screenFlow';
import { endSession } from '../session/endSession';
import { AI_RECORD_FALLBACK, AI_SCREEN_MAP, HELP_RESULT_ACTIONS, KNOWN_AI_ACTIONS } from './aiScreenMap';
import { clearAiHandoff, readAiHandoff, writeAiHandoff } from './aiHandoff';
import { helpDraftFromAi } from './helpDraftFromAi';
import { helpAlreadyFromChat, helpApplyFromChat } from './helpApply';
import { armQuestion, releaseQuestion } from './answerQuestion'; // 11/19 PM B안: 지원 확인 질문 뒤 짧은 대답
import { HELP_SEARCH_REFRESH, saveHelpSearch } from '../help/helpSearch'; // 11/20 품앗이 지원 후보 목록(searched_help_ids)
import { MARKET_SEARCH_REFRESH, clearMarketSearch, saveMarketSearch } from '../market/marketSearch'; // 11/25 장터 상품 검색 결과(searched_product_ids)
import { marketCancelCandidatesFromChat, marketCancelFromChat } from './marketCancel';
import { FACE_OFFER_ANSWER, HELP_APPLY_ALREADY, HELP_APPLY_DETAIL, MARKET_CANCEL, MARKET_CANCEL_CLOSE, MARKET_CANCEL_PICK, MARKET_CANCEL_PICK_CLOSE, MARKET_CART_SYNC, NEWS_SAVED, PAGE_TURN, emit } from '../events';
import { clearSignupDraft } from '../signup/signupDraft'; // 회원가입 입력 지우기 (메뉴 [회원가입] 버튼과 같은 함수)
import { readMarketCart, saveMarketCart } from '../../marketCart';
import { runVoiceNav } from '../menu/voiceNav'; // [뒤로]·[처음으로] 버튼과 같은 이동
import { aiLeaveTarget } from '../../draftGuard'; // 쓰던 내용이 있으면 버튼처럼 F-02(나갈까요?)부터
import { changeVolume } from '../speech/volume'; // 메뉴 소리 −/+ 와 같은 함수
import { MY_INFO_PANEL_EVENT, MY_INFO_PANEL_KEY } from '../face/myInfoNav'; // 왜(11/16): 말로 연 내 정보 칸을 화면·메뉴와 같은 키로 넘긴다
import { logger } from '../../logging'; // 왜(11/11): 쪽 넘김이 화면에 안 먹힌 경우를 로그로 구분한다
let endStarted = false;

// 옛 코드명 → 새 코드명 (AI 서버가 새 이름으로 다 바뀌면 이 표는 지운다)
const LEGACY_ACTION_ALIAS = {
  PUMASI_CANCEL_LIST: 'pumasi_cancel_selection', // 취소할 품앗이 지원을 고르는 중
  PUMASI_APPLY_LIST: 'pumasi_apply_selection', // 지원할 품앗이를 고르는 중
  MARKET_CANCEL_LIST: 'market_cancel_selection', // 구매 취소할 물건을 고르는 중
};

const TOGETHER_ACTIONS = ['PUMASI_MY_APPLICATION_LIST', 'pumasi_cancel_selection', 'PUMASI_CANCEL_COMPLETED']; // 고르는 중에도 E-10 「내가 함께할 일」 탭
const COLLECT_ACTIONS = ['PUMASI_REQUEST_COLLECTING', 'PUMASI_REQUEST_COLLECTED'];
const CART_ACTIONS = ['market_confirm', 'OPEN_MARKET_CART'];
// 왜: 완료·유지·실패 뒤에도 신청내역을 다시 읽어 확인 팝업과 목록을 맞춘다
const HISTORY_ACTIONS = [
  'market_cancel_selection',
  'MARKET_CANCEL_COMPLETED',
  'MARKET_CANCEL_KEPT',
  'MARKET_CANCEL_FAILED',
  'OPEN_MARKET_HISTORY',
];
// 왜(11/16): AI action → 내 정보 안쪽 칸. OPEN_MY_INFO 는 첫 화면(hub)이라 값을 넣지 않는다
const MY_INFO_PANELS = { OPEN_MY_APPLICATIONS: 'history', OPEN_SAVED_NEWS: 'welfare' };

// 클라이언트는 아직 snake_case 다. camelCase 가 오면 그것도 읽는다.
// 왜(11/16 FE-F09): 검색 결과에서 연 상세에서 다시 「N번」으로 다른 상세를 열어도 [뒤로]는 그 검색 결과여야 한다.
//   지금 검색 결과 화면이면 그 화면, 검색 결과에서 연 상세면 그 상세가 적어 둔 검색 결과. 아니면 null.
function searchReturnScreen() {
  const now = getScreenFromUrl();
  if (now === 'C-08' || now === 'W-03') return now;
  if (now === 'C-02' && window.sessionStorage.getItem(NOTICE_RETURN_KEY) === 'C-08') return 'C-08';
  if (now === 'W-02') {
    const back = window.sessionStorage.getItem(WELFARE_RETURN_KEY);
    if (back === 'W-03' || back === 'C-08') return back;
  }
  return null;
}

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

// AI 가 고른 화면으로 옮긴다. 쓰던 모집·장바구니가 있고 그 구역 밖으로 나가면 F-02(나갈까요?)를 먼저 띄운다.
// 왜(FE-F12 11/10): 버튼 [처음으로 가기]·[내 정보]는 묻는데 말로 「공지 보여줘」 하면 묻지 않고 옮겨, 쓰던 내용이 몰래 사라졌다.
// [나가기]를 고르면 AI 가 고른 화면(target)으로 가므로 최종 화면은 AI 와 같다. [계속 작성]이면 쓰던 화면에 남고,
// 다음 대화 때 지금 화면(screen)을 같이 보내므로 AI 도 남은 화면을 안다.
// F-02 를 띄울 때는 keepAudio 를 넘기지 않는다 → AI 답(「공지로 갈게요」) 소리를 끊고 F-02 안내를 읽는다.
function aiGo(target, audio) {
  const to = aiLeaveTarget(getScreenFromUrl(), target);
  goToScreen(to, to === 'F-02' && target !== 'F-02' ? {} : audio);
}

function goInternal(figmaOrCode, audio) {
  aiGo(resolveScreen(figmaOrCode), audio);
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

// 6단계(할 일 E-02 → 날짜 E-02d → 시간 E-03 → 장소 E-03p → 인원 E-03a → 준비물 E-03e) 중
// 아직 빈 첫 단계로 간다. 모두 있으면 확인(E-04). 단계 표는 recruitSteps.js 하나만 고친다 (11/09)
function recruitScreen(draft) {
  const empty = RECRUIT_STEPS.find((row) => blank(draft[row.field]));
  return empty ? empty.screen : 'E-04';
}

function goMemberScreen(target, audio) {
  if (!isMember()) {
    goIfMember(target, audio);
    return getScreenFromUrl();
  }
  aiGo(target, audio);
  return getScreenFromUrl();
}

function closeMarketCancel() {
  const saved = readAiHandoff();
  if (saved?.load === 'marketCancel') clearAiHandoff();
  emit(MARKET_CANCEL_CLOSE);
}

// 왜: 다른 답으로 넘어가면 번호 목록이 남아 확인 팝업과 겹치면 안 된다.
function closeMarketCancelPick() {
  const saved = readAiHandoff();
  if (saved?.load === 'marketCancelPick') clearAiHandoff();
  emit(MARKET_CANCEL_PICK_CLOSE);
}

function openHelpDetail(res, audio) {
  const pick = helpApplyFromChat(res);
  if (!pick) return null;
  // 번호가 있으면 상세가 그 모집을 바로 읽는다.
  if (pick.id) {
    window.sessionStorage.setItem(HELP_ID_KEY, pick.id);
    // 왜(11/19): AI 가 「'풀 뽑기' 품앗이에 지원하시겠어요?」라고 묻는 때는 마지막 확인이다.
    // 상세(E-07)를 열면 [함께하기] 버튼이 보여 소리(묻기)와 화면(누르기)이 어긋났다. 손으로 할 때처럼 확인(E-08)을 연다.
    // 확인 화면이 미리보기(겹침 확인)를 직접 받도록 표시만 남기고, 지난 미리보기는 지운다.
    if (res?.action === 'pumasi_apply_confirm') {
      window.sessionStorage.removeItem(HELP_APPLY_KEY);
      writeAiHandoff({ load: 'helpApplyConfirm', id: pick.id });
      // 왜(11/19 PM B안): 이 질문(같은 품앗이·같은 문장)에만 짧은 대답 한 번을 바로 받는다. E-08 이 뜨고 소리가 끝나야 유효해진다
      // 왜(11/19 AI 반영): AI 가 awaiting_answer 로 「대답을 기다리지 않음」(false)을 주면 걸지 않는다. 없으면(옛 서버) 지금처럼 건다
      if (res?.awaiting_answer !== false) armQuestion({ kind: 'pumasi_apply', id: pick.id, text: res?.response || '' });
      aiGo('E-08', audio);
      return getScreenFromUrl();
    }
    aiGo('E-07', audio);
    return getScreenFromUrl();
  }
  // 목록 문장만 있으면 함께하기 목록이 같은 할 일·날짜를 찾아 상세로 연다.
  writeAiHandoff({ load: 'helpApplyDetail', task: pick.task, workDate: pick.workDate });
  // 목록이 신호를 받자마자 상세로 넘어가므로, 보내기 전에 지금 화면을 본다.
  if (getScreenFromUrl() !== 'E-06') {
    aiGo('E-06', audio);
    return getScreenFromUrl();
  }
  emit(HELP_APPLY_DETAIL, pick);
  return getScreenFromUrl();
}

// 함께하기 화면이면 그 위에 팝업을 띄우고, 아니면 보던 상세(없으면 목록)를 연 뒤 띄운다.
function openHelpAlready(audio) {
  writeAiHandoff({ load: 'helpAlready' });
  const current = getScreenFromUrl();
  if (['E-06', 'E-07', 'E-08'].includes(current)) {
    emit(HELP_APPLY_ALREADY);
    return current;
  }
  aiGo(window.sessionStorage.getItem(HELP_ID_KEY) ? 'E-07' : 'E-06', audio);
  return getScreenFromUrl();
}

function openMarketCancel(res, audio) {
  const detail = marketCancelFromChat(res) || { visit: '', item: '', amountLabel: '' };
  writeAiHandoff({ load: 'marketCancel', ...detail });
  emit(MARKET_CANCEL, detail);
  if (isMember() && getScreenFromUrl() === 'D-06') return 'D-06';
  return goMemberScreen('D-06', audio);
}

function refreshMarket(target) {
  if (isMember() && getScreenFromUrl() === target) {
    window.dispatchEvent(new Event('kiosk-market-refresh'));
    return target;
  }
  return null;
}

function mineTab(action) {
  if (TOGETHER_ACTIONS.includes(action)) return 'together';
  if (action === 'PUMASI_MY_REQUEST_LIST') return 'recruit'; // 왜(11/16): 'PUMASI_REQUEST_' 로 시작하지 않아 못 알아봤다. E-10 「함께할 일」 탭을 보던 중이면 탭이 안 바뀌었다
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
    return 'E-10';
  }
  writeAiHandoff(detail);
  return goMemberScreen('E-10', audio);
}

function applyHelpDraft(res, action, audio) {
  if (!COLLECT_ACTIONS.includes(action)) return null;
  const incoming = helpDraftFromAi(res);
  if (!incoming) return null;
  const merged = { ...readStoredDraft(), ...incoming, aiFilled: Object.keys(incoming) };
  window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(merged));
  const target = recruitScreen(merged);
  if (isMember() && getScreenFromUrl() === target) {
    window.dispatchEvent(new Event('kiosk-help-draft'));
    return target;
  }
  return goMemberScreen(target, audio);
}

/**
 * 화면만 옮긴다. fromAi 이면 답 소리를 끊지 않는다.
 * should_end 또는 F-03 이면 종료만 하고, 표에 없는 화면은 이동하지 않는다.
 */
export async function handleAiResponse(res, { fromAi = false, sentScreen = null } = {}) {
  // 서버가 옛 코드명을 보내도 아래 분기는 새 이름만 본다. 배포 시점이 어긋나도 화면이 멈추지 않게.
  const legacyAction = field(res, 'action'); // 바꾸기 전 이름. 옛 이름일 때만 경고에 쓴다.
  if (legacyAction && LEGACY_ACTION_ALIAS[legacyAction]) { // 표에 있는 옛 이름만 바꾼다.
    console.warn('[AI] 옛 코드명 수신:', legacyAction); // 아직 옛 이름이 오는 것을 콘솔에 남긴다.
    res.action = LEGACY_ACTION_ALIAS[legacyAction]; // 이후 처리는 이 새 이름만 본다.
  }
  // 왜(11/25 Back 시험): 「계란이랑 생수」처럼 말하면 AI 는 담을 수 있는 계란을 서버 장바구니에 바로 담는다.
  //     그런데 되묻는 답(market_order_missing_info 등)은 screen 이 비어 아래에서 그냥 끝나, D-01 띠가 그대로였다.
  //     → 담겼는지 몰라 또 말하고, 계란만 계속 쌓였다. D-01 에서 온 AI 답이면 무슨 답이든 장바구니를 다시 읽게 알린다.
  //     (읽기만 한다 — 저장 요청은 보내지 않는다. 화면을 옮기는 답이어도 그 화면이 다시 읽으므로 겹쳐도 괜찮다)
  if (fromAi && isMember() && getScreenFromUrl() === 'D-01') emit(MARKET_CART_SYNC);
  // 왜(11/19 PM B안 해제 조건): 새 AI 답이 오면 앞 질문은 끝이다. 같은 질문이 다시 오면 아래에서 새로 건다
  releaseQuestion();
  const screen = field(res, 'screen');
  const action = field(res, 'action');
  const shouldEnd = res?.should_end === true || res?.shouldEnd === true;
  const rule = ruleFor(screen);
  // AI가 연 화면에서는 답을 이어서 읽게 한다.
  const audio = fromAi ? { keepAudio: true } : {};

  // 왜(11/17 A-04F): 등록 제안의 「네」는 동의 화면으로. 서버가 screen 을 A-07 로 줘도 여기서 끝낸다.
  if (action === 'FACE_ENROLL_YES') {
    goToScreen('A-07', audio);
    return 'A-07';
  }
  // 왜(11/17 A-04F): 「다음에」는 화면이 버튼을 누른 것과 같게 옮긴다. 여기서는 신호만 보낸다.
  if (action === 'FACE_ENROLL_NO') {
    emit(FACE_OFFER_ANSWER, { answer: 'no' });
    return getScreenFromUrl();
  }
  // 왜(11/17 A-04F): 알아듣지 못하면 화면을 옮기지 않는다. 15초는 듣는 중부터 다시 센다.
  if (action === 'FACE_ENROLL_UNCLEAR') {
    emit(FACE_OFFER_ANSWER, { answer: 'unclear' });
    return getScreenFromUrl();
  }
  if (sentScreen === 'A-04F' && action && screen) {
    // 왜(11/18): 소리 조절처럼 화면을 안 옮기는 답은 등록 안 함으로 보지 않는다.
    // 일상 대화는 AI 가 FACE_ENROLL_UNCLEAR, 「뭐라고?」 두 번째는 FACE_ENROLL_NO 로 보낸다(횟수는 AI 가 셈).
    // 서버가 옮길 화면을 줬을 때만 등록은 안 하는 것으로 보고, 선 멘트·홈 인사 없이 그 화면으로 간다.
    window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    clearAfterLogin();
    window.sessionStorage.setItem('kiosk-said-g00', '1');
    window.sessionStorage.setItem('kiosk-said-g05', '1');
  }

  // 키오스크 조작 명령 — AI 는 kiosk_command 를 action 칸에 담아 보낸다(BE ai.py 503).
  // 소리: AI(kiosk_control.py)가 이미 보내고 있는데 프론트가 받지 않아 「소리를 키웠어요」라고만 하고 소리는 그대로였다.
  if (action === 'VOLUME_UP' || action === 'VOLUME_DOWN') {
    changeVolume(action === 'VOLUME_UP' ? 1 : -1); // 1~5단계 안에서 한 칸. 메뉴의 소리 표시도 이벤트로 같이 바뀐다
    return null; // 화면은 그대로
  }
  // 이동: 말로 「뒤로 가」「처음으로」 — AI 가 11/08(e690877)부터 kiosk_command 로 보낸다. 버튼과 같은 이동을 한다.
  if (action === 'GO_BACK' || action === 'GO_HOME') {
    runVoiceNav(action === 'GO_BACK' ? 'back' : 'home');
    return getScreenFromUrl();
  }
  // 말로 쪽 넘기기(11/11 AI 요청) — 화면 이동이 아니라 지금 화면 안에서 [다음]/[이전] 버튼과 같은 동작.
  // 받는 화면이 없으면(쪽이 없는 화면) 아무 일도 없다. 끝 쪽이면 받는 쪽에서 범위 제한으로 그대로 둔다.
  if (action === 'NEXT_PAGE' || action === 'PREV_PAGE') {
    emit(PAGE_TURN, { dir: action === 'NEXT_PAGE' ? 1 : -1 });
    return null; // 화면은 그대로 (VOLUME_UP 과 같음)
  }
  // 더 넘길 쪽이 없음 — 안내 문장만 읽고 아무것도 안 한다.
  // 왜: 여기서 끝내지 않으면 아래 화면 이동 코드로 내려가 지난 화면 명령을 다시 탈 수 있다.
  if (action === 'PAGE_EDGE') {
    logger.info('voice_page_edge', { screen: getScreenFromUrl() });
    return null;
  }
  // 왜(11/25 AI 654d671·4899b95): 말로 소식 저장·저장 취소. 저장·삭제 API 는 AI 가 이미 불렀다.
  //   보던 화면은 그대로 두고 신호만 보낸다 — 상세 화면(C-02·W-02)은 버튼 글자만 맞춘다(API 다시 안 부름).
  //   AI 저장이 실패하면 NOTICE_API_ERROR(화면 그대로)가 와서 여기로 오지 않는다.
  //   비회원이면 AI 가 SAVE_NEWS 대신 OPEN_IDENTITY 를 보내므로 여기로 오지 않는다.
  //   여기서 끝내지 않으면 screen 값(W-02 등) 때문에 아래에서 상세를 다시 읽거나 다른 화면으로 갈 수 있다.
  if (action === 'SAVE_NEWS' || action === 'UNSAVE_NEWS') {
    const saved = action === 'SAVE_NEWS';
    emit(NEWS_SAVED, { saved });
    logger.info('voice_news_save', { screen: getScreenFromUrl(), saved });
    return null; // 화면은 그대로 (NEXT_PAGE 와 같음)
  }
  // 저장할 소식을 못 정함 — 안내 문장만 읽는다. 버튼 글자도 화면도 그대로.
  if (action === 'SAVE_NEWS_NO_TARGET') {
    logger.info('voice_news_save_no_target', { screen: getScreenFromUrl() });
    return null;
  }

  // 취소 확인이면 후보 목록을 닫고 신청내역 위에 확인 팝업을 연다.
  if (action === 'market_cancel_confirm') {
    closeMarketCancelPick();
    return openMarketCancel(res, audio);
  }

  // 후보가 여러 개면 번호 목록을 연다. 연달아 오면 닫지 않고 새 후보로 바꿔 그린다.
  if (action === 'market_cancel_selection') {
    const candidates = marketCancelCandidatesFromChat(res);
    if (candidates.length) {
      closeMarketCancel();
      writeAiHandoff({ load: 'marketCancelPick', candidates });
      emit(MARKET_CANCEL_PICK, candidates);
      if (isMember() && getScreenFromUrl() === 'D-06') {
        window.dispatchEvent(new Event('kiosk-market-refresh'));
        return 'D-06';
      }
      return goMemberScreen('D-06', audio);
    }
  }

  // 다른 답이면 확인 팝업과 후보 목록을 닫는다. 후보가 0개면 목록만 다시 읽는다.
  closeMarketCancel();
  closeMarketCancelPick();

  // 왜(11/20 AI 합의): 같은 할 일 모집이 여러 건이면 AI 가 그 후보 ID를 읽어 준 순서대로 searched_help_ids 에 담는다.
  //   E-06 은 그 후보만 같은 순서로 보여 준다(소리 「두 번째 거」 = 화면 두 번째). 빈 배열이면 0건 화면.
  //   공지 검색(searched_ids → C-08)과 이름을 나눠, Front 반영 전 AI 가 먼저 나가도 엉뚱한 화면으로 가지 않는다.
  const helpCandidates = field(res, 'searchedHelpIds');
  if (Array.isArray(helpCandidates)) {
    saveHelpSearch(helpCandidates);
    if (getScreenFromUrl() === 'E-06') {
      window.dispatchEvent(new Event(HELP_SEARCH_REFRESH)); // 왜: 이미 목록이면 화면을 다시 열지 않고 후보만 다시 읽는다
      return 'E-06';
    }
    aiGo('E-06', audio);
    return getScreenFromUrl();
  }

  // 왜(11/25 AI 합의·b706d0e): 「라면 있어?」면 AI 가 찾은 상품 ID를 읽어 준 순서대로 searched_product_ids 에 담는다.
  //   D-01 은 그 상품만 같은 순서로 보여 준다(소리 「두 번째 거」 = 화면 두 번째). 빈 배열이면 「찾는 물건이 없어요」.
  //   공지 검색(searched_ids → C-08)과 이름을 나눠, 서로 다른 화면으로 가지 않는다.
  const productHits = field(res, 'searchedProductIds');
  if (Array.isArray(productHits)) {
    saveMarketSearch(productHits);
    // 왜: 앞에서 고른 분류(예: 채소)가 남으면 [전체 보기] 뒤 분류 고르기가 아니라 채소 목록이 뜨고,
    //     0건일 때 「아직 없어요」(빈 분류) 카드가 같이 뜬다 → 검색 결과를 받으면 분류를 비운다
    const cart = readMarketCart();
    if (cart.pickCategory) saveMarketCart({ ...cart, pickCategory: '' });
    if (getScreenFromUrl() === 'D-01') {
      window.dispatchEvent(new Event(MARKET_SEARCH_REFRESH)); // 왜: 이미 D-01 이면 화면을 다시 열지 않고 목록만 다시 읽는다
      return 'D-01';
    }
    aiGo('D-01', audio);
    return getScreenFromUrl();
  }
  // 왜(11/25 AI 회신): OPEN_MARKET_PRODUCT_LIST 인데 null 이면 조건 없는 전체 목록·팔 상품 없음·목록 못 받음 셋뿐이다.
  //   셋 다 지난 검색 결과를 지우고 아래 D-01 이동(분류 고르기)으로 간다.
  //   「두 번째 거 줘」의 답은 market_order_missing_info·market_confirm 이라 여기 오지 않아 목록이 남는다.
  if (action === 'OPEN_MARKET_PRODUCT_LIST') clearMarketSearch();

  // 지원할 품앗이가 정해지면 함께하기 상세로 연다.
  const helpDetail = openHelpDetail(res, audio);
  if (helpDetail) return helpDetail;
  if (helpAlreadyFromChat(res)) return openHelpAlready(audio);

  if (shouldEnd || rule?.end || screen === 'F-03') {
    if (endStarted) return null;
    endStarted = true;
    try {
      await endSession({ reason: 'speech' });
    } finally {
      endStarted = false;
    }
    return 'A-01';
  }

  // 수집 중인 값은 저장 API 없이 초안에만 합친다. 등록은 COMPLETED 때 기존 E-05 로 간다.
  // 할 일·날짜·시간이 모두 있으면 E-03 이다. 초안이 없으면 아래 표의 E-02 로만 간다.
  const drafted = applyHelpDraft(res, action, audio);
  if (drafted) return drafted;

  if (HELP_RESULT_ACTIONS.includes(action)) {
    return openMine('recruit', audio, { id: field(res, 'helpRequestId') });
  }

  // 왜(11/16 FE-F09 (가)안 · AI 0696d1a): 세 분류 통합 검색 — searched_items 가 오면(빈 배열 포함) C-08 통합 결과.
  //   이때 searched_ids 는 null 이다. 배열 순서가 곧 화면 번호라 Front 는 다시 정렬하지 않는다.
  const newsItems = field(res, 'searchedItems');
  if (Array.isArray(newsItems)) {
    saveNewsSearch({ items: newsItems, keywords: field(res, 'searchedKeywords') || [] });
    if (getScreenFromUrl() === 'C-08') {
      window.dispatchEvent(new Event('kiosk-notice-search-refresh')); // 왜: 이미 C-08 이면 다시 읽기만 한다 (새 검색이라 1쪽부터)
      return 'C-08';
    }
    aiGo('C-08', audio);
    return getScreenFromUrl();
  }

  // 왜(11/10): 화면을 고르기 전에 검색 결과 ID를 저장한다. null 이면 지난 저장을 그대로 둔다.
  const searched = field(res, 'searchedIds');
  if (Array.isArray(searched)) {
    const keywords = field(res, 'searchedKeywords') || [];
    // 왜(11/16): 복지에서 찾은 결과는 programId 라 공지 화면(C-08)에서 못 찾는다 → 복지 검색 결과(W-03)
    if (action === 'OPEN_WELFARE_NOTICE_LIST') {
      saveWelfareSearch({ ids: searched, keywords });
      if (getScreenFromUrl() === 'W-03') {
        window.dispatchEvent(new Event('kiosk-welfare-search-refresh')); // 왜(11/16): 이미 복지 검색 화면이면 다시 읽기만 한다
        return 'W-03';
      }
      aiGo('W-03', audio); // 왜(11/16): 서버 screen 이 W-01 이어도 검색 결과 화면으로 간다 (C-08 과 같음)
      return getScreenFromUrl();
    }
    saveNoticeSearch({ ids: searched, keywords }); // 왜(11/10): 읽어 준 순서 그대로 덮어쓴다
    if (getScreenFromUrl() === 'C-08') {
      window.dispatchEvent(new Event('kiosk-notice-search-refresh')); // 왜(11/10): 이미 검색 화면이면 복지 상세처럼 다시 읽기만 한다
      return 'C-08';
    }
    aiGo('C-08', audio); // 왜(11/10): AI가 screen을 C-01·C-07로 보내도 검색 결과 화면으로 간다
    return getScreenFromUrl();
  }

  if (!rule) {
    if (screen) console.warn('[ai] 표에 없는 화면이라 이동하지 않아요', screen);
    return null;
  }

  let target = resolveScreen(rule.to);
  // 본인 확인은 보던 화면을 적어 두고 연다. 끝나면 그 화면, 취소하면 그 구역으로 간다.
  if (target === 'A-02') {
    openIdentityHere(audio);
    return getScreenFromUrl();
  }
  // 음성으로 회원가입(OPEN_SIGNUP → A-11)을 열 때도 메뉴 버튼처럼 앞사람이 쓰던 입력을 먼저 비운다.
  // 이미 회원가입 화면(A-11~A-13) 안에 있으면 지금 쓰는 중인 입력이니 지우지 않는다.
  if (target === 'A-11' && !['A-11', 'A-12', 'A-13'].includes(getScreenFromUrl())) {
    clearSignupDraft();
  }
  // 상세를 보다가 지원은 본인 확인 뒤라고 들으면 목록으로 빼지 않고 상세에 둔다.
  if (action === 'PUMASI_APPLY_MEMBER_ONLY' && getScreenFromUrl() === 'E-07') return 'E-07';
  // 공지 번호가 같이 오면 목록이 아니라 그 공지 내용으로 연다.
  if (target === 'C-01') {
    const noticeId = field(res, 'noticeId');
    const versionNo = field(res, 'noticeVersionNo');
    if (noticeId && versionNo) {
      // 왜(11/10): 말로 연 상세도 [뒤로] 갈 곳을 버튼과 같게 정한다.
      //   검색 결과(C-08)에서 열었으면 C-08 로, 그 밖에서 열었으면 지난 표시를 지워 C-01 로 (남아 있으면 엉뚱하게 C-08 로 갔다)
      //   (11/16 FE-F09) 검색 결과에서 연 상세(C-02·W-02)에서 다시 번호로 열어도 C-08 로 돌아간다
      if (searchReturnScreen() === 'C-08') window.sessionStorage.setItem(NOTICE_RETURN_KEY, 'C-08');
      else window.sessionStorage.removeItem(NOTICE_RETURN_KEY);
      window.sessionStorage.setItem(NOTICE_ID_KEY, String(noticeId));
      window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(versionNo));
      target = 'C-02';
    }
  }
  // 복지 사업 ID 가 오면 그 사업 상세(W-02)를 연다. 공지 상세가 NOTICE_ID_KEY 를 쓰는 것과 같다.
  if (target === 'W-02') {
    const programId = field(res, 'focusRecordId');
    if (!programId) {
      // 왜(11/16): 검색 결과(W-03·통합 C-08)에 있는데 사업 ID가 없으면 복지 목록으로 빼지 않는다
      if (getScreenFromUrl() === 'W-03' && window.sessionStorage.getItem(WELFARE_RETURN_KEY) === 'W-03') return 'W-03';
      if (getScreenFromUrl() === 'C-08') return 'C-08';
      aiGo('W-01', audio);
      return getScreenFromUrl();
    }
    // 왜(11/16): 말로 연 상세도 [뒤로] 갈 곳을 버튼과 같게. W-03 에서 열었으면 W-03, 아니면 지난 표시를 지운다 (공지 C-08 과 같음)
    //   (11/16 FE-F09) 통합 검색(C-08)에서 연 복지 상세는 C-08 로. 상세에서 다시 번호로 열어도 같은 검색 결과로
    const searchBack = searchReturnScreen();
    if (searchBack === 'W-03' || searchBack === 'C-08') window.sessionStorage.setItem(WELFARE_RETURN_KEY, searchBack);
    else window.sessionStorage.removeItem(WELFARE_RETURN_KEY);
    window.sessionStorage.setItem(WELFARE_ID_KEY, String(programId));
    if (getScreenFromUrl() === 'W-02') {
      window.dispatchEvent(new Event('kiosk-welfare-refresh'));
      return 'W-02';
    }
  }

  if (rule.load) {
    const id = field(res, rule.id);
    if (!id) {
      goInternal(AI_RECORD_FALLBACK[rule.load], audio);
      return getScreenFromUrl();
    }
    writeAiHandoff({ load: rule.load, id });
  }

  const tab = mineTab(action);
  if (target === 'E-10' && tab) {
    return openMine(tab, audio);
  }

  // 이미 장바구니·신청내역이면 저장 API 없이 목록만 다시 읽게 한다.
  if ((target === 'D-02' && CART_ACTIONS.includes(action)) || (target === 'D-06' && HISTORY_ACTIONS.includes(action))) {
    if (target === 'D-02' && CART_ACTIONS.includes(action)) {
      const reorder = field(res, 'marketReorder');
      const cart = readMarketCart();
      if (reorder && typeof reorder === 'object') {
        // 왜: AI 가 「지난번이랑 똑같이」로 담았을 때도 버튼과 같은 질문 줄을 띄운다(AI 회신 대기 · 없어도 동작)
        const missing = Array.isArray(reorder.missing) ? reorder.missing.length : 0;
        saveMarketCart({
          ...cart,
          reorderNote: {
            visitDate: String(reorder.visit_date || reorder.visitDate || '').slice(0, 10),
            missing,
          },
        });
      } else {
        // 왜: D-02 → 메뉴로 다른 화면 → 말로 「장바구니 보여 줘」처럼 공동구매 화면을 거치지 않고 D-02 로 오면 지난 줄이 남는다
        saveMarketCart({ ...cart, reorderNote: null });
      }
    }
    const stayed = refreshMarket(target);
    if (stayed) return stayed;
  }

  // 왜(11/16): 말로 「내 신청 내역 보여줘」 → A-09 의 그 칸을 연다.
  //   회원 검사보다 앞에 둬야 비회원이 본인 확인을 마치고 A-09 에 들어왔을 때도 그 칸이 열린다.
  if (target === 'A-09') {
    const panel = MY_INFO_PANELS[action] || 'hub';
    if (isMember() && getScreenFromUrl() === 'A-09') {
      // 왜(11/16): MyInfoScreen 은 처음 열릴 때만 저장값을 읽는다. 이미 열려 있으면 신호로 칸만 바꾼다
      window.dispatchEvent(new CustomEvent(MY_INFO_PANEL_EVENT, { detail: { panel } }));
      return 'A-09';
    }
    if (panel === 'hub') window.sessionStorage.removeItem(MY_INFO_PANEL_KEY); // 왜(11/16): 지난 값이 남아 엉뚱한 칸이 열리지 않게
    else window.sessionStorage.setItem(MY_INFO_PANEL_KEY, panel);
  }

  if (rule.member && !isMember()) {
    goIfMember(target, audio);
    return getScreenFromUrl();
  }
  // AI가 물품 고르기를 열면 분류부터 보여 준다. 본인 확인 복귀는 이 함수를 타지 않아 분류가 남는다.
  if (target === 'D-01') {
    const cart = readMarketCart();
    if (cart.pickCategory) saveMarketCart({ ...cart, pickCategory: '' });
    window.dispatchEvent(new CustomEvent('kiosk-market-pick-back'));
  }
  aiGo(target, audio);
  return getScreenFromUrl();
}

export function aiResponseNeedsLook(res) {
  const rawAction = res?.action ?? null;
  // 화면을 옮기지 않은 답도 옛 코드명을 새 이름으로 본 뒤 아는지 판단한다.
  const mappedAction = rawAction && LEGACY_ACTION_ALIAS[rawAction];
  if (mappedAction && res) { // 이미 새 이름으로 바뀌었으면 여기 오지 않는다.
    console.warn('[AI] 옛 코드명 수신:', rawAction); // 이동을 건너뛴 답에도 옛 이름 수신을 남긴다.
    res.action = mappedAction; // 조종 창 로그도 새 이름으로 보이게 응답 값을 덮어 쓴다.
  }
  const action = mappedAction || rawAction; // 아는 이름 목록은 새 이름만 담는다.
  const screen = res?.screen ?? null;
  const screenKnown = screen == null || screen === '' || Boolean(AI_SCREEN_MAP[screen]);
  const actionKnown = action == null || action === '' || KNOWN_AI_ACTIONS.includes(action);
  const draftMissing = COLLECT_ACTIONS.includes(action) && !helpDraftFromAi(res);
  return !screenKnown || !actionKnown || draftMissing;
}
