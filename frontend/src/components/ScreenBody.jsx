/*
 * ScreenBody — 본문 영역 공통 컨테이너
 * ─────────────────────────────────────────────
 * Figma "본문" 노드 구조와 동일: 말풍선 + 가운데 정렬 내용.
 * props:
 *   nodeId   - Figma 노드 ID (data-node-id)
 *   className - 화면 고유 추가 클래스 (예: 'b01-content')
 *   banner   - 말풍선 내용 (ReactNode, 보통 <SpeechBanner>)
 *   children - 내용 영역에 들어갈 요소들 (세로 가운데 정렬)
 *   footer   - 본문 맨 아래 고정 요소 (예: '내가 한 말' 상자). 없으면 생략
 */
export default function ScreenBody({ nodeId, className = '', banner, children, footer }) {
  return (
    <section className={`screen-body ${className}`.trim()} data-node-id={nodeId}>
      {banner}
      <div className="screen-body-inner">
        {children}
      </div>
      {/* Figma 설계 규칙: '내가 한 말'은 본문 맨 아래, 음성바 바로 위에 고정 */}
      {footer}
    </section>
  );
}
