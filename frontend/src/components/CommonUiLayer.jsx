import { createPortal } from 'react-dom';

// 공통 UI 팝업 가림. 사진 틀 안으로 붙여 새싹·메뉴가 흐림보다 위에 남게 한다.
// className="allow-menu": 내용을 보는 팝업(내 정보 공동구매·품앗이 상세)에만 붙인다 — [메뉴]를 열면 메뉴가 팝업 위에 보인다(11/18).
//   묻는 팝업(사용 시간 끝남·마치실까요?·작성 중 나가기·저장 안 함·얼굴 지우기·신청 취소 확인)에는 붙이지 않는다 → 메뉴보다 위에 남는다.
export default function CommonUiLayer({ className = '', portal = false, children }) {
  const node = (
    <div className={`home-modal-layer common-ui-layer${className ? ` ${className}` : ''}`} role="presentation">
      <div className="common-ui-blur" aria-hidden="true" />
      {children}
    </div>
  );
  // 화면 안에 있으면 그대로 둔다. 앱 껍데기에서 띄울 때만 사진 틀 안으로 옮긴다.
  if (!portal) return node;
  const host = document.querySelector('.photo-shell');
  return host ? createPortal(node, host) : node;
}
