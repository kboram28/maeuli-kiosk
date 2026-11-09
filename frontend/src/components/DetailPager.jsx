import AccessibleText from '../AccessibleText';
import HelpPress from './HelpPress';

// 상세 화면 쪽 넘김 — 11/09 큰 글씨 안 (Figma S-31p · S-05sp).
// 왜: 복지 상세·복지 요약·공지 요약이 같은 모양을 써야 어르신이 같은 기능으로 알아본다.
// 이전·다음 240×96 흰 버튼, 가운데 「n / N쪽」 40 Bold.
export default function DetailPager({ page, count, onPrev, onNext }) {
  const safeCount = Math.max(1, count);
  const safePage = Math.min(Math.max(0, page), safeCount - 1);
  return (
    <div className="nt-pager" data-geometry-lock>
      <HelpPress className="nt-pager-btn" label="이전" disabled={safePage <= 0} onActivate={onPrev} />
      <AccessibleText className="nt-pager-label">{`${safePage + 1} / ${safeCount}쪽`}</AccessibleText>
      <HelpPress className="nt-pager-btn" label="다음" disabled={safePage >= safeCount - 1} onActivate={onNext} />
    </div>
  );
}
