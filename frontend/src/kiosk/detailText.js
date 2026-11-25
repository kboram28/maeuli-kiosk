// 공지 상세·복지 상세가 같이 쓰는 글. 화면마다 따로 두면 빈 칸·마감 문구가 어긋난다.

// 왜(11/11): null·빈 글·not_stated 는 줄을 지우지 않고 「안내 없음」으로 보여 준다. 공지 fieldText 와 같은 규칙.
export function guideText(value) {
  if (!value || value === 'not_stated') return '안내 없음';
  return value;
}

function dateOnly(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function weekdayShort(isoDate) {
  const iso = dateOnly(isoDate);
  if (!iso) return '';
  return ['일', '월', '화', '수', '목', '금', '토'][new Date(`${iso}T00:00:00+09:00`).getDay()];
}

function toKoreanDate(isoDate) {
  if (!isoDate || isoDate === 'not_stated') return '';
  const iso = dateOnly(isoDate);
  if (!iso) return '';
  const [, month, date] = iso.split('-');
  return `${Number(month)}월 ${Number(date)}일`;
}

// 왜(11/11): 공지 상세 줄 순서. 문의는 여섯 번째. 빈 값은 guideText 가 「안내 없음」으로 채운다.
export function noticeDetailFields(fields = {}, when = '') {
  return [
    ['언제', when],
    ['어디', fields.event_place],
    ['대상', fields.target_conditions],
    ['준비', fields.preparation],
    ['신청', fields.how_to_apply],
    ['문의', fields.contact],
  ].map(([label, value]) => ({ label, value: guideText(value) }));
}

// 11/25 끝난 소식 띠 (Figma 07 S-05e1 3656:31532 · S-05e2 3656:31574, 동동 확정)
// 왜: 저장해 둔 공지를 나중에 다시 열면 이미 끝난 것인지 날짜만 보고 알기 어렵다.
//   내용은 그대로 보여 주고, 빨간 마감 줄 자리에 띠 하나로 끝났다는 것만 알린다.
// - 행사일(event_date)이 오늘보다 앞 → 'ended' 「이미 끝난 소식이에요 · 10월 5일에 열렸어요」(회색)
// - 행사는 남았거나 날짜가 없고, 신청 마감이 오늘보다 앞 → 'closed' 「신청이 끝났어요 · 마감 11월 20일 (목)」(살구색)
//   (마감 당일은 아직 신청할 수 있으니 끝난 것으로 보지 않는다)
// - 둘 다 아니면 null → 기존 빨간 마감 줄(deadlineLine) 그대로
// speech: 화면이 열릴 때 한 번 읽는 문장
export function noticeEndedBand({ deadline, eventDate } = {}, today = kstToday()) {
  const eventDay = dateOnly(eventDate);
  if (eventDay && eventDay < today) {
    return {
      kind: 'ended',
      text: `이미 끝난 소식이에요 · ${toKoreanDate(eventDay)}에 열렸어요`,
      speech: '이미 끝난 소식이에요.',
    };
  }
  const dueDay = dateOnly(deadline);
  if (dueDay && dueDay < today) {
    return {
      kind: 'closed',
      text: `신청이 끝났어요 · 마감 ${toKoreanDate(dueDay)} (${weekdayShort(dueDay)})`,
      speech: '신청이 끝난 소식이에요.',
    };
  }
  return null;
}

// 신청 마감이 날짜일 때만. 지난 마감은 남은 날을 붙이지 않는다.
// 왜(11/11): 복지 상세 빨간 줄도 공지와 같은 문장을 쓰려고 여기로 옮겼다. 복사하면 한쪽만 바뀐다.
export function deadlineLine(value) {
  const day = dateOnly(value);
  if (!day) return '';
  const when = `${toKoreanDate(day)} (${weekdayShort(day)})`;
  const left = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${kstToday()}T00:00:00Z`)) / 86400000);
  if (left < 0) return `신청 마감 ${when}`;
  if (left === 0) return `신청 마감 ${when} - 오늘 마감`;
  return `신청 마감 ${when} - ${left}일 남음`;
}
