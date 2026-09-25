import { canGoBack, goBack } from '../screenFlow';

function IconHome() {
  return (
    <svg className="idle-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M12 32.5 36 12l24 20.5V60a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V32.5Z" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M28 64V42h16v22" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
    </svg>
  );
}

function IconBack() {
  return (
    <svg className="idle-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path
        d="M42 12 16 24l26 12M16 24h32a16 16 0 0 1 0 32H28"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function TopBarActions({ onHome, homeLabel = '메뉴로' }) {
  return (
    <div className="idle-top-actions">
      <button
        type="button"
        className="idle-home-btn"
        aria-label="이전으로"
        disabled={!canGoBack() || undefined}
        onClick={goBack}
      >
        <IconBack />
      </button>
      {onHome ? (
        <button type="button" className="idle-home-btn" aria-label={homeLabel} onClick={onHome}>
          <IconHome />
        </button>
      ) : (
        <span className="idle-home" aria-hidden="true"><IconHome /></span>
      )}
    </div>
  );
}
