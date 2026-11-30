import { useEffect, useRef, useState } from 'react';
import { DRINK_OPTIONS, MENU, PRODUCTS, PRODUCT_DESC, RECOMMEND, mcImage } from '../kiosk/edu/megaMenu';

// K-03 메가커피 키오스크 연습 (편의기능 > 키오스크 교육) — 11/27 보람 수정 (프론트 담당 허가: 편의기능 한정)
// 왜: 예전엔 Figma 그림 60장 위에 투명 누름 칸만 올려서, 어떤 상품을 눌러도 「(ICE) 할메가미숫커피」 옵션 그림만 떴고
//     옵션을 골라도 값이 안 바뀌었으며, 남은 시간은 그림 속 숫자(120) 그대로, 장바구니 조회도 남의 상품이 보였다.
//     동명카츠(DongmyeongKiosk)처럼 실제로 동작하는 화면으로 다시 만든다. 모양은 Figma 메가커피 화면을 따른다.
//   · 누른 상품의 상세(사진·이름·값)가 뜨고, 음료는 옵션을 고르면 「선택된 옵션」과 값에 바로 반영
//   · 남은 시간: 처음 120초, 화면을 누를 때마다 120초로 다시 채움. 0초가 되면 첫 화면으로(주문 비움)
//   · 장바구니 조회: 내가 담은 상품·옵션·수량·금액
// 교육용 화면이라 우리 키오스크 규칙(큰 글씨 등)은 따르지 않는다(11/25 결정). 아래 띠([처음부터][연습 끝내기])만 우리 화면.

const DESIGN_H = 1920;
const BAND_H = 160; // 아래 띠 높이 (DongmyeongKiosk 와 같게)
const SCALE = (DESIGN_H - BAND_H) / DESIGN_H;
const LEFT = Math.round((1080 - 1080 * SCALE) / 2);

const PAGE_SIZE = 8; // 한 쪽 상품 수 (4 x 2)
const LIMIT_SEC = 120; // 남은 시간
const TOAST_MS = 1600;

// 소분류 칸 수에 따른 x 위치와 너비 (Figma)
const SUB_BOX = { 5: [[24, 232, 440, 648, 856], 200], 4: [[24, 284, 544, 804], 252], 3: [[24, 371, 717], 339], 2: [[24, 544], 512] };

const won = (n) => `${n.toLocaleString('ko-KR')}원`;
const oneLine = (s) => s.replace(/\n/g, ' ');
const ALL_OPTIONS = DRINK_OPTIONS.flatMap((g) => g.items);
const optionById = (id) => ALL_OPTIONS.find((o) => o.id === id);
const optionNames = (ids) => ids.map((id) => oneLine(optionById(id).name)).join(', ');

/** 옵션 칸 그림 (Figma 의 갈색 선 그림을 간단히 따라 그림) */
function OptionIcon({ kind }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinejoin: 'round', strokeLinecap: 'round' };
  if (kind === 'cup') return <svg viewBox="0 0 32 32"><path {...common} d="M7 7h18l-2 20H9z M8 12h16" /></svg>;
  if (kind === 'shot') return <svg viewBox="0 0 32 32"><path {...common} d="M8 5h16l-2 22H10z M9 11h14 M9.5 17h13" /></svg>;
  if (kind === 'shot2') return <svg viewBox="0 0 32 32"><path {...common} d="M3 7h11l-1.5 19h-8z M18 7h11l-1.5 19h-8z M4 12h9 M19 12h9" /></svg>;
  if (kind === 'syrup') return <svg viewBox="0 0 32 32"><path {...common} d="M9 12h12v16H9z M12 12V7h6v5 M12 7h10v3 M12 18h6v5h-6z" /></svg>;
  if (kind === 'pearl') return <svg viewBox="0 0 32 32"><path {...common} d="M6 5h20l-3 22H9z M7 10h18" /><circle cx="13" cy="20" r="1.6" /><circle cx="18" cy="18" r="1.6" /><circle cx="17" cy="23" r="1.6" /></svg>;
  return <svg viewBox="0 0 32 32"><path {...common} d="M6 26c-2-4 2-7 5-7-3-3 0-8 5-7 0-4 3-6 5-6-1 3 2 5 1 8 4 1 6 6 3 9 3 1 3 3 2 3z" /></svg>;
}

export default function MegaCoffeeKiosk({ screen }) {
  const [page, setPage] = useState('start'); // 'start' | 'list' | 'cart'
  const [main, setMain] = useState(0);
  const [sub, setSub] = useState(0);
  const [listPage, setListPage] = useState(0);
  const [cart, setCart] = useState([]); // { key, pid, opts:[id], qty, unit }
  const [modal, setModal] = useState(null); // detail | confirm | method | stamp | cjone | card | reset | done
  const [detail, setDetail] = useState(null); // { pid, chosen:[id] }
  const [phone, setPhone] = useState(''); // 스탬프 적립 번호 (010 뒤 8자리)
  const [paid, setPaid] = useState(0); // 주문 완료 화면에 보일 결제 금액
  const [remain, setRemain] = useState(LIMIT_SEC);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);
  const cartListRef = useRef(null);

  // 왜: 다음 화면이 늦게 뜨면 어르신이 또 누른다. 첫 화면·결제 그림을 미리 받아 둔다(상품 사진은 쪽마다 받음)
  useEffect(() => {
    ['ui/start', 'ui/pay_methods', 'ui/card_reader'].forEach((name) => {
      const img = new Image();
      img.src = mcImage(name);
    });
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), TOAST_MS);
  };

  const goStart = () => {
    setModal(null);
    setDetail(null);
    setCart([]);
    setPhone('');
    setMain(0);
    setSub(0);
    setListPage(0);
    setPage('start');
  };

  // ---------- 남은 시간: 처음 120초, 누를 때마다 120초로, 0초면 첫 화면 ----------
  useEffect(() => {
    if (page === 'start') return undefined;
    const timer = window.setInterval(() => setRemain((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [page]);
  useEffect(() => {
    if (page !== 'start' && remain === 0) goStart();
  }, [remain, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const touch = () => setRemain(LIMIT_SEC);

  // ---------- 분류 ----------
  const subs = MENU[main].subs;
  const items = subs[sub].items;
  const lastPage = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1);
  const pageItems = items.slice(listPage * PAGE_SIZE, (listPage + 1) * PAGE_SIZE);
  const selectMain = (m) => {
    setMain(m);
    setSub(0);
    setListPage(0);
  };
  const selectSub = (s) => {
    setSub(s);
    setListPage(0);
  };

  // ---------- 상품 상세 · 옵션 ----------
  const openDetail = (pid) => {
    if (PRODUCTS[pid].sold) {
      showToast('일시품절된 상품이에요');
      return;
    }
    setDetail({ pid, chosen: [] });
    setModal('detail');
  };
  const toggleOption = (group, opt) => {
    if (opt.sold) {
      showToast('일시품절된 옵션이에요');
      return;
    }
    setDetail((d) => {
      if (d.chosen.includes(opt.id)) return { ...d, chosen: d.chosen.filter((id) => id !== opt.id) };
      // 샷 추가 / 2샷 추가는 하나만
      const rest = group.one ? d.chosen.filter((id) => !group.items.some((o) => o.id === id)) : d.chosen;
      return { ...d, chosen: [...rest, opt.id] };
    });
  };
  const product = detail ? PRODUCTS[detail.pid] : null;
  // 옵션 순서를 화면 순서로 맞춰 둔다(같은 옵션 조합이면 같은 줄로 합치려고)
  const chosenSorted = detail ? ALL_OPTIONS.filter((o) => detail.chosen.includes(o.id)).map((o) => o.id) : [];
  const detailUnit = product ? product.price + chosenSorted.reduce((s, id) => s + optionById(id).price, 0) : 0;

  const addToCart = () => {
    const key = `${detail.pid}|${chosenSorted.join(',')}`;
    setCart((prev) => {
      if (prev.some((c) => c.key === key)) return prev.map((c) => (c.key === key ? { ...c, qty: Math.min(99, c.qty + 1) } : c));
      return [...prev, { key, pid: detail.pid, opts: chosenSorted, qty: 1, unit: detailUnit }];
    });
    setModal(null);
    showToast(`${oneLine(product.name)} 담았어요`);
    window.setTimeout(() => {
      if (cartListRef.current) cartListRef.current.scrollTop = cartListRef.current.scrollHeight;
    }, 0);
  };
  const addRecommend = (pid) => {
    const p = PRODUCTS[pid];
    if (p.sold) {
      showToast('일시품절된 상품이에요');
      return;
    }
    const key = `${pid}|`;
    setCart((prev) => {
      if (prev.some((c) => c.key === key)) return prev.map((c) => (c.key === key ? { ...c, qty: Math.min(99, c.qty + 1) } : c));
      return [...prev, { key, pid, opts: [], qty: 1, unit: p.price }];
    });
    showToast(`${oneLine(p.name)} 담았어요`);
  };

  // ---------- 장바구니 ----------
  const total = cart.reduce((s, c) => s + c.unit * c.qty, 0);
  const count = cart.reduce((s, c) => s + c.qty, 0);
  const changeQty = (key, n) => {
    setCart((prev) => prev.map((c) => (c.key === key ? { ...c, qty: Math.min(99, c.qty + n) } : c)).filter((c) => c.qty > 0));
  };
  const removeLine = (key) => setCart((prev) => prev.filter((c) => c.key !== key));

  const needCart = (fn) => () => {
    if (cart.length === 0) {
      showToast('먼저 상품을 담아 주세요');
      return;
    }
    fn();
  };
  // 처음으로 · 전체 삭제: 담은 게 있으면 「주문 초기화」를 묻는다
  const askReset = () => {
    if (cart.length === 0) goStart();
    else setModal('reset');
  };

  // ---------- 결제 ----------
  const pressKey = (key) => {
    setPhone((prev) => {
      if (key === '←') return prev.slice(0, -1);
      if (key === '010') return '';
      return prev.length >= 8 ? prev : prev + key;
    });
  };
  const phoneText = `010-${phone.slice(0, 4)}${phone.length > 4 ? `-${phone.slice(4)}` : ''}`;
  const approve = () => {
    setPaid(total);
    setModal('done');
  };

  // 아래 띠 버튼은 우리 화면 연결표(flowRoutes)로 보낸다 → 클릭 로그도 같이 남는다
  const sendAction = (label) => {
    window.dispatchEvent(new CustomEvent('kiosk-action', { detail: { screen, label } }));
  };

  const header = (
    <>
      <button type="button" className="mc-btn-first" onClick={askReset}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
        처음으로
      </button>
      <h1 className="mc-title">메가엠지씨커피</h1>
      <button type="button" className="mc-btn-lang" onClick={() => showToast('연습 화면은 한국어만 지원해요')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></g></svg>
        LANGUAGE
      </button>
    </>
  );

  const closeX = (onClick, cls = '') => (
    <button type="button" className={`mc-x ${cls}`} onClick={onClick} aria-label="닫기">✕</button>
  );

  return (
    <div className="edu-practice" data-kind="megacoffee">
      <div className="edu-stage mc-kiosk" style={{ left: LEFT, transform: `scale(${SCALE})` }} onPointerDown={touch}>
        {/* ── 시작 대기: 화면을 누르면 주문 시작 ── */}
        {page === 'start' ? (
          <button
            type="button"
            className="mc-start"
            onClick={() => {
              setRemain(LIMIT_SEC);
              setPage('list');
            }}
          >
            <img src={mcImage('ui/start')} alt="메가커피 시작 화면 — 화면을 눌러 주문을 시작하세요" draggable={false} />
          </button>
        ) : null}

        {/* ── 메뉴 목록 ── */}
        {page === 'list' ? (
          <section className="mc-screen">
            {header}
            <nav className="mc-mains">
              {MENU.map((m, i) => (
                <button key={m.name} type="button" className={`mc-main${i === main ? ' is-active' : ''}`} onClick={() => selectMain(i)}>
                  {m.name}
                </button>
              ))}
            </nav>
            <nav className="mc-subs">
              {subs.map((s, i) => {
                const [xs, w] = SUB_BOX[subs.length];
                return (
                  <button
                    key={s.name}
                    type="button"
                    className={`mc-sub${i === sub ? ' is-active' : ''}`}
                    style={{ left: xs[i], width: w }}
                    onClick={() => selectSub(i)}
                  >
                    {s.name}
                  </button>
                );
              })}
            </nav>

            <div className="mc-grid">
              {pageItems.map((pid) => {
                const p = PRODUCTS[pid];
                return (
                  <button key={pid} type="button" className={`mc-card${p.sold ? ' is-sold' : ''}`} onClick={() => openDetail(pid)}>
                    <div className="mc-card-img">
                      <img src={mcImage(`items/${pid}`)} alt="" draggable={false} />
                      {p.sold ? <span className="mc-soldout">일시품절</span> : null}
                    </div>
                    {p.orig ? <del className="mc-card-orig">{won(p.orig)}</del> : null}
                    <div className="mc-card-name">{p.name}</div>
                    <div className="mc-card-price">{won(p.price)}</div>
                  </button>
                );
              })}
              {items.length === 0 ? <p className="mc-empty">준비 중인 메뉴예요. 다른 분류를 눌러 주세요.</p> : null}
            </div>

            {/* 쪽 넘기기 */}
            {listPage > 0 ? (
              <button type="button" className="mc-pager mc-pager--prev" onClick={() => setListPage((p) => p - 1)}>‹ 이전</button>
            ) : null}
            {lastPage > 0 ? (
              <div className="mc-dots">
                {Array.from({ length: lastPage + 1 }, (_, i) => <span key={i} className={i === listPage ? 'is-on' : ''} />)}
              </div>
            ) : null}
            {listPage < lastPage ? (
              <button type="button" className="mc-pager mc-pager--next" onClick={() => setListPage((p) => p + 1)}>다음 ›</button>
            ) : null}

            {/* 아래: 장바구니 */}
            <button type="button" className="mc-btn-cartview" onClick={() => setPage('cart')}>장바구니 조회</button>
            <div className="mc-cart-head"><span>메뉴</span><span>수량</span><span>가격</span></div>
            <ul className="mc-cart-list" ref={cartListRef}>
              {cart.map((c) => (
                <li key={c.key}>
                  <button type="button" className="mc-cart-del" onClick={() => removeLine(c.key)} aria-label="빼기">✕</button>
                  <span className="mc-cart-name">
                    {oneLine(PRODUCTS[c.pid].name)}
                    {c.opts.length ? <small>{`+ ${optionNames(c.opts)}`}</small> : null}
                  </span>
                  <span className="mc-cart-qty">
                    <button type="button" onClick={() => changeQty(c.key, -1)} aria-label="하나 빼기">−</button>
                    <b>{`${c.qty}개`}</b>
                    <button type="button" onClick={() => changeQty(c.key, 1)} aria-label="하나 더">+</button>
                  </span>
                  <span className="mc-cart-price">{won(c.unit * c.qty)}</span>
                </li>
              ))}
            </ul>

            <div className="mc-remain">
              <span className="mc-remain-label">남은 시간</span>
              <span className="mc-remain-sec">{remain}</span>
              <span className="mc-remain-unit">초</span>
            </div>
            <button type="button" className="mc-btn-clear" onClick={needCart(() => setModal('reset'))}>전체<br />삭제</button>
            <div className="mc-count"><span>선택한 상품</span><b>{`${count}개`}</b></div>
            <button type="button" className="mc-btn-pay" onClick={needCart(() => setModal('confirm'))}>
              <svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2.4"><rect x="3" y="7" width="26" height="18" rx="3" /><path d="M3 13h26M8 20h6" /></g></svg>
              <span><b>{won(total)}</b>결제하기</span>
            </button>
          </section>
        ) : null}

        {/* ── 장바구니 조회 (주문 상세) ── */}
        {page === 'cart' ? (
          <section className="mc-screen">
            {header}
            <h2 className="mc-od-title">주문 상세</h2>
            <p className="mc-od-sub">담은 상품과 수량을 확인해 주세요.</p>
            <p className="mc-od-remain">{`남은 시간 ${remain}초`}</p>
            <div className="mc-od-box">
              <div className="mc-od-boxhead"><b>담은 상품</b><b className="accent">{`${count}개`}</b></div>
              <div className="mc-od-row mc-od-row--head"><span>상품</span><span>수량</span><span>금액</span></div>
              <div className="mc-od-rows">
                {cart.length === 0 ? <p className="mc-od-empty">담은 상품이 없어요.</p> : null}
                {cart.map((c) => (
                  <div key={c.key} className="mc-od-row">
                    <span>
                      <b>{oneLine(PRODUCTS[c.pid].name)}</b>
                      <small>{`개당 ${won(c.unit)}`}</small>
                      {c.opts.length ? <small>{`옵션: ${optionNames(c.opts)}`}</small> : null}
                    </span>
                    <span>{`${c.qty}개`}</span>
                    <span><b>{won(c.unit * c.qty)}</b></span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mc-od-pay">
              <b className="mc-od-paytitle">결제 금액</b>
              <div className="mc-od-line"><span>상품 금액</span><span>{won(total)}</span></div>
              <div className="mc-od-line mc-od-line--total"><b>총 결제 금액</b><b>{won(total)}</b></div>
              <button type="button" className="mc-od-back" onClick={() => setPage('list')}>메뉴로 돌아가기</button>
              <button type="button" className="mc-od-go" onClick={needCart(() => setModal('confirm'))}>결제하기</button>
            </div>
          </section>
        ) : null}

        {modal && modal !== 'detail' ? <div className="mc-dim" aria-hidden="true" /> : null}

        {/* ── 상품 상세 · 음료 옵션 ── */}
        {modal === 'detail' && product ? (
          <section className="mc-detail">
            <div className="mc-detail-head">
              <h2>{product.drink ? '음료 옵션을 선택해 주세요' : '상품을 확인해 주세요'}</h2>
              <button type="button" className="mc-btn-dark" onClick={() => setModal(null)}>닫기</button>
            </div>
            <div className="mc-detail-product">
              <img src={mcImage(`items/${detail.pid}`)} alt="" draggable={false} />
              <div>
                <h3>{oneLine(product.name)}</h3>
                {PRODUCT_DESC[oneLine(product.name)] ? <p>{PRODUCT_DESC[oneLine(product.name)]}</p> : null}
              </div>
              <b className="mc-detail-price">{won(detailUnit)}</b>
            </div>
            {product.drink ? (
              <>
                <div className="mc-detail-chosen">
                  <b>선택된 옵션</b>
                  <span className="mc-chosen-box">{chosenSorted.length ? optionNames(chosenSorted) : ''}</span>
                  <button type="button" className="mc-btn-dark" onClick={() => setDetail((d) => ({ ...d, chosen: [] }))}>초기화</button>
                </div>
                <div className="mc-detail-options">
                  {DRINK_OPTIONS.map((g, gi) => (
                    <div key={`${g.title}-${gi}`} className="mc-opt-group">
                      <h4>{g.title}</h4>
                      <div className="mc-opt-row">
                        {g.items.map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            className={`mc-opt${detail.chosen.includes(o.id) ? ' is-on' : ''}${o.sold ? ' is-sold' : ''}`}
                            onClick={() => toggleOption(g, o)}
                          >
                            <span className="mc-opt-icon"><OptionIcon kind={o.icon} /></span>
                            {o.sold ? <span className="mc-soldout mc-soldout--opt">일시품절</span> : null}
                            <span className="mc-opt-name">{o.name}</span>
                            <b>{`+${won(o.price)}`}</b>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="mc-detail-none">이 상품은 고를 옵션이 없어요. [주문담기]를 눌러 주세요.</p>
            )}
            <div className="mc-detail-foot">
              <button type="button" className="mc-foot-cancel" onClick={() => setModal(null)}>취소</button>
              <button type="button" className="mc-foot-add" onClick={addToCart}>주문담기</button>
            </div>
          </section>
        ) : null}

        {/* ── 주문 세부내역 확인 ── */}
        {modal === 'confirm' ? (
          <section className="mc-pop mc-pop--confirm">
            <div className="mc-pop-head"><h2>주문 세부내역을 다시 한번 확인하여 주세요</h2>{closeX(() => setModal(null), 'is-round')}</div>
            <ol className="mc-confirm-list">
              {cart.map((c, i) => (
                <li key={c.key}>
                  <span className="no">{i + 1}</span>
                  <span className="name">
                    {oneLine(PRODUCTS[c.pid].name)}
                    {c.opts.length ? <small>{`+ ${optionNames(c.opts)}`}</small> : null}
                  </span>
                  <span>{`${c.qty}개`}</span>
                  <span className="price">{won(c.unit * c.qty)}</span>
                </li>
              ))}
            </ol>
            <p className="mc-confirm-notice">※ 매장 이용 시 일회용컵 사용 불가 ※</p>
            <div className="mc-confirm-sum">
              <span>총 수량</span><b>{`${count}개`}</b><span>총 결제금액</span><b className="accent">{won(total)}</b>
            </div>
            <div className="mc-recommend">
              {RECOMMEND.map((pid) => (
                <button key={pid} type="button" className="mc-rec" onClick={() => addRecommend(pid)}>
                  <img src={mcImage(`items/${pid}`)} alt="" draggable={false} />
                  {PRODUCTS[pid].sold ? <span className="mc-soldout mc-soldout--rec">일시품절</span> : null}
                  <span className="mc-rec-name">{PRODUCTS[pid].name}</span>
                  <b>{won(PRODUCTS[pid].price)}</b>
                </button>
              ))}
            </div>
            <div className="mc-confirm-foot">
              <button type="button" className="mc-cf-back" onClick={() => setModal(null)} aria-label="뒤로">←</button>
              <button type="button" className="mc-cf-here" onClick={() => setModal('method')}>먹고가기<br /><small>(다회용컵)</small></button>
              <button type="button" className="mc-cf-togo" onClick={() => setModal('method')}>포장하기<br /><small>(일회용컵)</small></button>
            </div>
          </section>
        ) : null}

        {/* ── 결제수단 선택 ── */}
        {modal === 'method' ? (
          <section className="mc-pop mc-pop--method">
            <div className="mc-pop-head"><h2>결제수단 선택</h2>{closeX(() => setModal(null), 'is-round')}</div>
            <div className="mc-method-img">
              <img src={mcImage('ui/pay_methods')} alt="할인수단·결제수단 고르기" draggable={false} />
              {/* STEP 1(할인수단)은 눌러도 그대로, STEP 2(결제수단)를 누르면 다음으로 */}
              <button type="button" className="mc-method-step2" onClick={() => { setPhone(''); setModal('stamp'); }} aria-label="결제수단 고르기" />
            </div>
            <div className="mc-method-sum">
              <span>주문금액</span><b>{won(total)}</b><span className="gap">결제할 금액</span><b className="accent">{won(total)}</b>
            </div>
          </section>
        ) : null}

        {/* ── 스탬프 적립 ── */}
        {modal === 'stamp' ? (
          <section className="mc-pop mc-pop--stamp">
            <div className="mc-stamp-head">
              <h2>스탬프 적립</h2>
              <p>메가MGC커피 앱 가입 시 적립된 스탬프 확인 및 사용 가능</p>
              {closeX(() => setModal('cjone'), 'is-round')}
            </div>
            <div className="mc-stamp-phone">{phoneText}</div>
            <div className="mc-keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '010', '0', '←'].map((k) => (
                <button key={k} type="button" onClick={() => pressKey(k)}>{k}</button>
              ))}
            </div>
            <button type="button" className="mc-stamp-save" onClick={() => setModal('cjone')}>적립</button>
            <p className="mc-stamp-note">
              입력하신 번호는 스탬프 적립 및 혜택 제공을 위해 수집·이용됩니다.<br />
              앱 가입 시 동일한 번호의 스탬프 이력이 자동으로 연동됩니다.
            </p>
          </section>
        ) : null}

        {/* ── CJ ONE 적립 ── */}
        {modal === 'cjone' ? (
          <section className="mc-pop mc-pop--cjone">
            <div className="mc-pop-head mc-pop-head--small"><h2>Easy KIOSK</h2></div>
            <p className="mc-cjone-q">CJ ONE 포인트를 적립하시겠습니까?</p>
            <div className="mc-two">
              <button type="button" className="mc-btn-orange" onClick={() => setModal('card')}>예</button>
              <button type="button" className="mc-btn-black" onClick={() => setModal('card')}>아니오</button>
            </div>
          </section>
        ) : null}

        {/* ── 카드 결제 ── */}
        {modal === 'card' ? (
          <section className="mc-pop mc-pop--card">
            <div className="mc-pop-head"><h2>카드 결제 (간편 결제)</h2>{closeX(() => setModal(null), 'is-round')}</div>
            <div className="mc-card-rows">
              <div className="mc-card-row is-fill"><span>총 결제금액</span><b className="accent">{won(total)}</b></div>
              <div className="mc-card-row"><span>할부개월</span><span>일시불</span></div>
              <div className="mc-card-row is-fill"><span>카드번호</span><span /></div>
            </div>
            <div className="mc-two mc-two--card">
              <button type="button" className="mc-btn-black" onClick={() => setModal(null)}>취소</button>
              <button type="button" className="mc-btn-orange" onClick={approve}>승인 요청</button>
            </div>
            <p className="mc-card-guide">그림에 표시된 위치에 신용카드 또는 체크카드를 넣어 주세요.</p>
            <p className="mc-card-guide2">삼성페이는 카드 리더기, 애플페이는 NFC 리더기에<br />휴대폰을 대 주세요.</p>
            <button type="button" className="mc-card-reader" onClick={approve} aria-label="카드 넣기">
              <img src={mcImage('ui/card_reader')} alt="" draggable={false} />
            </button>
          </section>
        ) : null}

        {/* ── 주문 초기화 ── */}
        {modal === 'reset' ? (
          <section className="mc-pop mc-pop--small">
            <div className="mc-pop-head"><h2>주문 초기화</h2>{closeX(() => setModal(null))}</div>
            <div className="mc-small-icon is-warn">!</div>
            <p className="mc-small-msg">장바구니에 담긴 상품이 있습니다.</p>
            <p className="mc-small-sub">주문 내역을 모두 초기화하고 첫 화면으로 돌아가시겠습니까?</p>
            <div className="mc-two">
              <button type="button" className="mc-btn-black" onClick={() => setModal(null)}>취소</button>
              <button type="button" className="mc-btn-orange" onClick={goStart}>초기화</button>
            </div>
          </section>
        ) : null}

        {/* ── 주문 완료 ── */}
        {modal === 'done' ? (
          <section className="mc-pop mc-pop--small">
            <div className="mc-pop-head"><h2>주문 완료</h2>{closeX(goStart)}</div>
            <div className="mc-small-icon is-ok">✓</div>
            <p className="mc-small-msg">주문이 완료되었습니다.</p>
            <p className="mc-small-sub">{`결제 금액 ${won(paid)}`}</p>
            <div className="mc-two">
              <button type="button" className="mc-btn-orange mc-btn-wide" onClick={goStart}>확인</button>
            </div>
          </section>
        ) : null}

        <div className={`mc-toast${toast ? ' is-show' : ''}`} role="status">{toast}</div>
      </div>

      {/* 아래 띠 — 연습에서 나가는 길 */}
      <div className="edu-band">
        {/* 11/30 PM 확정 · 띠 시안 A: 가게 이름 대신 연습이라 고장 나지 않는다는 안심 문구(현장: 고장 날까 봐 안 누르심). 가게는 위 화면으로 보인다 */}
        <p className="edu-band-title">{'연습 화면이에요.\n편하게 눌러 보세요.'}</p>
        <button type="button" className="edu-band-btn edu-band-btn--ghost" onClick={goStart}>
          처음부터
        </button>
        <button type="button" className="edu-band-btn" onClick={() => sendAction('연습 끝내기')}>
          연습 끝내기
        </button>
      </div>
    </div>
  );
}
