import { useEffect } from 'react';
import { getAdjacentScreen, goToScreen } from './screenFlow';

function isTextInput(target) {
  return target instanceof HTMLElement && (
    target.matches('input, textarea, select') || target.isContentEditable
  );
}

export default function PrototypeNavigator({ currentScreen }) {
  const previousScreen = getAdjacentScreen(currentScreen, -1);
  const nextScreen = getAdjacentScreen(currentScreen, 1);
  const isFirstScreen = previousScreen === currentScreen;
  const isLastScreen = nextScreen === currentScreen;

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (isTextInput(event.target)) return;

      if (event.key === 'ArrowLeft' && !isFirstScreen) {
        event.preventDefault();
        goToScreen(previousScreen);
      }

      if (event.key === 'ArrowRight' && !isLastScreen) {
        event.preventDefault();
        goToScreen(nextScreen);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFirstScreen, isLastScreen, nextScreen, previousScreen]);

  return (
    <nav className="prototype-navigator" aria-label="Prototype navigation">
      <button
        type="button"
        aria-label="이전 화면"
        disabled={isFirstScreen}
        onClick={() => goToScreen(previousScreen)}
      >
        ←
      </button>
      <span aria-live="polite">{currentScreen}</span>
      <button
        type="button"
        aria-label="다음 화면"
        disabled={isLastScreen}
        onClick={() => goToScreen(nextScreen)}
      >
        →
      </button>
    </nav>
  );
}
