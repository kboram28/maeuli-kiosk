import { describe, expect, it } from 'vitest';
import { applyMethodText, targetText } from './applyText';
import { welfareDetailRows as rawRows } from './welfareDetailRows';

// 화면 글은 「정부24」와 주소 사이를 줄 안 나뉘는 빈칸(NBSP)으로 잇는다 → 비교할 때는 일반 빈칸으로 바꿔 본다
const plain = (text) => (typeof text === 'string' ? text.replace(/\u00A0/g, ' ') : text);
const applyText = (raw) => plain(applyMethodText(raw));
const welfareDetailRows = (item) => rawRows(item).map((row) => ({ ...row, value: plain(row.value) }));

// PM 확정 2026-11-12 「W-02 온라인 신청 표기」 — 실제 원문(출산장려금 지원)으로 확인
const BIRTH_RAW = '○ 온라인 신청 \r\n - https://www.gov.kr/portal/onestopSvc/happyBirth\r\n\r\n○ 방문 신청\r\n - 주민센터 : 거주지 관할 읍면동 주민센터에 방문 신청';

describe('복지 상세 「신청」 줄 — 온라인 신청 표기', () => {
  it('긴 링크는 「정부24 (www.gov.kr)」, 온라인·방문은 각각 한 항목', () => {
    expect(applyText(BIRTH_RAW)).toBe(
      '온라인 신청 - 정부24 (www.gov.kr)\n방문 신청 - 거주지 관할 읍면동 주민센터에 방문 신청',
    );
  });

  it('사이트 이름과 주소 사이는 줄이 안 나뉘는 빈칸', () => {
    expect(applyMethodText(BIRTH_RAW)).toContain('정부24\u00A0(www.gov.kr)');
  });

  it('긴 주소 글자(portal·https)가 화면 글에 남지 않는다', () => {
    const text = applyText(BIRTH_RAW);
    expect(text).not.toMatch(/https?:|portal|happyBirth|○/);
  });

  it('「온라인 신청 : 정부24」처럼 이름만 있으면 짧은 주소를 붙인다', () => {
    expect(applyText('온라인 신청 : 정부24')).toBe('온라인 신청 - 정부24 (www.gov.kr)');
  });

  it('이미 괄호 설명이 있으면 그대로 둔다', () => {
    expect(applyText('온라인 신청 :정부24(공인인증서 신청)')).toBe('온라인 신청 - 정부24(공인인증서 신청)');
  });

  it('모르는 사이트는 이름을 지어내지 않고 짧은 주소만', () => {
    expect(applyText('○ 온라인 신청\n - https://www.example.or.kr/apply/form?id=3')).toBe('온라인 신청 - www.example.or.kr');
  });

  it('종류 머리줄이 없는 원문은 머리표만 떼고 그대로', () => {
    expect(applyText('소재지 내 행정복지센터 방문 신청')).toBe('소재지 내 행정복지센터 방문 신청');
    expect(applyText('○ 방문 신청 - 해당 사업장소재지(농지소재지) 읍면행정복지센터'))
      .toBe('방문 신청 - 해당 사업장소재지(농지소재지) 읍면행정복지센터');
  });

  it('빈 값은 그대로 → 화면은 「안내 없음」', () => {
    expect(applyMethodText(null)).toBe(null);
    expect(applyMethodText('not_stated')).toBe('not_stated');
    const row = welfareDetailRows({ how_to_apply: 'not_stated' }).find((line) => line.label === '신청');
    expect(row.value).toBe('안내 없음');
  });
});

describe('복지 상세 「신청」 줄 — 쌍점 정리 (11/12 동동)', () => {
  it('「주민센터 :」·「기타 :」 같은 분류 머리말은 뗀다', () => {
    expect(applyText('○ 방문 신청\n - 주민센터 : 해당 과 및 읍면 문의 및 해당 읍면 방문하여 신청접수'))
      .toBe('방문 신청 - 해당 과 및 읍면 문의 및 해당 읍면 방문하여 신청접수');
    expect(applyText('○ 방문 신청\n - 기타 : 해당 농협 등')).toBe('방문 신청 - 해당 농협 등');
    expect(applyText('신청방법 : 읍,면사무소 방문 신청')).toBe('읍,면사무소 방문 신청');
  });

  it('뜻이 있는 이름(주소·지급방법)은 남기고 쌍점만 「 - 」로', () => {
    expect(applyText('주소 : 영암군청 3층\n지급방법 : 신청계좌 송금'))
      .toBe('주소 - 영암군청 3층\n지급방법 - 신청계좌 송금');
  });

  it('시간 09:00 쌍점은 그대로', () => {
    expect(applyText('평일(월~금) 09:00~18:00에 방문 신청')).toBe('평일(월~금) 09:00~18:00에 방문 신청');
  });

  it('한 줄에 몰린 원문은 ○·「  - 」·번호 앞에서 줄을 나눈다', () => {
    expect(applyText('지원내용 : 통장 지원    - 저축기간 : 36개월 ○ 접 수 처 : 읍면사무소'))
      .toBe('지원내용 - 통장 지원\n저축기간 - 36개월\n접수처 - 읍면사무소');
    expect(applyText('1) 신청방법 : 센터 신청  2) 지급방법')).toBe('1) 신청방법 - 센터 신청\n2) 지급방법');
  });

  it('긴 링크의 https: 쌍점은 사이트 이름으로 바뀌어 남지 않는다', () => {
    expect(applyText(BIRTH_RAW)).not.toMatch(/[:：]/);
  });
});

describe('복지 상세 「대상」 줄 — 머리말 떼기', () => {
  it('「○ 지원대상 :」을 뗀다', () => {
    expect(targetText('○ 지원대상 : 신생아의 출생일 또는 입양일 기준')).toBe('신생아의 출생일 또는 입양일 기준');
  });

  it('W-02 줄에 다듬은 글이 들어간다', () => {
    const rows = welfareDetailRows({ how_to_apply: BIRTH_RAW, target_summary: '○ 지원대상 : 영암군 가구' });
    expect(rows.find((line) => line.label === '신청').value).toMatch(/^온라인 신청 - 정부24 \(www\.gov\.kr\)\n방문 신청 - /);
    expect(rows.find((line) => line.label === '대상').value).toBe('영암군 가구');
  });
});
