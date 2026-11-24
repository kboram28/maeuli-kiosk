// /api/ai/chat 에 싣는 「지금 화면」 시험 — 화면 코드와 대상 ID 를 맞게 고르는지 본다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// node 환경이라 sessionStorage 만 흉내 낸다
vi.hoisted(() => {
  const store = new Map();
  const target = new EventTarget(); // 화면 이동 모듈이 불러올 때 이벤트를 건다
  globalThis.window = {
    location: { href: 'http://kiosk.test/?screen=C-06', search: '?screen=C-06', pathname: '/', hash: '' },
    history: { pushState: () => {}, replaceState: () => {} },
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
    dispatchEvent: (event) => target.dispatchEvent(event),
    sessionStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      clear: () => store.clear(),
    },
  };
});

import { HELP_ID_KEY, NOTICE_ID_KEY, NOTICE_VERSION_KEY, WELFARE_ID_KEY } from '../../kioskSession';
import { clearDetailPages, clearVisibleList, currentScreenContext, setDetailPages, setVisibleList } from './screenContext';

const emptyList = { visibleIds: null, page: null, pageCount: null };

describe('AI 에 보내는 지금 화면', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem(NOTICE_ID_KEY, 'n-17');
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, '3');
    window.sessionStorage.setItem(WELFARE_ID_KEY, 'w-5');
    clearVisibleList('C-06');
    clearVisibleList('C-07');
    clearVisibleList('W-01');
    clearVisibleList('W-03');
    clearDetailPages('W-02');
  });

  // 11/16 FE-F09 A안 — W-03 도 지금 쪽 항목을 보낸다
  it('복지 검색 결과(W-03)는 지금 쪽 programId·쪽 번호(0부터)를 위→아래 순서로 보낸다', () => {
    setVisibleList({ screen: 'W-03', ids: ['p-4', 'p-5', 'p-6'], page: 1, pageCount: 2 });
    expect(currentScreenContext('W-03')).toEqual({
      screen: 'W-03', focusRecordId: null, focusVersionNo: null,
      visibleIds: ['p-4', 'p-5', 'p-6'], page: 1, pageCount: 2,
    });
  });

  it('W-03 에 등록한 쪽 항목은 W-01 요청에 싣지 않는다', () => {
    setVisibleList({ screen: 'W-03', ids: ['p-4'], page: 1, pageCount: 2 });
    expect(currentScreenContext('W-01')).toEqual({ screen: 'W-01', focusRecordId: null, focusVersionNo: null, ...emptyList });
  });

  it('목록 화면(C-06·C-07)은 화면 코드만 보낸다 — 남아 있던 공지 ID 는 싣지 않는다', () => {
    expect(currentScreenContext('C-06')).toEqual({ screen: 'C-06', focusRecordId: null, focusVersionNo: null, ...emptyList });
    expect(currentScreenContext('C-07')).toEqual({ screen: 'C-07', focusRecordId: null, focusVersionNo: null, ...emptyList });
  });

  it('주소에 있는 화면을 기본으로 읽는다', () => {
    expect(currentScreenContext().screen).toBe('C-06');
  });

  it('공지 상세(C-02~C-05)는 공지 ID·버전을 같이 보낸다', () => {
    for (const screen of ['C-02', 'C-03', 'C-04', 'C-05']) {
      expect(currentScreenContext(screen)).toEqual({ screen, focusRecordId: 'n-17', focusVersionNo: 3, ...emptyList });
    }
  });

  it('버전이 숫자가 아니면 버전은 빼고 ID 만 보낸다', () => {
    window.sessionStorage.setItem(NOTICE_VERSION_KEY, 'abc');
    expect(currentScreenContext('C-02')).toEqual({ screen: 'C-02', focusRecordId: 'n-17', focusVersionNo: null, ...emptyList });
  });

  it('복지 상세(W-02)는 사업 ID 를 보낸다', () => {
    expect(currentScreenContext('W-02')).toEqual({ screen: 'W-02', focusRecordId: 'w-5', focusVersionNo: null, ...emptyList });
  });

  // 11/24 E-08 버튼 진입 재질문 — 품앗이 상세·지원 확인은 모집 글 ID 를 보낸다
  it('품앗이 상세(E-07)·지원 확인(E-08)은 모집 글 ID(help_request_id)를 보낸다', () => {
    window.sessionStorage.setItem(HELP_ID_KEY, 'HR006');
    for (const screen of ['E-07', 'E-08']) {
      expect(currentScreenContext(screen)).toEqual({ screen, focusRecordId: 'HR006', focusVersionNo: null, ...emptyList });
    }
  });

  it('E-07·E-08 이어도 모집 글 ID 가 없으면 화면 코드만', () => {
    expect(currentScreenContext('E-08')).toEqual({ screen: 'E-08', focusRecordId: null, focusVersionNo: null, ...emptyList });
  });

  it('모집 글 ID 는 품앗이 목록(E-06)·다른 화면에는 싣지 않는다', () => {
    window.sessionStorage.setItem(HELP_ID_KEY, 'HR006');
    expect(currentScreenContext('E-06').focusRecordId).toBe(null);
    expect(currentScreenContext('E-09').focusRecordId).toBe(null);
    expect(currentScreenContext('C-06').focusRecordId).toBe(null);
  });

  it('다른 화면(품앗이·공동구매)은 화면 코드만', () => {
    expect(currentScreenContext('E-02')).toEqual({ screen: 'E-02', focusRecordId: null, focusVersionNo: null, ...emptyList });
    expect(currentScreenContext('D-06').focusRecordId).toBe(null);
  });

  it('C-06 에 이번 쪽 항목을 등록하면 visibleIds·page·pageCount 를 보낸다', () => {
    setVisibleList({ screen: 'C-06', ids: ['n-9', 'n-2'], page: 2, pageCount: 5 });
    expect(currentScreenContext('C-06')).toEqual({
      screen: 'C-06', focusRecordId: null, focusVersionNo: null,
      visibleIds: ['n-9', 'n-2'], page: 2, pageCount: 5,
    });
  });

  it('등록은 C-06 인데 지금 화면이 다르면 목록을 보내지 않는다', () => {
    setVisibleList({ screen: 'C-06', ids: ['n-9'], page: 2, pageCount: 5 });
    for (const screen of ['C-07', 'C-01', 'C-02']) {
      const context = currentScreenContext(screen);
      expect(context.visibleIds).toBe(null);
      expect(context.page).toBe(null);
      expect(context.pageCount).toBe(null);
    }
  });

  it('다른 화면을 지워도 C-06 목록은 남고, C-06 을 지우면 빠진다', () => {
    setVisibleList({ screen: 'C-06', ids: ['n-9'], page: 0, pageCount: 2 }); // 왜(11/10): 1쪽은 page 0
    clearVisibleList('C-07');
    expect(currentScreenContext('C-06').visibleIds).toEqual(['n-9']);
    clearVisibleList('C-06');
    expect(currentScreenContext('C-06')).toMatchObject(emptyList);
  });

  it('이번 쪽 항목이 비어 있으면 목록 필드는 보내지 않는다', () => {
    setVisibleList({ screen: 'C-06', ids: [], page: 0, pageCount: 1 }); // 왜(11/10): 1쪽은 page 0
    expect(currentScreenContext('C-06')).toMatchObject(emptyList);
  });

  it('복지 상세는 항목 ID 없이 지금 쪽만 보낸다', () => {
    setDetailPages({ screen: 'W-02', page: 1, pageCount: 2 });
    expect(currentScreenContext('W-02')).toMatchObject({ page: 1, pageCount: 2, visibleIds: null });
  });

  it('다른 화면이거나 지운 뒤에는 복지 상세 쪽을 싣지 않는다', () => {
    setDetailPages({ screen: 'W-02', page: 1, pageCount: 2 });
    expect(currentScreenContext('W-01')).toMatchObject(emptyList);
    clearDetailPages('W-02');
    expect(currentScreenContext('W-02')).toMatchObject({ page: null, pageCount: null, visibleIds: null });
  });
});
