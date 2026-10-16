import AccessibleText from '../AccessibleText';
import { usesSideMenu } from '../kiosk/menu/sideMenu';
import { goToScreen } from '../screenFlow';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

const DEFAULT_CAPTIONS = [{ role: 'ai', text: '화면의 버튼을 눌러 주세요.' }];

export default function NoticeShell({
  screen,
  fontSizeMode,
  onToggleFontSize,
  brand = '마을정보',
  label,
  captions = DEFAULT_CAPTIONS,
  extraOverlay = null,
  children,
}) {
  // [메뉴]를 쓰는 화면이면 is-side-menu (10/16 품앗이·공동구매 포함)
  const shellClass = usesSideMenu(screen) ? 'idle-shell is-side-menu' : 'idle-shell';

  return (
    <div className={shellClass}>
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">{brand}</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>

      <section className="notice-stage" data-geometry-lock aria-label={label}>
        {children}
      </section>

      {extraOverlay}

      <KioskBar
        screen={screen}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
        lines={captions}
      />
    </div>
  );
}
