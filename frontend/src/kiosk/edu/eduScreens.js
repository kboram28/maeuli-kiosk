// 키오스크 교육(편의기능) — 연습 화면 연결표.  11/25 동동 지시
// 왜: 팀원 친구가 만든 Figma 두 개(동명카츠·메가커피)는 화면 그림만 있고 프로토타입 연결이 없다.
//     그래서 화면 그림(1080×1920)을 그대로 쓰고, 버튼 자리에 투명한 누름 칸(hotspot)을 올려 이어 준다.
// 좌표는 모두 Figma 화면 1080×1920 기준 [x, y, 너비, 높이]. Figma에서 버튼 자리를 읽어 왔다.
// 이 파일은 우리 키오스크 규칙(스크롤 금지·큰 글씨 등)을 따르지 않는다 — 교육용 화면은 원본 그대로 두기로 함(11/25).
//
// 누름 칸 하나 = { b: [x, y, w, h], to, remember, cart, needCart, check, key, label }
//   to        : 갈 화면 번호. 'back' 이면 팝업을 열기 전 화면으로 돌아간다
//   remember  : true 면 지금 화면을 「돌아갈 화면」으로 적어 두고 간다(상품 팝업·결제 팝업을 열 때)
//   cart      : 'add' 면 장바구니에 담긴 것으로, 'clear' 면 비운 것으로 바꾼다
//   needCart  : true 면 장바구니가 비었을 때 가지 않고 「먼저 메뉴를 골라 주세요」 안내만 띄운다
//   key       : 전화번호 숫자판 글쇠(메가커피 스탬프 적립)
//   label     : 로그에 남길 버튼 이름

/** 화면 그림 주소. public/kiosk-edu 아래에 있다 */
export function eduImage(kind, index) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}kiosk-edu/${kind}/${String(index).padStart(2, '0')}.webp`;
}

// 동명카츠(K-02)는 11/27부터 그림 방식이 아니라 실제 동작 화면(components/DongmyeongKiosk.jsx)으로 바뀌어 여기서 뺐다.

// ───────────────────────── 메가커피 (Figma 메가커피 키오스크 · 60장) ─────────────────────────
// 0 시작 대기 · 1~49 메뉴 목록(대분류 8 × 소분류 × 쪽) · 50 주문 상세 · 51·52 음료 옵션(52는 아래로 내린 모습)
// 53 주문 세부내역 · 54 결제수단 · 55 스탬프 적립 · 56 CJ ONE 적립 · 57 카드 결제 · 58 주문 초기화 · 59 주문 완료
// 원본에 화면이 없는 소분류(커피·콜드브루, 상품·MGC 굿즈·홈카페)는 눌러도 그대로 둔다.
const MC_LIST = {"1": {"main": 0, "sub": 0, "prev": null, "next": 2, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "2": {"main": 0, "sub": 0, "prev": 1, "next": 3, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "3": {"main": 0, "sub": 0, "prev": 2, "next": null, "cells": [0, 1]}, "4": {"main": 0, "sub": 1, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "5": {"main": 0, "sub": 2, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6]}, "6": {"main": 0, "sub": 3, "prev": null, "next": null, "cells": [0, 1, 2, 3]}, "7": {"main": 0, "sub": 4, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6]}, "8": {"main": 1, "sub": 0, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "9": {"main": 1, "sub": 1, "prev": null, "next": 10, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "10": {"main": 1, "sub": 1, "prev": 9, "next": null, "cells": [0, 1, 2, 3]}, "11": {"main": 1, "sub": 2, "prev": null, "next": 12, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "12": {"main": 1, "sub": 2, "prev": 11, "next": null, "cells": [0, 1, 2, 3]}, "13": {"main": 1, "sub": 3, "prev": null, "next": 14, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "14": {"main": 1, "sub": 3, "prev": 13, "next": 15, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "15": {"main": 1, "sub": 3, "prev": 14, "next": 16, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "16": {"main": 1, "sub": 3, "prev": 15, "next": 17, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "17": {"main": 1, "sub": 3, "prev": 16, "next": null, "cells": [0, 1, 2, 3, 4]}, "18": {"main": 1, "sub": 4, "prev": null, "next": 19, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "19": {"main": 1, "sub": 4, "prev": 18, "next": null, "cells": [0, 1, 2]}, "20": {"main": 2, "sub": 0, "prev": null, "next": 21, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "21": {"main": 2, "sub": 0, "prev": 20, "next": 22, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "22": {"main": 2, "sub": 0, "prev": 21, "next": null, "cells": [0, 1]}, "23": {"main": 2, "sub": 1, "prev": null, "next": 24, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "24": {"main": 2, "sub": 1, "prev": 23, "next": 25, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "25": {"main": 2, "sub": 1, "prev": 24, "next": null, "cells": [0, 1, 2]}, "26": {"main": 3, "sub": 0, "prev": null, "next": 27, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "27": {"main": 3, "sub": 0, "prev": 26, "next": null, "cells": [0, 1, 2, 3, 4]}, "28": {"main": 3, "sub": 1, "prev": null, "next": 29, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "29": {"main": 3, "sub": 1, "prev": 28, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "30": {"main": 3, "sub": 2, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4]}, "31": {"main": 4, "sub": 0, "prev": null, "next": 32, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "32": {"main": 4, "sub": 0, "prev": 31, "next": null, "cells": [0]}, "33": {"main": 4, "sub": 1, "prev": null, "next": 34, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "34": {"main": 4, "sub": 1, "prev": 33, "next": null, "cells": [0, 1]}, "35": {"main": 4, "sub": 2, "prev": null, "next": 36, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "36": {"main": 4, "sub": 2, "prev": 35, "next": null, "cells": [0, 1, 2]}, "37": {"main": 4, "sub": 3, "prev": null, "next": 38, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "38": {"main": 4, "sub": 3, "prev": 37, "next": 39, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "39": {"main": 4, "sub": 3, "prev": 38, "next": null, "cells": [0, 1, 2, 3, 4, 5]}, "40": {"main": 5, "sub": 0, "prev": null, "next": 41, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "41": {"main": 5, "sub": 0, "prev": 40, "next": 42, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "42": {"main": 5, "sub": 0, "prev": 41, "next": null, "cells": [0, 1, 2, 3]}, "43": {"main": 5, "sub": 1, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "44": {"main": 6, "sub": 0, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6]}, "45": {"main": 6, "sub": 1, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "46": {"main": 6, "sub": 2, "prev": null, "next": null, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "47": {"main": 6, "sub": 3, "prev": null, "next": null, "cells": [0, 1, 2]}, "48": {"main": 7, "sub": 0, "prev": null, "next": 49, "cells": [0, 1, 2, 3, 4, 5, 6, 7]}, "49": {"main": 7, "sub": 0, "prev": 48, "next": null, "cells": [0, 1, 2, 3, 4]}};
// 「대분류번호/소분류번호」 → 그 소분류의 첫 쪽 화면
const MC_FIRST = {"0/0": 1, "0/1": 4, "0/2": 5, "0/3": 6, "0/4": 7, "1/0": 8, "1/1": 9, "1/2": 11, "1/3": 13, "1/4": 18, "2/0": 20, "2/1": 23, "3/0": 26, "3/1": 28, "3/2": 30, "4/0": 31, "4/1": 33, "4/2": 35, "4/3": 37, "5/0": 40, "5/1": 43, "6/0": 44, "6/1": 45, "6/2": 46, "6/3": 47, "7/0": 48};
const MC_MAIN = ['신메뉴', '추천메뉴', '커피', '디카페인', '음료', '티', '푸드', '상품'];
const MC_SUBS = {"0": ["신메뉴", "붕괴: 스타레일", "샌드위치", "콜라보 굿즈", "ARIH"], "1": ["추천", "인기", "메가메뉴", "세트", "오늘의할인"], "2": ["에스프레소", "라떼", "콜드브루"], "3": ["에스프레소", "라떼", "콜드브루"], "4": ["에이드", "프라페", "스무디&주스", "논-커피 라떼"], "5": ["티플레저", "클래식"], "6": ["샌드위치", "디저트", "베이커리", "케이크"], "7": ["콜라보 굿즈", "MGC 굿즈", "홈카페 & 병음료"]};
// 소분류 칸 수에 따른 x 위치와 너비
const MC_SUB_BOX = {"5": [[24, 232, 440, 648, 856], 200], "3": [[24, 371, 717], 339], "4": [[24, 284, 544, 804], 252], "2": [[24, 544], 512]};

function mcListScreen(index) {
  const info = MC_LIST[index];
  const subs = MC_SUBS[info.main];
  const [subX, subW] = MC_SUB_BOX[subs.length];
  const spots = [
    { b: [16, 23, 178, 80], to: 0, cart: 'clear', label: '처음으로' },
    // 대분류 8칸
    ...Object.keys(MC_SUBS).map((m) => {
      const to = MC_FIRST[`${m}/0`];
      return { b: [24 + 130 * Number(m), 138, 122, 54], to, label: `대분류 ${MC_MAIN[m]}` };
    }),
    // 소분류 — 원본 화면이 없는 칸은 빼서 눌러도 아무 일 없게 한다
    ...subs.map((name, i) => ({ b: [subX[i], 216, subW, 46], to: MC_FIRST[`${info.main}/${i}`], label: `소분류 ${name}` }))
      .filter((spot) => spot.to !== undefined),
    // 상품 칸: 4칸 × 2줄. 누르면 음료 옵션 팝업(원본에 한 장뿐이라 어느 상품이든 같은 팝업)
    ...info.cells.map((cell) => ({ b: [16 + 266 * (cell % 4), cell < 4 ? 290 : 785, 250, 443], to: 51, remember: true, label: '상품 고르기' })),
    { b: [40, 1442, 188, 43], to: 50, remember: true, label: '장바구니 조회' },
    { b: [917, 1450, 110, 110], to: 58, remember: true, needCart: true, label: '전체 삭제' },
    { b: [726, 1738, 304, 158], to: 53, remember: true, needCart: true, label: '결제하기' },
  ];
  if (info.prev != null) spots.push({ b: [16, 1280, 162, 68], to: info.prev, label: '이전' });
  if (info.next != null) spots.push({ b: [902, 1280, 162, 68], to: info.next, label: '다음' });
  return spots;
}

const MC_OPTION = [
  { b: [938, 47, 104, 60], to: 'back', label: '닫기' },
  { b: [190, 1745, 340, 104], to: 'back', label: '취소' },
  { b: [550, 1745, 340, 104], to: 'back', cart: 'add', label: '주문담기' },
];

// 스탬프 적립 숫자판: 3줄 × 3칸 + [010] [0] [←]
const MC_KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '010', '0', '←'].map((key, i) => ({
  b: [192 + 232 * (i % 3), 542 + 164 * Math.floor(i / 3), 232, 164], key, label: '숫자판',
}));

export const MEGACOFFEE = {
  title: '메가커피',
  count: 60,
  start: 0,
  cart: { name: '(ICE) 할메가미숫커피', qty: '1개', price: '3,100원' },
  // 51 ↔ 52 는 같은 팝업을 위아래로 민 모습. 손가락으로 밀거나 휠을 굴리면 바뀐다
  scroll: { 51: 52, 52: 51 },
  screens: {
    0: [{ b: [0, 0, 1080, 1920], to: 1, label: '화면 누르기' }],
    ...Object.fromEntries(Object.keys(MC_LIST).map((i) => [i, mcListScreen(Number(i))])),
    50: [
      { b: [16, 23, 178, 80], to: 0, cart: 'clear', label: '처음으로' },
      { b: [44, 1748, 340, 118], to: 'back', label: '메뉴로 돌아가기' },
      { b: [404, 1748, 632, 118], to: 53, needCart: true, label: '결제하기' },
    ],
    51: MC_OPTION,
    52: MC_OPTION,
    53: [
      { b: [944, 146, 66, 66], to: 'back', label: '닫기' },
      { b: [80, 1562, 190, 200], to: 'back', label: '뒤로' },
      { b: [279, 1562, 360, 200], to: 54, label: '먹고가기' },
      { b: [656, 1562, 360, 200], to: 54, label: '포장하기' },
    ],
    54: [
      { b: [942, 247, 66, 66], to: 'back', label: '닫기' },
      // STEP 2 결제수단 칸들(카드결제~현대M포인트). 어느 것을 눌러도 다음으로
      { b: [66, 760, 948, 680], to: 55, label: '결제수단 고르기' },
    ],
    55: [
      { b: [830, 255, 55, 55], to: 56, label: '닫기' },
      ...MC_KEYPAD,
      { b: [210, 1248, 660, 111], to: 56, label: '적립' },
    ],
    56: [
      { b: [319, 1105, 213, 96], to: 57, label: '예' },
      { b: [548, 1105, 213, 96], to: 57, label: '아니오' },
    ],
    57: [
      { b: [882, 278, 62, 62], to: 'back', label: '닫기' },
      { b: [134, 705, 252, 95], to: 'back', label: '취소' },
      { b: [402, 705, 544, 95], to: 59, label: '승인 요청' },
      { b: [134, 960, 812, 520], to: 59, label: '카드 대기' },
    ],
    58: [
      { b: [878, 456, 60, 60], to: 'back', label: '닫기' },
      { b: [195, 986, 334, 138], to: 'back', label: '취소' },
      { b: [551, 986, 334, 138], to: 0, cart: 'clear', label: '초기화' },
    ],
    59: [
      { b: [878, 456, 60, 60], to: 0, cart: 'clear', label: '닫기' },
      { b: [316, 986, 448, 138], to: 0, cart: 'clear', label: '확인' },
    ],
  },
};

/** 장바구니 줄을 덮어 그리는 화면인지 — 목록 화면에서만 */
export function isEduListScreen(kind, index) {
  // 11/27: 동명카츠는 DongmyeongKiosk.jsx 로 옮겨 메가커피만 남았다
  return kind === 'megacoffee' && Boolean(MC_LIST[index]);
}

export const EDU_KINDS = { megacoffee: MEGACOFFEE };
