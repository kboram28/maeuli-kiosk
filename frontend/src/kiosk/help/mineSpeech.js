// 내 품앗이(E-10) 읽어 주는 말 — 11/26 동동 결정
// 왜: E-10은 버튼으로만 쓰는 화면(11/15 PM 확정 C안)인데 들어올 때 「버튼을 눌러 이용해 주세요」 한 줄만 읽고,
//     탭·쪽을 바꿔도 소리가 없었다. 내 정보(A-09)처럼 화면 이름·설명·탭별 건수·쪽을 읽어 준다.
// 왜(개인정보): 카드 내용(할 일·날짜·장소)은 옆 사람이 들을 수 있어 읽지 않고 개수만 읽는다(11/26 동동 결정).

// 처음 들어와서 한 번만 앞에 붙이는 화면 이름·설명
// 왜(11/26 PM 확정 보완): 「내 품앗이」 한 단어만 읽으면 문장이 끊겨 들려 「내 품앗이예요.」로 읽는다
export const MINE_INTRO_LINES = ['내 품앗이예요.', '내가 모집한 일과 함께할 일을 봐요.'];

// 0건 문장은 화면 글자(mine-empty)와 같게 — 읽는 문장은 보이는 문장과 같게 하는 규칙
export const MINE_EMPTY_LINES = {
  recruit: '아직 모집한 품앗이가 없어요.',
  together: '아직 함께할 품앗이가 없어요.',
};

// 함께할 일 탭 아래 안내(mine-note)와 같은 문장 — 지금은 읽지 않는다(대기)
// 왜(11/26 PM 확정 보완): 서버는 모집마다 저장된 apply_deadline_at 으로 취소를 막고, 마감 시각은 설정값(help.apply_deadline_hour)이라
//     「전날 저녁 6시」 고정 문장이 실제 마감과 다를 수 있다. Back 기준 확인 뒤 다시 넣는다
export const MINE_TOGETHER_NOTE = '신청 취소는 작업일 전날 저녁 6시까지예요.';

/**
 * 지금 읽을 줄을 만든다. 화면(components)은 이 결과를 useSpokenLines 에 넘기기만 한다.
 * @param {object} p
 * @param {'recruit'|'together'} p.tab   지금 탭
 * @param {number} p.count               이 탭 품앗이 건수(취소 뺀 것 — 화면 목록과 같은 수)
 * @param {number} p.reportCount         「결과 알리기」 버튼이 보이는 모집 건수(모집 탭만)
 * @param {number} p.page                지금 쪽(0부터)
 * @param {number} p.pageCount           전체 쪽 수
 * @param {'tab'|'page'} p.what          방금 바뀐 것 — 탭(들어올 때 포함)이면 탭 안내, 쪽이면 쪽 안내만
 * @param {boolean} p.intro              처음 들어온 안내를 아직 안 읽었으면 true → 화면 이름·설명을 앞에 붙임
 * @returns {string[]}
 */
export function mineSpokenLines({ tab, count, reportCount = 0, page = 0, pageCount = 1, what = 'tab', intro = false }) {
  // 쪽을 넘겼을 때는 「3쪽 중 2쪽이에요.」만 — 화면 「2 / 3쪽」을 말로 풀어 읽음
  if (what === 'page' && pageCount > 1) {
    return [`${pageCount}쪽 중 ${page + 1}쪽이에요.`];
  }
  const lines = intro ? [...MINE_INTRO_LINES] : [];
  if (!count) {
    // 0건이면 건수 대신 화면의 빈 목록 문장만
    lines.push(tab === 'together' ? MINE_EMPTY_LINES.together : MINE_EMPTY_LINES.recruit);
    return lines;
  }
  if (tab === 'together') {
    lines.push(`내가 함께할 일, ${count}건이에요.`); // 취소 마감 안내(MINE_TOGETHER_NOTE)는 대기 — 위 주석
    return lines;
  }
  lines.push(`내가 모집한 일, ${count}건이에요.`);
  // 결과를 알려야 하는 모집이 있으면 한 줄 더 — 화면에서는 카드의 [결과 알리기] 버튼으로만 보인다
  if (reportCount > 0) lines.push(`결과를 알릴 일이 ${reportCount}건 있어요.`);
  return lines;
}
