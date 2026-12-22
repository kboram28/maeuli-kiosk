// src/admin/screens/LoginScreen.jsx
// MA-SC-08a 관리자 로그인 (PM 시안 UX-007 · Figma [G4화면] G4-01·02)
//   API-ACC-01 POST /api/admin/auth/sessions { login_id, password }
//   1. 두 칸이 다 차야 [로그인]이 켜진다
//   2. 오류 문구 자리는 평소 비어 있다. 실패하면 비밀번호 칸만 비운다(아이디는 그대로)
//   3. 성공 → 권한 조회(ACC-02, AdminApp) → 첫 화면
//   처리 중: 「확인하는 중…」 · 버튼·칸 잠금
//   오류: 401 ADMIN_AUTH_FAILED / 403 ACCOUNT_DISABLED / 네트워크 「서버에 연결하지 못했어요.」 [다시 시도]
//   ★ 비밀번호는 콘솔·로그에 남기지 않는다
import { useState } from 'react';
import { login } from '../adminApi';
import { saveAdminLogin } from '../adminClient';
import { Banner, Button, Field } from '../AdminUi';

// 오류 코드 → 화면 문구 (PM 시안 문구)
const ERROR_TEXT = {
  ADMIN_AUTH_FAILED: '아이디나 비밀번호가 맞지 않아요. 다시 입력해 주세요.',
  ACCOUNT_DISABLED: '사용이 중지된 계정이에요.',
  NETWORK: '서버에 연결하지 못했어요.',
};

export default function LoginScreen({ onLoggedIn, notice }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);     // { code, text }
  const [busy, setBusy] = useState(false);

  const filled = loginId.trim() !== '' && password !== '';

  async function submit(e) {
    e?.preventDefault();
    if (!filled || busy) return;
    setBusy(true); setError(null);
    try {
      const out = await login(loginId.trim(), password);
      saveAdminLogin(out);     // 관리자 토큰은 주민 세션 토큰과 다른 키(mai.admin.token)에 둔다
      onLoggedIn();
    } catch (err) {
      // [백엔드 수정] 261222 — 보안 점검 A: 표에 없는 오류(ADMIN_LOGIN_LOCKED 등)는 서버 안내 문구를 보여준다 (err.text 는 없는 값이라 빈 칸이 됐음)
      setError({ code: err.code, text: ERROR_TEXT[err.code] ?? err.sentences?.join(' ') ?? '로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
      if (err.code !== 'NETWORK') setPassword('');   // 실패하면 비밀번호 칸만 비운다
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-login">
      <form className="adm-login__card" onSubmit={submit}>
        <h1 className="adm-login__logo">마을이 관리</h1>
        {notice && <Banner tone="warn">{notice}</Banner>}
        <Field label="아이디">
          <input className="adm-input" value={loginId} autoComplete="username" autoFocus disabled={busy}
            placeholder="아이디를 넣어 주세요"
            onChange={(e) => { setLoginId(e.target.value); setError(null); }} />
        </Field>
        <Field label="비밀번호">
          <input className={`adm-input${error && error.code !== 'NETWORK' ? ' is-error' : ''}`} type="password"
            value={password} autoComplete="current-password" disabled={busy} placeholder="비밀번호를 넣어 주세요"
            onChange={(e) => { setPassword(e.target.value); setError(null); }} />
        </Field>
        {/* 오류 문구 자리 — 평소엔 비어 있어도 높이를 지켜 버튼이 움직이지 않게 */}
        <div className={`adm-login__error${error ? ' is-on' : ''}`} role={error ? 'alert' : undefined}>
          {error && (
            <>
              <span>{error.text}</span>
              {error.code === 'NETWORK' && <Button tone="ghost" small onClick={submit}>다시 시도</Button>}
            </>
          )}
        </div>
        <Button block type="submit" disabled={!filled || busy} data-log="G4-01_로그인_버튼" /* [로그] 11/21 아이디·비밀번호는 안 남김 */>{busy ? '확인하는 중…' : '로그인'}</Button>
        <p className="adm-muted adm-small">두 칸을 모두 채우면 [로그인]이 켜져요.</p>
      </form>
    </div>
  );
}
