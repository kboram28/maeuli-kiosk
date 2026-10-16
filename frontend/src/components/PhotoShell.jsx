import AccessibleText from '../AccessibleText';
import photoBg from '../assets/photo/photo-bg.png';
import { usesSideMenu } from '../kiosk/menu/sideMenu';
import KioskBar from './KioskBar';
import { PhotoAiStatus } from './TopBarActions';

// RUN 화면 공통 바탕. 화면은 가운데 내용만 넘긴다. 924:3352 · 792:1935
export default function PhotoShell({
  title,
  guide,
  note,
  blurBehind = false,
  brandBlur = false,
  menuBlur = false,
  noteInset = false,
  hideWelcome = false,
  hideNote = false,
  alert = false,
  screen,
  member,
  fontSizeMode,
  onToggleFontSize,
  onLogin,
  children,
}) {
  // 10/16 얼굴 로그인·동의·등록도 [메뉴] 화면이면 is-side-menu. 1085:4076
  const menuClass = usesSideMenu(screen) ? ' is-side-menu' : '';
  return (
    <div className={`idle-shell id-shell photo-shell${menuClass}${blurBehind ? ' photo-shell--popup' : ''}${alert ? ' photo-shell--alert' : ''}`}>
      {/* ① 배경 사진 */}
      <img className="photo-bg" src={photoBg} alt="" />
      {/* ② 머리 그라데이션 */}
      <div className="photo-head-fade" aria-hidden="true" />
      {/* ③ 아래 음영 */}
      <div className="photo-foot-fade" aria-hidden="true" />
      {menuBlur ? <div className="photo-menu-plate" aria-hidden="true" /> : null}
      {/* ④ 마을이. 팝업 화면은 이 글자만 흐린다. */}
      <p className={`photo-brand${brandBlur ? ' is-blur' : ''}`}>마을이</p>
      {blurBehind ? <div className="photo-popup-blur" aria-hidden="true" /> : null}
      <PhotoAiStatus />
      {hideWelcome ? null : (
        <div className="photo-welcome">
          {title ? <AccessibleText className="photo-title">{title}</AccessibleText> : null}
          {guide ? <AccessibleText className="photo-guide">{guide}</AccessibleText> : null}
        </div>
      )}
      {children}
      {hideNote || !note ? null : (
        <AccessibleText className={`photo-note${noteInset ? ' is-inset' : ''}`}>{note}</AccessibleText>
      )}
      {/* ⑧ [메뉴]·[뒤로]는 KioskBar 가 사이드바 화면에서 그린다. */}
      <KioskBar
        screen={screen}
        member={member}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
        onLogin={onLogin}
      />
    </div>
  );
}
