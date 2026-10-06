import AccessibleText from '../AccessibleText';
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
  return (
    <div className="idle-shell">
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
