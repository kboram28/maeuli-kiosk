// 왜: 결과 알리기 상태 줄·쪽 이동 계산을 화면과 시험에서 같이 쓴다.

/** 안 고른 분이 있는 첫 쪽(0부터). 없으면 -1. */
export function firstMissingPage(people, choices, pageSize) {
  const index = (people || []).findIndex((item) => choices?.[item.applicationId] === undefined);
  if (index < 0) return -1;
  return Math.floor(index / Math.max(1, pageSize));
}

/** 다른 쪽에 안 고른 분이 있으면 「다음 쪽 n분」또는 「앞 쪽 n분」. */
export function otherPageMissingNote(people, choices, page, pageSize) {
  const size = Math.max(1, pageSize);
  let next = 0;
  let prev = 0;
  (people || []).forEach((item, index) => {
    if (choices?.[item.applicationId] !== undefined) return;
    const itemPage = Math.floor(index / size);
    if (itemPage > page) next += 1;
    else if (itemPage < page) prev += 1;
  });
  if (next > 0) return `다음 쪽 ${next}분 포함`;
  if (prev > 0) return `앞 쪽 ${prev}분 포함`;
  return '';
}

/**
 * 상태 줄 문구.
 * kind: 'missing' | 'left' | 'ready' | 'correct'
 */
export function resultStatusText({
  highlightMissing,
  remaining,
  yesCount,
  noCount,
  correcting,
  changedCount,
  otherNote,
}) {
  if (highlightMissing) {
    return { kind: 'missing', text: '빠진 분이 있어요 · 표시된 줄을 골라 주세요' };
  }
  if (correcting) {
    return {
      kind: 'correct',
      text: `바꾼 줄 ${changedCount} · 왔어요 ${yesCount}분 · 못 왔어요 ${noCount}분`,
    };
  }
  if (remaining > 0) {
    const suffix = otherNote ? ` (${otherNote})` : '';
    return { kind: 'left', text: `아직 ${remaining}분 남았어요${suffix}` };
  }
  return {
    kind: 'ready',
    text: `모두 골랐어요 · 왔어요 ${yesCount}분 · 못 왔어요 ${noCount}분`,
  };
}
