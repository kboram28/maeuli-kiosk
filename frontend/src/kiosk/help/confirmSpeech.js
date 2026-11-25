// 품앗이 함께하기 확인 화면(E-08)에 버튼으로 들어왔을 때 읽는 안내 문장.
// 왜(11/25): AI 재질문(75670a4 「'~' 품앗이에 지원하시겠어요?」)과 같은 문장으로 맞춰,
//   어르신이 "다시 말해 줘" 했을 때 처음 들은 말과 같은 말을 다시 듣게 한다.
// 주의: 「품앗이에 지원하시겠어요」는 helpApply.js 정규식과 AI 문구(app/ai/nodes/pumasi.py)에 맞춘 것 — 바꾸면 셋 다 같이 바꾼다.
import { dateWithWeekday, helpTimeText } from '../../helpFormat';

// 장소 + 세부 위치 (HelpTogetherScreen 의 placeText 와 같은 꼴)
function placeOf(item) {
  if (!item) return '';
  const place = typeof item.place === 'string' ? item.place : '';
  return item.place_detail ? `${place} (${item.place_detail})` : place;
}

/**
 * @param {object|null} detail  지금 확인 중인 품앗이 모집 글
 * @param {boolean} conflict    같은 시간에 이미 신청한 일이 있는지 (겹침 팝업)
 * @returns {string[]} 읽을 줄
 */
export function confirmSpokenLines(detail, conflict = false) {
  // 겹침 팝업은 기존 문장 그대로
  if (conflict) return ['같은 시간에 신청한 일이 있어요', '두 품앗이의 시간이 겹쳐요. 하나를 골라 주세요.'];
  const task = detail?.task ? `'${detail.task}' 품앗이에` : '이 품앗이에';
  const day = String(detail?.work_date || '').slice(0, 10);
  // 날짜는 화면과 같은 「11월 26일 (목)」 꼴로 읽는다 (2026-11-26 을 그대로 읽지 않게)
  const when = [day ? dateWithWeekday(day) : '', helpTimeText(detail), placeOf(detail)].filter(Boolean).join(', ');
  return [
    `${task} 지원하시겠어요?`,
    when,
    // 버튼 이름과 맞춘다 (기존 「맞으면 확인을 눌러 주세요」는 화면에 없는 [확인] 버튼이었음)
    '맞으면 신청하기를 눌러 주세요',
  ].filter(Boolean);
}
