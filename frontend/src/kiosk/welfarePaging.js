import { packByHeight, pageByLines } from './paging';

// 복지 상세(W-02) 항목 쪽 나누기 — 11/09 A안 (Figma S-31p·S-31p2).
// 왜: 서버 원문(신청 방법·대상 조건)이 길어 카드 밖으로 넘쳐 잘렸다. 글은 자르지 않고 쪽만 나눈다.
// rows: [{ label, value }] · linesOf(text): 그 글이 내용 칸(628)에서 차지하는 줄 수
// lineHeight: 한 줄 높이 · limit: 항목 칸 높이(515) · gap: 항목 사이(28)
// 돌려주는 값: 쪽마다 [{ label, value }] 목록
export function pageWelfareRows(rows, linesOf, { lineHeight, limit, gap }) {
  const maxLines = Math.max(1, Math.floor(limit / lineHeight));
  const segments = [];
  (rows || []).forEach((row) => {
    if (!row || !row.value) return; // 값이 없는 항목은 줄을 만들지 않는다(지금 화면과 같음)
    if (linesOf(row.value) > maxLines) {
      // 한 항목이 칸보다 길면 그 글만 줄 단위로 잘라 다음 쪽에 이어 보여 준다(이름은 쪽마다 다시 단다)
      pageByLines(row.value, linesOf, maxLines).forEach((chunk) => {
        segments.push({ label: row.label, value: chunk });
      });
      return;
    }
    segments.push({ label: row.label, value: row.value });
  });
  if (!segments.length) return [[]];
  const heights = segments.map((seg) => Math.min(maxLines, linesOf(seg.value)) * lineHeight);
  return packByHeight(heights, limit, gap, Infinity).map((group) => group.map((index) => segments[index]));
}
