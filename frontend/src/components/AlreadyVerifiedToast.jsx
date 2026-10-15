import { useEffect, useState } from 'react';

const KEY = 'kiosk-already-verified-toast';
// 표시 시간 PM 확인 필요. 토스트는 읽지 않는다.
const TOAST_MS = 3000;

export function markAlreadyVerifiedToast() {
  window.sessionStorage.setItem(KEY, '1');
  window.dispatchEvent(new Event('kiosk-already-verified'));
}

// T-01. 가림판 없이 도착 화면 위에 잠깐 띄운다. 1143:4429
export default function AlreadyVerifiedToast() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    const show = () => {
      if (window.sessionStorage.getItem(KEY) !== '1') return;
      window.sessionStorage.removeItem(KEY);
      setOn(true);
    };
    show();
    window.addEventListener('kiosk-already-verified', show);
    return () => window.removeEventListener('kiosk-already-verified', show);
  }, []);

  useEffect(() => {
    if (!on) return undefined;
    const timer = window.setTimeout(() => setOn(false), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [on]);

  if (!on) return null;
  return <p className="photo-toast">이미 확인이 끝났어요.</p>;
}
