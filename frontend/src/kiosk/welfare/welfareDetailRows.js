import { toKoreanDate } from '../../helpFormat';
import { deadlineLine, guideText } from '../detailText';
import { applyMethodText, targetText } from './applyText'; // 왜(11/12 PM 확정): 긴 링크 → 사이트 이름, 머리표·머리말 정리

function periodText(start, end) {
  const from = start ? toKoreanDate(start) : '';
  const to = end ? toKoreanDate(end) : '';
  if (from && to) return `${from} ~ ${to}`;
  return from || to;
}

// 왜(11/11): 날짜가 있으면 그 기간이 먼저다. 날짜가 없을 때만 서버가 준 기간 원문을 쓴다.
function applicationPeriod(item) {
  const ranged = periodText(item?.application_start, item?.application_end);
  if (ranged) return ranged;
  return guideText(item?.application_period_text);
}

// 왜(11/11): 기관·전화 중 받은 값만 잇는다. 글자는 자르지 않는다. 장소로 기관을 대신 넣지 않는다.
function inquiryText(item) {
  const parts = [item?.contact_org, item?.contact_phone].filter((value) => value && value !== 'not_stated');
  if (!parts.length) return guideText('');
  return parts.join(' · ');
}

// 복지 상세 6줄. 빈 값도 「안내 없음」으로 줄을 남긴다.
export function welfareDetailRows(item) {
  return [
    { label: '신청 기간', value: applicationPeriod(item) },
    { label: '어디', value: guideText(item?.contact_place) },
    { label: '대상', value: guideText(targetText(item?.target_summary)) }, // 「○ 지원대상 :」 머리말 뗌
    { label: '준비', value: guideText(item?.required_documents) },
    { label: '신청', value: guideText(applyMethodText(item?.how_to_apply)) }, // 온라인·방문 신청을 각각 한 항목으로
    { label: '문의', value: inquiryText(item) },
  ];
}

// 왜(11/11): 신청 마감일이 없으면 빨간 줄을 그리지 않는다. 있으면 공지와 같은 문장.
export function welfareDeadlineLine(item) {
  return deadlineLine(item?.application_end);
}
