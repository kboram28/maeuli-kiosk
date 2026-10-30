import AccessibleText from '../AccessibleText';
import HelpPress from './HelpPress';

// 왜: 내 품앗이·결과 알리기·고치기가 같은 쪽 넘김 모양을 쓴다(Figma 「목록 이동 · n / N쪽」)
export default function ListPager({
  page = 0,
  pageCount = 1,
  total = 0,
  unit = '건',
  onPrev,
  onNext,
}) {
  const safeCount = Math.max(1, pageCount);
  const safePage = Math.min(Math.max(0, page), safeCount - 1);
  const atFirst = safePage <= 0;
  const atLast = safePage >= safeCount - 1;

  return (
    <div className="list-pager" data-geometry-lock>
      <HelpPress
        className="list-pager-btn"
        label="◀ 앞 쪽"
        disabled={atFirst}
        onActivate={onPrev}
      />
      <div className="list-pager-meta">
        <AccessibleText className="list-pager-page">{`${safePage + 1} / ${safeCount}쪽`}</AccessibleText>
        <AccessibleText className="list-pager-total">{`모두 ${total}${unit}`}</AccessibleText>
      </div>
      <HelpPress
        className="list-pager-btn"
        label="다음 쪽 ▶"
        disabled={atLast}
        onActivate={onNext}
      />
    </div>
  );
}
