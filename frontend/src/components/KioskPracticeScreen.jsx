import { useEffect, useRef, useState } from 'react';
import { EDU_KINDS, eduImage, isEduListScreen } from '../kiosk/edu/eduScreens';

// K-02 동명카츠 · K-03 메가커피 키오스크 연습 화면 (편의기능 > 키오스크 교육) — 11/25 동동 지시
// 왜: 교육용 화면은 우리 규칙을 따르지 않고 팀원 친구가 만든 Figma 그림을 그대로 보여 준다.
//     그림 위에 투명한 누름 칸을 올려, 실제 키오스크처럼 눌러 가며 주문·결제를 연습하게 한다.
//     아래 띠(우리 화면)에는 [처음부터] [연습 끝내기] 만 둔다 — 원본 그림을 가리지 않으려고 그림을 조금 줄였다.

const DESIGN_W = 1080;
const DESIGN_H = 1920;
const BAND_H = 160; // 아래 띠 높이
const SCALE = (DESIGN_H - BAND_H) / DESIGN_H; // 그림 축소 비율 (≈ 0.917)
const LEFT = Math.round((DESIGN_W - DESIGN_W * SCALE) / 2); // 가운데 맞춤 여백
const HINT_MS = 1800; // 「먼저 메뉴를 골라 주세요」 안내가 떠 있는 시간
const SWIPE_PX = 60; // 이만큼 밀면 51 ↔ 52(옵션 팝업 위아래)를 바꾼다

/** 전화번호 숫자판 결과를 010-0000-0000 모양으로 */
function phoneText(digits) {
  const a = digits.slice(0, 4);
  const b = digits.slice(4, 8);
  return `010-${a}${b ? `-${b}` : ''}`;
}

export default function KioskPracticeScreen({ kind, screen }) {
  const data = EDU_KINDS[kind];
  const [index, setIndex] = useState(data.start); // 지금 보이는 원본 화면 번호
  const [back, setBack] = useState(null); // 팝업을 닫으면 돌아갈 화면
  const [cart, setCart] = useState(false); // 장바구니에 담았는지
  const [checks, setChecks] = useState({}); // 동명카츠 소스 추가 ✓
  const [phone, setPhone] = useState(''); // 메가커피 스탬프 적립 번호(010 뒤 8자리)
  const [hint, setHint] = useState(false);
  const [flash, setFlash] = useState(null); // 방금 누른 칸 — 눌렸다는 표시를 잠깐 보여 준다
  const swipeRef = useRef({ y: null, swiped: false });

  // 왜: 다음 화면이 늦게 뜨면 어르신이 또 누른다. 들어올 때 그림을 한꺼번에 미리 받아 둔다
  useEffect(() => {
    for (let i = 0; i < data.count; i += 1) {
      const img = new Image();
      img.src = eduImage(kind, i);
    }
  }, [kind, data.count]);

  useEffect(() => {
    if (!hint) return undefined;
    const timer = window.setTimeout(() => setHint(false), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const resetAll = () => {
    setCart(false);
    setChecks({});
    setPhone('');
    setBack(null);
  };

  const press = (spot, i) => {
    // 왜: 손가락으로 민 동작(51↔52)이 끝날 때 손 밑의 칸이 같이 눌리지 않게 한다
    if (swipeRef.current.swiped) {
      swipeRef.current.swiped = false;
      return;
    }
    setFlash(i);
    window.setTimeout(() => setFlash(null), 200);

    if (spot.check) {
      setChecks((prev) => ({ ...prev, [spot.check]: !prev[spot.check] }));
      return;
    }
    if (spot.key) {
      setPhone((prev) => {
        if (spot.key === '←') return prev.slice(0, -1);
        if (spot.key === '010') return '';
        return prev.length >= 8 ? prev : prev + spot.key;
      });
      return;
    }
    if (spot.needCart && !cart) {
      setHint(true);
      return;
    }
    if (spot.cart === 'add') setCart(true);
    if (spot.cart === 'clear') resetAll();
    if (spot.to === undefined) return;

    // 'back' = 팝업을 열기 전 화면. 적어 둔 화면이 없으면 첫 목록 화면(1)
    const target = spot.to === 'back' ? (back ?? 1) : spot.to;
    if (spot.remember) setBack(index);
    if (target === 55) setPhone('');
    setIndex(target);
  };

  // 51 ↔ 52: 옵션 팝업을 위아래로 민 모습. 휠·손가락 밀기 모두 받는다
  const scrollTo = data.scroll?.[index];
  const onWheel = (e) => {
    if (scrollTo === undefined) return;
    if ((index === 51 && e.deltaY > 0) || (index === 52 && e.deltaY < 0)) setIndex(scrollTo);
  };
  const onPointerDown = (e) => {
    swipeRef.current = { y: e.clientY, swiped: false };
  };
  const onPointerUp = (e) => {
    const start = swipeRef.current.y;
    if (start == null || scrollTo === undefined) return;
    const dy = (e.clientY - start) / SCALE;
    if ((index === 51 && dy < -SWIPE_PX) || (index === 52 && dy > SWIPE_PX)) {
      swipeRef.current.swiped = true;
      setIndex(scrollTo);
    }
  };

  // 아래 띠 버튼은 우리 화면 연결표(flowRoutes)로 보낸다 → 클릭 로그도 같이 남는다
  const sendAction = (label) => {
    window.dispatchEvent(new CustomEvent('kiosk-action', { detail: { screen, label } }));
  };

  const spots = data.screens[index] || [];
  const showCart = cart && isEduListScreen(kind, index);

  return (
    <div className="edu-practice" data-kind={kind}>
      <div
        className="edu-stage"
        style={{ left: LEFT, transform: `scale(${SCALE})` }}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <img className="edu-shot" src={eduImage(kind, index)} alt={`${data.title} 키오스크 연습 화면`} draggable={false} />

        {/* 장바구니에 담은 뒤: 원본 그림의 빈 주문목록·0원 자리를 덮어 쓴다 */}
        {showCart && kind === 'dongmyeong' ? (
          <>
            <div className="edu-cover edu-dm-list">
              <span>{data.cart.name}</span>
              <span>{data.cart.qty}</span>
              <span>{data.cart.price}</span>
            </div>
            <div className="edu-cover edu-dm-sum">{data.cart.price}</div>
          </>
        ) : null}
        {showCart && kind === 'megacoffee' ? (
          <>
            <div className="edu-cover edu-mc-list">
              <span className="edu-mc-x">✕</span>
              <span className="edu-mc-name">{data.cart.name}</span>
              <span className="edu-mc-qty">{data.cart.qty}</span>
              <span className="edu-mc-price">{data.cart.price}</span>
            </div>
            <div className="edu-cover edu-mc-count">1개</div>
            <div className="edu-cover edu-mc-sum">{data.cart.price}</div>
          </>
        ) : null}

        {/* 동명카츠 소스 추가 ✓ (상세 팝업 10) */}
        {index === 10 && kind === 'dongmyeong'
          ? [922, 986, 1051, 1114, 1184].map((y, i) => (checks[`sauce${i}`]
            ? <span key={y} className="edu-check" style={{ top: y - 6 }}>✓</span>
            : null))
          : null}

        {/* 메가커피 스탬프 적립 번호 (55) */}
        {index === 55 && kind === 'megacoffee' ? (
          <div className="edu-cover edu-mc-phone">{phoneText(phone)}</div>
        ) : null}

        {spots.map((spot, i) => (
          <button
            // 왜: 화면이 바뀌면 칸도 새로 그린다(눌림 표시가 다음 화면에 남지 않게)
            key={`${index}-${i}`}
            type="button"
            className={`edu-spot${flash === i ? ' is-flash' : ''}`}
            style={{ left: spot.b[0], top: spot.b[1], width: spot.b[2], height: spot.b[3] }}
            aria-label={spot.label}
            onClick={() => press(spot, i)}
          />
        ))}

        {hint ? <div className="edu-hint" role="status">먼저 메뉴를 골라 주세요</div> : null}
      </div>

      {/* 아래 띠 — 연습에서 나가는 길 */}
      <div className="edu-band">
        <p className="edu-band-title">{data.title} 키오스크 연습 중</p>
        <button
          type="button"
          className="edu-band-btn edu-band-btn--ghost"
          onClick={() => {
            resetAll();
            setIndex(data.start);
          }}
        >
          처음부터
        </button>
        <button type="button" className="edu-band-btn" onClick={() => sendAction('연습 끝내기')}>
          연습 끝내기
        </button>
      </div>
    </div>
  );
}
