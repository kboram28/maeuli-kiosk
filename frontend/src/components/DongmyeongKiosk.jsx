import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, DM_IMAGES, MENU_DESC, OPTION_GROUPS, STORE_NAME, dmImage } from '../kiosk/edu/dongmyeongMenu';

// K-02 동명카츠 키오스크 연습 (편의기능 > 키오스크 교육) — 11/27 보람 수정 (프론트 담당 허가: 편의기능 한정)
// 왜: 예전엔 Figma 그림 위에 투명 누름 칸만 올려서 어떤 메뉴를 골라도 「등심도시락」 상세만 떴고,
//     수량·옵션·장바구니 금액도 실제와 달랐다. 보람님이 만든 동명카츠 키오스크(app.js) 동작을 그대로 옮긴다.
//     홈 → 주문(분류/메뉴/상세/장바구니) → 카드·간편결제 → 결제완료 → 홈
// 교육용 화면이라 우리 키오스크 규칙(큰 글씨 등)은 따르지 않는다(11/25 결정). 아래 띠([처음부터][연습 끝내기])만 우리 화면.

const DESIGN_H = 1920;
const BAND_H = 160; // 아래 띠 높이 (MegaCoffeeKiosk 와 같게)
const SCALE = (DESIGN_H - BAND_H) / DESIGN_H;
const LEFT = Math.round((1080 - 1080 * SCALE) / 2);

const PAGE_SIZE = 8; // 한 화면 메뉴 수 (4 x 2)
const TABS_PER_VIEW = 5; // 분류 칸 한 줄에 5개
const MAX_TAB_GROUP = Math.ceil(CATEGORIES.length / TABS_PER_VIEW) - 1;
const IDLE_LIMIT_MS = 120 * 1000; // 아무 입력 없으면 동명카츠 홈으로
const APPROVE_MS = 1500; // 결제 승인 흉내 시간
const RECEIPT_HOME_MS = 4000; // 영수증 출력 뒤 홈으로
const TOAST_MS = 1600;

const won = (n) => `${n.toLocaleString('ko-KR')}원`;
const oneLine = (s) => s.replace('\n', ' ');
const lastPageOf = (catIndex) => Math.max(0, Math.ceil(CATEGORIES[catIndex].items.length / PAGE_SIZE) - 1);

function nextOrderNo() {
  let no = 313;
  try {
    no = Number(window.localStorage.getItem('kiosk_order_no') || 312) + 1;
    if (no > 999) no = 1;
    window.localStorage.setItem('kiosk_order_no', String(no));
  } catch {
    // 저장소를 못 쓰는 환경이면 기본값
  }
  return no;
}

/** 이미지가 없거나 못 받으면 자리표시 상자로 바꾼다 */
function DmImg({ name, label, kind = 'text' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [name]);
  if (failed) {
    if (kind === 'poster') {
      return (
        <div className="dm-placeholder dm-placeholder--poster">
          <div className="p1">더 바삭하고, 더 특별한</div>
          <div className="p2">동명카츠볼</div>
          <div className="p3">NEW</div>
        </div>
      );
    }
    return <div className={`dm-placeholder${kind === 'emoji' ? ' dm-placeholder--emoji' : ''}`}>{label}</div>;
  }
  return <img src={dmImage(name)} alt={label} draggable={false} onError={() => setFailed(true)} />;
}

export default function DongmyeongKiosk({ screen }) {
  const [page, setPage] = useState('home'); // 'home' | 'order'
  const [orderType, setOrderType] = useState('매장');
  const [catIndex, setCatIndex] = useState(0);
  const [menuPage, setMenuPage] = useState(0);
  const [tabGroup, setTabGroup] = useState(0);
  const [cart, setCart] = useState([]); // { key, item, options:[], qty, unitPrice }
  const [modal, setModal] = useState(null); // 'detail' | 'card' | 'easySelect' | 'easyScan' | 'complete'
  const [detail, setDetail] = useState(null); // { item, qty, checked:Set }
  const [easyMethod, setEasyMethod] = useState(null);
  const [loading, setLoading] = useState(false);
  const [lastOrder, setLastOrder] = useState(null);
  const [receipt, setReceipt] = useState(false);
  const [toast, setToast] = useState('');
  const cartListRef = useRef(null);
  const timers = useRef({});

  const later = (name, fn, ms) => {
    window.clearTimeout(timers.current[name]);
    timers.current[name] = window.setTimeout(fn, ms);
  };

  // 왜: 다음 화면이 늦게 뜨면 어르신이 또 누른다. 들어올 때 그림을 미리 받아 둔다
  useEffect(() => {
    DM_IMAGES.forEach((name) => {
      const img = new Image();
      img.src = dmImage(name);
    });
    const all = timers.current;
    return () => Object.values(all).forEach((t) => window.clearTimeout(t));
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    later('toast', () => setToast(''), TOAST_MS);
  };

  const closeAll = () => {
    setModal(null);
    setLoading(false);
  };

  const goHome = () => {
    window.clearTimeout(timers.current.receipt);
    window.clearTimeout(timers.current.approve);
    closeAll();
    setCart([]);
    setCatIndex(0);
    setMenuPage(0);
    setTabGroup(0);
    setReceipt(false);
    setPage('home');
  };

  // 무입력 120초 → 동명카츠 홈으로 (주문 화면에서만)
  const goHomeRef = useRef(goHome);
  goHomeRef.current = goHome;
  const resetIdle = () => {
    later('idle', () => goHomeRef.current(), IDLE_LIMIT_MS);
  };
  useEffect(() => {
    if (page !== 'order') {
      window.clearTimeout(timers.current.idle);
      return;
    }
    resetIdle();
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectCategory = (i) => {
    setCatIndex(i);
    setMenuPage(0);
    setTabGroup(Math.floor(i / TABS_PER_VIEW));
  };

  const startOrder = (type) => {
    setOrderType(type);
    selectCategory(0);
    setPage('order');
  };

  // ---------- 상세 (옵션 → 주문 담기) ----------
  const openDetail = (item) => {
    setDetail({ item, qty: 1, checked: new Set() });
    setModal('detail');
  };
  const group = detail ? OPTION_GROUPS[detail.item.options] : null;
  const selectedOptions = () => (group ? group.list.filter((o) => detail.checked.has(o.id)) : []);
  const detailUnit = detail ? detail.item.price + selectedOptions().reduce((s, o) => s + o.price, 0) : 0;

  const toggleOption = (id) => {
    setDetail((d) => {
      const checked = new Set(d.checked);
      if (checked.has(id)) checked.delete(id);
      else checked.add(id);
      return { ...d, checked };
    });
  };
  const changeDetailQty = (n) => setDetail((d) => ({ ...d, qty: Math.max(1, Math.min(99, d.qty + n)) }));

  const addToCart = () => {
    const { item, qty } = detail;
    const options = selectedOptions();
    const key = `${item.id}|${options.map((o) => o.id).join(',')}`;
    setCart((prev) => {
      const exist = prev.find((c) => c.key === key);
      if (exist) return prev.map((c) => (c.key === key ? { ...c, qty: c.qty + qty } : c));
      return [...prev, { key, item, options, qty, unitPrice: detailUnit }];
    });
    closeAll();
    showToast(`${oneLine(item.name)} 담았습니다`);
    // 담은 줄이 보이게 주문목록 맨 아래로
    window.setTimeout(() => {
      if (cartListRef.current) cartListRef.current.scrollTop = cartListRef.current.scrollHeight;
    }, 0);
  };

  // ---------- 장바구니 ----------
  const total = cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
  const changeCartQty = (key, action) => {
    setCart((prev) => prev
      .map((c) => {
        if (c.key !== key) return c;
        if (action === '+') return { ...c, qty: Math.min(99, c.qty + 1) };
        if (action === '-') return { ...c, qty: c.qty - 1 };
        return { ...c, qty: 0 };
      })
      .filter((c) => c.qty > 0));
  };
  const scrollCart = (dy) => {
    if (cartListRef.current) cartListRef.current.scrollTop += dy;
  };

  // ---------- 결제 ----------
  const requireCart = () => {
    if (cart.length === 0) {
      showToast('메뉴를 먼저 선택해 주세요');
      return false;
    }
    return true;
  };
  const openCardPay = () => {
    if (requireCart()) setModal('card');
  };
  const openEasyPay = () => {
    if (!requireCart()) return;
    setEasyMethod(null);
    setModal('easySelect');
  };

  // 실제 결제 단말기 대신 1.5초 뒤 승인되는 것으로 흉내 낸다
  const requestApproval = (method) => {
    setLoading(true);
    later('approve', () => {
      setLoading(false);
      setLastOrder({
        no: nextOrderNo(),
        method,
        type: orderType,
        items: cart.map((c) => ({ ...c })),
        total,
        time: new Date(),
      });
      setReceipt(false);
      setModal('complete');
    }, APPROVE_MS);
  };

  const printReceipt = () => {
    setReceipt(true);
    later('receipt', goHome, RECEIPT_HOME_MS);
  };

  // 바깥(어두운 곳)을 누르면 상세 팝업만 닫는다 — 결제 중엔 닫지 않음
  const onDim = () => {
    if (modal === 'detail') closeAll();
  };

  // 아래 띠 버튼은 우리 화면 연결표(flowRoutes)로 보낸다 → 클릭 로그도 같이 남는다
  const sendAction = (label) => {
    window.dispatchEvent(new CustomEvent('kiosk-action', { detail: { screen, label } }));
  };

  const items = CATEGORIES[catIndex].items;
  const pageItems = items.slice(menuPage * PAGE_SIZE, (menuPage + 1) * PAGE_SIZE);
  const lastPage = lastPageOf(catIndex);
  const tabStart = tabGroup * TABS_PER_VIEW;

  const closeBtn = <button type="button" className="dm-modal-close" onClick={closeAll}>✕</button>;

  return (
    <div className="edu-practice" data-kind="dongmyeong">
      <div
        className="edu-stage dm-kiosk"
        style={{ left: LEFT, transform: `scale(${SCALE})` }}
        onPointerDown={page === 'order' ? resetIdle : undefined}
      >
        {page === 'home' ? (
          <section className="dm-screen">
            <div className="dm-home-store">{STORE_NAME}</div>
            <div className="dm-home-poster">
              <DmImg name="home_poster" label="동명카츠볼 신메뉴" kind="poster" />
            </div>
            <button type="button" className="dm-btn-dinein" onClick={() => startOrder('매장')}>매장</button>
            <button type="button" className="dm-btn-takeout" onClick={() => startOrder('포장')}>포장</button>
          </section>
        ) : (
          <section className="dm-screen">
            <h1 className="dm-order-title">{STORE_NAME}</h1>
            <button type="button" className="dm-btn-home" onClick={goHome}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 12h3v9h5v-6h4v6h5v-9h3z" /></svg>
              HOME
            </button>

            {/* 분류 칸 */}
            <nav className="dm-category-bar">
              <button
                type="button"
                className="dm-cat-arrow dm-cat-arrow--prev"
                disabled={tabGroup === 0}
                onClick={() => setTabGroup((g) => Math.max(0, g - 1))}
              >
                &lt;
              </button>
              <div className="dm-cat-tabs">
                {Array.from({ length: TABS_PER_VIEW }, (_, k) => {
                  const i = tabStart + k;
                  const cat = CATEGORIES[i];
                  if (!cat) return <button key={`empty-${k}`} type="button" className="dm-cat-tab is-empty" aria-hidden="true" />;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`dm-cat-tab${i === catIndex ? ' is-active' : ''}`}
                      onClick={() => selectCategory(i)}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="dm-cat-arrow dm-cat-arrow--next"
                disabled={tabGroup === MAX_TAB_GROUP}
                onClick={() => setTabGroup((g) => Math.min(MAX_TAB_GROUP, g + 1))}
              >
                &gt;
              </button>
            </nav>

            {/* 메뉴 4 x 2 */}
            <div className="dm-menu-grid">
              {pageItems.map((item) => (
                <button key={item.id} type="button" className="dm-menu-card" onClick={() => openDetail(item)}>
                  <div className="dm-thumb"><DmImg name={item.img} label={item.name} /></div>
                  <div className="dm-name">{item.name}</div>
                  <div className="dm-price">
                    {item.originalPrice ? (
                      <>
                        <span className="now">{won(item.price)}</span>
                        <del>{won(item.originalPrice)}</del>
                      </>
                    ) : won(item.price)}
                  </div>
                </button>
              ))}
            </div>

            {/* 이전 / 다음 : 한 분류 메뉴가 8개를 넘을 때 그 분류 안에서만 넘긴다 */}
            <button
              type="button"
              className="dm-page-btn dm-page-btn--prev"
              disabled={menuPage === 0}
              onClick={() => setMenuPage((p) => Math.max(0, p - 1))}
            >
              <span className="arrow">&lt;</span><span>이전</span>
            </button>
            <span className="dm-page-indicator">{`${menuPage + 1} / ${lastPage + 1}`}</span>
            <button
              type="button"
              className="dm-page-btn dm-page-btn--next"
              disabled={menuPage === lastPage}
              onClick={() => setMenuPage((p) => Math.min(lastPage, p + 1))}
            >
              <span>다음</span><span className="arrow">&gt;</span>
            </button>

            {/* 주문목록 */}
            <div className="dm-cart">
              <div className="dm-cart-head">
                <strong>주문목록</strong>
                <span>{`(${orderType} 주문)`}</span>
              </div>
              <ul className="dm-cart-list" ref={cartListRef}>
                {cart.length === 0 ? <li className="dm-cart-empty">주문하실 메뉴를 선택하여 주세요.</li> : null}
                {cart.map((c) => (
                  <li key={c.key} className="dm-cart-item">
                    <div className="ci-name">
                      {oneLine(c.item.name)}
                      {c.options.length ? <small>{`+ ${c.options.map((o) => o.name).join(', ')}`}</small> : null}
                    </div>
                    <div className="ci-qty">
                      <button type="button" onClick={() => changeCartQty(c.key, '-')}>−</button>
                      <b>{c.qty}</b>
                      <button type="button" onClick={() => changeCartQty(c.key, '+')}>+</button>
                      <button type="button" className="ci-del" onClick={() => changeCartQty(c.key, 'x')}>✕</button>
                    </div>
                    <div className="ci-price">{won(c.unitPrice * c.qty)}</div>
                  </li>
                ))}
              </ul>
              <div className="dm-cart-scroll">
                <button type="button" className="up" onClick={() => scrollCart(-120)}>▲</button>
                <button type="button" className="down" onClick={() => scrollCart(120)}>▼</button>
              </div>
            </div>

            <div className="dm-checkout">
              <div className="dm-total"><span>금액</span><strong>{won(total)}</strong></div>
              <button type="button" className="dm-btn-card" onClick={openCardPay}>카드 결제</button>
              <button type="button" className="dm-btn-easy" onClick={openEasyPay}>간편 결제</button>
            </div>

            {modal ? <div className="dm-dim" onClick={onDim} aria-hidden="true" /> : null}

            {/* 주문 상세 */}
            {modal === 'detail' && detail ? (
              <div className="dm-modal">
                {closeBtn}
                <div className="dm-detail-top">
                  <div className="dm-detail-img"><DmImg name={detail.item.img} label={detail.item.name} /></div>
                  <div className="dm-detail-info">
                    <h2>{detail.item.name}</h2>
                    <p>{detail.item.desc || MENU_DESC[detail.item.img] || ''}</p>
                    <p className="dm-detail-price">{won(detailUnit * detail.qty)}</p>
                  </div>
                </div>
                {group ? (
                  <div className="dm-detail-options">
                    <h3>{group.title}</h3>
                    <ul>
                      {group.list.map((opt) => (
                        <li key={opt.id}>
                          <label>
                            <input type="checkbox" checked={detail.checked.has(opt.id)} onChange={() => toggleOption(opt.id)} />
                            <span>{opt.name}</span>
                            <span>{`+${won(opt.price)}`}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="dm-detail-qty">
                  <button type="button" onClick={() => changeDetailQty(-1)}>−</button>
                  <strong>{detail.qty}</strong>
                  <button type="button" onClick={() => changeDetailQty(1)}>+</button>
                </div>
                <button type="button" className="dm-modal-action" onClick={addToCart}>주문 담기</button>
              </div>
            ) : null}

            {/* 카드 결제 */}
            {modal === 'card' ? (
              <div className="dm-modal">
                {closeBtn}
                <h2 className="dm-modal-title is-center">카드를 넣어주세요.</h2>
                <p className="dm-modal-sub">기기 하단에 있는 카드리더기에 신용카드를 넣어주세요.</p>
                <p className="dm-modal-amount">{`결제 금액 ${won(total)}`}</p>
                <div className="dm-modal-illust"><DmImg name="card_reader" label="💳" kind="emoji" /></div>
                <button type="button" className="dm-modal-action" onClick={() => requestApproval('신용카드')}>승인 요청</button>
              </div>
            ) : null}

            {/* 간편 결제 1 (수단 고르기) */}
            {modal === 'easySelect' ? (
              <div className="dm-modal">
                {closeBtn}
                <h2 className="dm-modal-title">결제수단을 선택해주세요.</h2>
                <div className="dm-easy-methods">
                  {[
                    ['카카오페이', 'logo_kakaopay'],
                    ['네이버페이', 'logo_naverpay'],
                    ['페이코', 'logo_payco'],
                  ].map(([method, logo]) => (
                    <button
                      key={method}
                      type="button"
                      className={`dm-easy-method${easyMethod === method ? ' is-selected' : ''}`}
                      onClick={() => setEasyMethod(method)}
                    >
                      <img className="dm-logo-img" src={dmImage(logo)} alt={`${method} 로고`} draggable={false} />
                      <span>{method}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="dm-modal-action"
                  disabled={!easyMethod}
                  onClick={() => setModal('easyScan')}
                >
                  승인 요청
                </button>
              </div>
            ) : null}

            {/* 간편 결제 2 (바코드) */}
            {modal === 'easyScan' ? (
              <div className="dm-modal">
                {closeBtn}
                <h2 className="dm-modal-title">결제할 바코드를 아래 바코드 리더기에 스캔해주세요.</h2>
                <p className="dm-modal-amount is-small">{`${easyMethod} · 결제 금액 ${won(total)}`}</p>
                <div className="dm-modal-illust"><DmImg name="barcode_reader" label="📱" kind="emoji" /></div>
                <button type="button" className="dm-modal-action" onClick={() => requestApproval(easyMethod)}>승인 요청</button>
              </div>
            ) : null}

            {/* 결제 완료 */}
            {modal === 'complete' && lastOrder ? (
              <div className="dm-modal">
                <button type="button" className="dm-modal-close" onClick={goHome}>✕</button>
                <h2 className="dm-modal-title is-center is-underline">결제 완료</h2>
                <p className="dm-complete-msg">결제가 완료되었습니다.</p>
                <p className="dm-complete-no">{`주문번호 : ${lastOrder.no}번`}</p>
                <div className="dm-modal-illust is-printer"><DmImg name="receipt_printer" label="🧾" kind="emoji" /></div>
                {receipt ? (
                  <div className="dm-receipt">
                    <h4>{STORE_NAME}</h4>
                    <div className="row"><span>주문번호</span><span>{`${lastOrder.no}번 (${lastOrder.type})`}</span></div>
                    <div className="row"><span>일시</span><span>{lastOrder.time.toLocaleString('ko-KR')}</span></div>
                    <hr />
                    {lastOrder.items.map((c) => (
                      <div key={c.key}>
                        <div className="row"><span>{`${oneLine(c.item.name)} x${c.qty}`}</span><span>{won(c.unitPrice * c.qty)}</span></div>
                        {c.options.map((op) => (
                          <div key={op.id} className="row is-option"><span>{` + ${op.name}`}</span><span /></div>
                        ))}
                      </div>
                    ))}
                    <hr />
                    <div className="row"><b>합계</b><b>{won(lastOrder.total)}</b></div>
                    <div className="row"><span>결제수단</span><span>{lastOrder.method}</span></div>
                  </div>
                ) : null}
                <div className="dm-complete-buttons">
                  <button type="button" onClick={goHome}>영수증 미출력</button>
                  <button type="button" className="primary" disabled={receipt} onClick={printReceipt}>영수증 출력</button>
                </div>
              </div>
            ) : null}

            {loading ? (
              <div className="dm-loading"><div className="dm-spinner" /><p>결제 승인 중입니다...</p></div>
            ) : null}
          </section>
        )}

        <div className={`dm-toast${toast ? ' is-show' : ''}`} role="status">{toast}</div>
      </div>

      {/* 아래 띠 — 연습에서 나가는 길 */}
      <div className="edu-band">
        {/* 11/30 PM 확정 · 띠 시안 A: 가게 이름 대신 연습이라 고장 나지 않는다는 안심 문구(현장: 고장 날까 봐 안 누르심). 가게는 위 화면으로 보인다 */}
        <p className="edu-band-title">{'연습 화면이에요.\n편하게 눌러 보세요.'}</p>
        <button type="button" className="edu-band-btn edu-band-btn--ghost" onClick={goHome}>
          처음부터
        </button>
        <button type="button" className="edu-band-btn" onClick={() => sendAction('연습 끝내기')}>
          연습 끝내기
        </button>
      </div>
    </div>
  );
}
