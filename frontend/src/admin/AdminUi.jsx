// src/admin/AdminUi.jsx
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면 공통 부품. Figma 「관리자 대시보드」 페이지 00_컴포넌트와 이름을 맞췄다.
//   Admin/Button (Primary·Secondary·Danger·Ghost) · Admin/Badge (Green·Red·Gray·Blue·Cream)
//   카드 · 팝업(가림판 #9AA0A5 55%) · 토스트 · 안내 띠 · 비밀번호 4칸 · 불러오기 상태
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from 'react';

/** 버튼. tone = primary | secondary | danger | ghost */
export function Button({ tone = 'primary', small = false, block = false, children, ...rest }) {
  return (
    <button
      type="button"
      className={`adm-btn adm-btn--${tone}${small ? ' adm-btn--sm' : ''}${block ? ' adm-btn--block' : ''}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** 상태 배지. tone = green | red | gray | blue | cream */
export function Badge({ tone = 'gray', children }) {
  return <span className={`adm-badge adm-badge--${tone}`}>{children}</span>;
}

/** 흰 카드. title 이 있으면 머리줄을 그린다. */
export function Card({ title, extra, children, className = '', danger = false, ok = false }) {
  return (
    <section className={`adm-card${danger ? ' adm-card--danger' : ''}${ok ? ' adm-card--ok' : ''} ${className}`}>
      {(title || extra) && (
        <header className="adm-card__head">
          {title && <h2 className="adm-card__title">{title}</h2>}
          {extra && <div className="adm-card__extra">{extra}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** 안내 띠. tone = info | warn | error */
export function Banner({ tone = 'info', title, children }) {
  return (
    <div className={`adm-banner adm-banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {title && <strong className="adm-banner__title">{title}</strong>}
      <div>{children}</div>
    </div>
  );
}

/** 가운데 팝업. Esc·가림판 클릭으로 닫힌다(onClose 가 있을 때만). */
export function Modal({ title, onClose, children, width = 520 }) {
  useEffect(() => {
    if (!onClose) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="adm-dim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="adm-modal" role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
        {title && <h2 className="adm-modal__title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

/** 화면 위쪽 토스트 — 4초 뒤 사라진다. */
export function Toast({ message, onDone }) {
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => onDone?.(), 4000);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return <div className="adm-toast" role="status"><span aria-hidden>✓</span>{message}</div>;
}

/** 비밀번호 4칸. 숫자만 받고, 칸을 누르면 숨은 입력칸에 초점이 간다. */
export function PinInput({ value, onChange, autoFocus = false, label = '새 비밀번호 4자리' }) {
  const ref = useRef(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <div className="adm-pin" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        className="adm-pin__hidden"
        aria-label={label}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
      />
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`adm-pin__box${value[i] ? ' is-filled' : ''}${value.length === i ? ' is-current' : ''}`}>
          {value[i] ? '•' : ''}
        </span>
      ))}
    </div>
  );
}

/** 입력칸 한 줄 (이름표 + 입력 + 도움말/오류) */
export function Field({ label, required, help, error, extra, children }) {
  return (
    <label className={`adm-field${error ? ' has-error' : ''}`}>
      <span className="adm-field__label">{label}{required && ' *'}{extra}</span>
      {children}
      {error ? <span className="adm-field__error">{error}</span> : help && <span className="adm-field__help">{help}</span>}
    </label>
  );
}

/** 불러오는 중 · 오류 · 빈 목록 공통 표시 */
export function LoadState({ loading, error, empty, emptyText = '아직 내용이 없어요.', onRetry }) {
  if (loading) return <p className="adm-state">불러오는 중이에요…</p>;
  if (error) {
    return (
      <div className="adm-state adm-state--error">
        <p>{error.text ?? '불러오지 못했어요.'}</p>
        {onRetry && <Button tone="ghost" small onClick={onRetry}>다시 불러오기</Button>}
      </div>
    );
  }
  if (empty) return <p className="adm-state">{emptyText}</p>;
  return null;
}

/**
 * 비동기 불러오기 도우미. deps 가 바뀌면 다시 부르고, 화면이 사라진 뒤 도착한 응답은 버린다.
 * @returns {{data, error, loading, reload}}
 */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(fn)
      .then((data) => { if (alive) setState({ data, error: null, loading: false }); })
      .catch((error) => { if (alive) setState({ data: null, error, loading: false }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload };
}
