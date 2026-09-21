/*
 * UserSpeech — '내가 한 말' 상자 공통 컴포넌트
 * ─────────────────────────────────────────────
 * B-02(5:46)에서 두 번째 사용(B-03 5:74)을 계기로 공통 부품으로 추출.
 * 라벨 '내가 한 말'은 부품 안에 고정. data-geometry-lock 포함.
 * ScreenBody의 footer prop으로 넣어 본문 맨 아래(음성바 바로 위)에 고정한다.
 * props:
 *   nodeId   - Figma 노드 ID
 *   children - 인식된 문장 (예: “우유 좀 시켜주게”)
 */
import AccessibleText from '../AccessibleText';

export default function UserSpeech({ nodeId, children }) {
  return (
    <section className="user-speech" data-node-id={nodeId} data-geometry-lock aria-label="내가 한 말">
      <AccessibleText className="user-speech-label">내가 한 말</AccessibleText>
      <AccessibleText className="user-speech-text">{children}</AccessibleText>
    </section>
  );
}
