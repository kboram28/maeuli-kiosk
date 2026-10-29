import { createPortal } from 'react-dom';

// 공통 UI 팝업 가림. 사진 틀 안으로 붙여 새싹·메뉴가 흐림보다 위에 남게 한다.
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
