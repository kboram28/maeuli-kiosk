// src/kiosk/setup/KioskSetupScreen.jsx
// [백엔드 추가] 261222 — 보안 점검 3: 키오스크 설치 화면 (설치 담당자용, 주민이 보는 화면 아님)
//   · 단말 키는 더 이상 빌드에 들어가지 않는다. 설치할 때 여기서 한 번 입력하면 이 브라우저에 저장된다.
//   · 키는 관리자가 서버에서 발급한다: python -m scripts.device_keys issue --location "마을회관"
//   · 저장하기 전에 GET /api/devices/me 로 등록된 키인지 확인하고, 마을 이름·설치 장소를 보여 준다.
//   · 열리는 때: 저장된 키가 없을 때(처음 설치) 또는 주소에 ?setup 을 붙였을 때(키 바꾸기)
//   ★ 키는 콘솔·로그에 남기지 않는다
import { useState } from 'react';
import { checkKioskKey, hasKioskKey, saveKioskKey } from '../../api/client';

const ERROR_TEXT = {
  DEVICE_UNAUTHORIZED: '등록되지 않았거나 폐기된 단말 키예요. 키를 다시 확인해 주세요.',
  NETWORK: '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.',
};

const S = {
  page: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: '#f4f6f7', fontFamily: 'sans-serif', padding: 24, boxSizing: 'border-box' },
  card: { width: 'min(640px, 100%)', background: '#fff', borderRadius: 16, padding: 40,
    boxShadow: '0 4px 24px rgba(0,0,0,0.08)', boxSizing: 'border-box' },
  h1: { fontSize: 32, margin: '0 0 12px' },
  p: { fontSize: 20, lineHeight: 1.6, color: '#444', margin: '0 0 24px' },
  input: { width: '100%', fontSize: 22, padding: '16px 18px', border: '2px solid #c9d1d4',
    borderRadius: 10, boxSizing: 'border-box', fontFamily: 'monospace' },
  error: { color: '#c0392b', fontSize: 18, minHeight: 28, margin: '12px 0' },
  ok: { background: '#e8f6ee', borderRadius: 10, padding: 16, fontSize: 20, margin: '12px 0 20px' },
  row: { display: 'flex', gap: 12 },
  button: { flex: 1, fontSize: 22, padding: '16px 0', border: 0, borderRadius: 10,
    background: '#064b57', color: '#fff', cursor: 'pointer' },
  ghost: { flex: 1, fontSize: 22, padding: '16px 0', border: '2px solid #064b57', borderRadius: 10,
    background: '#fff', color: '#064b57', cursor: 'pointer' },
};

export default function KioskSetupScreen() {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [device, setDevice] = useState(null);   // 확인된 단말 { village_name, install_location }
  const alreadySet = hasKioskKey();

  async function submit(e) {
    e?.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true); setError(''); setDevice(null);
    try {
      const out = await checkKioskKey(key);
      saveKioskKey(key);
      setDevice(out);
    } catch (err) {
      const code = err?.code ?? 'NETWORK';
      setError(ERROR_TEXT[code] ?? ERROR_TEXT.NETWORK);
    } finally {
      setBusy(false);
    }
  }

  const start = () => window.location.replace('/');   // ?setup 을 떼고 키오스크 첫 화면으로

  return (
    <div style={S.page}>
      <form style={S.card} onSubmit={submit} data-testid="kiosk-setup">
        <h1 style={S.h1}>키오스크 설치</h1>
        <p style={S.p}>
          {alreadySet
            ? '이 단말에는 이미 키가 저장돼 있어요. 바꾸려면 새 단말 키를 넣어 주세요.'
            : '이 단말은 아직 등록되지 않았어요. 관리자에게 받은 단말 키를 넣어 주세요.'}
        </p>

        {device ? (
          <>
            <div style={S.ok}>
              등록을 마쳤어요.<br />
              마을: {device.village_name || '-'}<br />
              장소: {device.install_location || '-'}
            </div>
            <div style={S.row}>
              <button type="button" style={S.button} onClick={start}>키오스크 시작</button>
            </div>
          </>
        ) : (
          <>
            <input
              style={S.input}
              type="password"
              autoComplete="off"
              autoFocus
              aria-label="단말 키"
              placeholder="단말 키"
              value={key}
              disabled={busy}
              onChange={(e) => { setKey(e.target.value); setError(''); }}
            />
            <div style={S.error} role="alert">{error}</div>
            <div style={S.row}>
              {alreadySet && <button type="button" style={S.ghost} onClick={start}>그대로 두기</button>}
              <button type="submit" style={S.button} disabled={busy || !key.trim()}>
                {busy ? '확인하는 중…' : '확인하고 저장'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
