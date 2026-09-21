export const SCREEN_FLOW = ['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-09', 'E-10', 'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06', 'F-02', 'F-03'];

export function isValidScreen(screenCode) {
  return SCREEN_FLOW.includes(screenCode);
}

export function getScreenFromUrl(search = window.location.search) {
  const screenCode = new URLSearchParams(search).get('screen');
  return isValidScreen(screenCode) ? screenCode : 'A-01';
}

export function goToScreen(screenCode, { replace = false } = {}) {
  const nextScreen = isValidScreen(screenCode) ? screenCode : 'A-01';
  const url = new URL(window.location.href);
  url.searchParams.set('screen', nextScreen);
  const method = replace ? 'replaceState' : 'pushState';

  window.history[method]({}, '', `${url.pathname}${url.search}${url.hash}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
  return nextScreen;
}

export function getAdjacentScreen(screenCode, direction) {
  const currentIndex = SCREEN_FLOW.indexOf(screenCode);
  const nextIndex = currentIndex + direction;

  return SCREEN_FLOW[nextIndex] ?? screenCode;
}
