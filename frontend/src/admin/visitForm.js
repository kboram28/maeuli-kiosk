// src/admin/visitForm.js
// ─────────────────────────────────────────────────────────────────────────────
// 마트 방문 일정 만들기·고치기·취소 — 화면과 떼어 낸 계산 (테스트하기 쉽게)
//   Figma 관리자 대시보드 [G4화면] MB-05 만들기 · MB-05b 막힘 · MB-06 고치기 (11/10 손질안)
//   서버 app/api/market_admin.py
//     POST  /api/admin/market/visits          { mart_id, mart_name, village_ids[], visit_date,
//                                               arrival_time_text, pickup_place, order_deadline_at? }
//     PATCH /api/admin/market/visits/{id}     { arrival_time_text?, pickup_place?, order_deadline_at?,
//                                               visit_status?: 'CANCELLED', cancel_reason? }
//
// ★ 서버는 POST 한 번에 받는 곳·시간을 하나만 받는다 → 마을마다 받는 곳이 다르면 마을마다 한 번씩 보낸다.
// ★ order_deadline_at 을 비워 보내면 서버가 「방문 2일 전 18시」로 채운다(BE 261109). 직접 정할 때만 보낸다.
// ★ 마감 시각은 꼭 +09:00 을 붙인다. 안 붙이면 서버가 UTC 로 읽어 9시간 늦어진다.
// ─────────────────────────────────────────────────────────────────────────────

/** 받는 곳 최대 글자 수 (BE 와 100자로 맞춤 · 11/09) */
export const PLACE_MAX = 100;
/** 시간 칸 권장 글자 수 — 넘어도 막지 않고 노란 안내만 */
export const TIME_SOFT = 12;
/** 키오스크 신청내역 둘째 줄(37px)에 한 줄로 들어가는 대략의 글자 수 (받는 곳 · 시간) */
export const KIOSK_LINE_SOFT = 21;
/** 취소 이유 최대 글자 수 (화면에서만 자름 — 서버 제한 없음) */
export const REASON_MAX = 100;

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' → 그날의 요일 번호(0=일). 날짜만 계산하므로 UTC 로 고정해 시간대 영향을 없앤다 */
function weekdayOf(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 'YYYY-MM-DD' 에 n 일 더하기 → 'YYYY-MM-DD' */
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 올바른 'YYYY-MM-DD' 인지 */
export const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));

/** '2026-11-17' → '화요일' (방문일 칸 오른쪽 글자) */
export const weekdayText = (ymd) => (isYmd(ymd) ? `${WEEKDAYS[weekdayOf(ymd)]}요일` : '');

/** '2026-11-17' → '11월 17일 화요일' (키오스크 미리보기 큰 글씨) */
export function kioskDateText(ymd) {
  if (!isYmd(ymd)) return '';
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}월 ${d}일 ${weekdayText(ymd)}`;
}

/** 서울 시각 문자열 만들기: ('2026-11-15', '18:00') → '2026-11-15T18:00:00+09:00' */
export const seoulIso = (ymd, hm = '18:00') => `${ymd}T${hm}:00+09:00`;

/** 자동 마감 = 방문 2일 전 18:00 (서버 default_order_deadline 과 같은 규칙) */
export const autoDeadline = (visitDate) => (isYmd(visitDate) ? seoulIso(addDays(visitDate, -2), '18:00') : null);

/** ISO 시각 → '11/15(일) 18:00' (서울 기준). 값이 없거나 이상하면 '' */
export function deadlineText(iso) {
  if (!iso) return '';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  const k = new Date(t.getTime() + 9 * 3600e3);   // 서울 = UTC+9 (서머타임 없음)
  return `${pad(k.getUTCMonth() + 1)}/${pad(k.getUTCDate())}(${WEEKDAYS[k.getUTCDay()]}) ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
}

/** ISO 시각 → { date:'YYYY-MM-DD', time:'HH:MM' } (서울 기준) — 고치기 화면 「직접 정하기」 칸 처음 값 */
export function splitSeoul(iso) {
  const t = new Date(iso ?? '');
  if (Number.isNaN(t.getTime())) return { date: '', time: '18:00' };
  const k = new Date(t.getTime() + 9 * 3600e3);
  return { date: `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`,
    time: `${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}` };
}

/** 이 시각이 지금보다 앞인지(이미 지났는지) */
export const isPast = (iso, now = new Date()) => {
  const t = new Date(iso ?? '');
  return !Number.isNaN(t.getTime()) && t.getTime() <= now.getTime();
};

/** 글자 수 — 한글·영문 모두 1자 (이모지 같은 2칸 글자도 1자로) */
export const charCount = (s) => [...String(s ?? '')].length;

/** 받는 곳 · 시간을 키오스크와 같은 규칙으로 잇기 (요일로 시작하는 시간은 요일을 뗀다 — 키오스크 slotSubLine 과 같음) */
export function placeTimeLine(place, time) {
  const t = String(time ?? '').trim().replace(/^(다음\s*주\s*)?[월화수목금토일]요일\s*/, '');
  return [String(place ?? '').trim(), t].filter(Boolean).join(' · ');
}

/**
 * 키오스크 신청내역 맨 위 미리보기 (Figma MB-05 오른쪽 카드)
 *   → { title:'11월 17일 화요일 받아요', sub:'마을회관 앞 · 오전 10시쯤 · 돈은 받을 때 내요', long }
 *   long = 받는 곳·시간이 한 줄(약 21자)을 넘어 키오스크에서 잘릴 수 있음
 */
export function kioskPreview(visitDate, place, time) {
  const pt = placeTimeLine(place, time);
  return {
    title: visitDate ? `${kioskDateText(visitDate)} 받아요` : '방문일을 골라 주세요',
    sub: [pt, '돈은 받을 때 내요'].filter(Boolean).join(' · '),
    long: charCount(pt) > KIOSK_LINE_SOFT,
  };
}

/** 마감 고르기 결과 → 서버에 보낼 값. auto 면 null(서버가 채움), 직접이면 서울 시각 문자열 */
export function chosenDeadline(form) {
  if (form.deadlineMode !== 'manual') return null;
  if (!isYmd(form.deadlineDate) || !/^\d{2}:\d{2}$/.test(form.deadlineTime ?? '')) return '';
  return seoulIso(form.deadlineDate, form.deadlineTime);
}

/** 화면에 보일 마감 시각 (auto 면 계산값) */
export const effectiveDeadline = (form) =>
  (form.deadlineMode === 'manual' ? chosenDeadline(form) : autoDeadline(form.visitDate));

/** 받는 곳 칸 검사 → 빨간 글(막음) */
function placeError(place) {
  if (!String(place ?? '').trim()) return '받는 곳을 적어 주세요.';
  if (charCount(place) > PLACE_MAX) return `${PLACE_MAX}자까지 쓸 수 있어요 · 짧게 장소만 적어 주세요`;
  return null;
}

/** 시간 칸 검사 → 노란 안내(막지 않음) */
function timeWarn(time) {
  return charCount(String(time ?? '').trim()) > TIME_SOFT
    ? '조금 길어요 — 키오스크 한 줄을 넘을 수 있어요 · 예: 오후 2시부터' : null;
}

/** 마감 칸 검사 (만들기·고치기 공통) — 방문일보다 늦으면 안 되고, 지금보다 뒤여야 한다 */
function deadlineError(form, now) {
  const iso = effectiveDeadline(form);
  if (form.deadlineMode === 'manual' && !iso) return '마감 날짜와 시각을 넣어 주세요.';
  if (!iso) return null;   // 방문일이 아직 없으면 방문일 칸이 먼저 걸린다
  if (isPast(iso, now)) {
    return form.deadlineMode === 'manual'
      ? '마감은 지금보다 뒤로 넣어 주세요.'
      : '방문일을 늦추거나, [직접 정하기]로 지금보다 뒤 시각을 넣어 주세요.';
  }
  if (isYmd(form.visitDate) && new Date(iso).getTime() > new Date(seoulIso(form.visitDate, '00:00')).getTime()) {
    return '마감은 방문일 전으로 넣어 주세요.';
  }
  return null;
}

/**
 * 만들기 화면 검사 → { errors:{칸:문장}, warns:{칸:문장}, count }
 *   errors 가 하나라도 있으면 [방문 일정 만들기]가 꺼진다(MB-05b). 최종 판정은 서버가 다시 한다.
 * @param form { villageIds[], visitDate, places{vid:''}, times{vid:''}, deadlineMode, deadlineDate, deadlineTime }
 * @param today 'YYYY-MM-DD' (서울)
 */
export function checkCreate(form, { today, now = new Date(), sameDayVisits = [] } = {}) {
  const errors = {};
  const warns = {};
  if (!form.villageIds?.length) errors.villages = '방문할 마을을 하나 이상 골라 주세요.';
  if (!isYmd(form.visitDate)) errors.visitDate = '방문일을 골라 주세요.';
  else if (today && form.visitDate < today) errors.visitDate = '지난 날짜예요. 오늘 이후로 골라 주세요.';
  for (const vid of form.villageIds ?? []) {
    const pe = placeError(form.places?.[vid]); if (pe) errors[`place:${vid}`] = pe;
    const tw = timeWarn(form.times?.[vid]); if (tw) warns[`time:${vid}`] = tw;
  }
  const de = deadlineError(form, now);
  if (de) {
    errors.deadline = de;
    // 자동 마감이 이미 지난 경우는 방문일 칸에도 이유를 띄운다 (MB-05b)
    if (form.deadlineMode !== 'manual' && !errors.visitDate && isPast(autoDeadline(form.visitDate), now)) {
      errors.visitDate = `방문일이 너무 가까워요 — 자동 마감(${deadlineText(autoDeadline(form.visitDate))})이 이미 지났어요`;
    }
  }
  if (isYmd(form.visitDate) && sameDayVisits.length) {
    warns.visitDate = `이 날짜에 이미 방문 일정이 ${sameDayVisits.length}개 있어요. 같은 마을이면 겹치지 않는지 확인해 주세요.`;
  }
  return { errors, warns, count: Object.keys(errors).length };
}

/**
 * 만들기 → 서버에 보낼 본문 목록 (마을마다 1개)
 *   마을마다 받는 곳·시간이 다르므로 village_ids 에 한 곳씩만 넣는다.
 */
export function buildCreateBodies(form, { martId, martName }) {
  const deadline = chosenDeadline(form);
  return (form.villageIds ?? []).map((vid) => ({
    mart_id: martId,
    mart_name: martName ?? null,
    village_ids: [vid],
    visit_date: form.visitDate,
    pickup_place: String(form.places?.[vid] ?? '').trim(),
    arrival_time_text: String(form.times?.[vid] ?? '').trim() || null,
    ...(deadline ? { order_deadline_at: deadline } : {}),   // 자동이면 아예 안 보낸다 → 서버가 2일 전 18시
  }));
}

/** 고치기 화면 처음 값 (서버 방문 한 건에서) */
export function editFormFrom(visit) {
  const d = splitSeoul(visit?.order_deadline_at);
  return {
    place: visit?.pickup_place ?? '',
    time: visit?.arrival_time_text ?? '',
    deadlineMode: 'keep',            // keep = 지금 마감 그대로 · manual = 직접 정하기
    deadlineDate: d.date,
    deadlineTime: d.time,
    visitDate: visit?.visit_date ?? '',
  };
}

/**
 * 고치기 화면 검사 → { errors, warns, count, changed[] }
 *   changed = 바뀐 칸 이름 ['받는 곳','시간','요청 마감'] — 하나도 없으면 [고친 내용 저장]이 꺼진다
 */
export function checkEdit(form, visit, { now = new Date() } = {}) {
  const errors = {};
  const warns = {};
  const pe = placeError(form.place); if (pe) errors.place = pe;
  const tw = timeWarn(form.time); if (tw) warns.time = tw;
  if (form.deadlineMode === 'manual') {
    const de = deadlineError(form, now); if (de) errors.deadline = de;
  }
  const changed = [];
  if (String(form.place ?? '').trim() !== String(visit?.pickup_place ?? '').trim()) changed.push('받는 곳');
  if (String(form.time ?? '').trim() !== String(visit?.arrival_time_text ?? '').trim()) changed.push('시간');
  if (form.deadlineMode === 'manual' && chosenDeadline(form)
    && new Date(chosenDeadline(form)).getTime() !== new Date(visit?.order_deadline_at ?? 0).getTime()) changed.push('요청 마감');
  return { errors, warns, count: Object.keys(errors).length, changed };
}

/** 고치기 → PATCH 본문 (바뀐 칸만) */
export function buildEditBody(form, visit) {
  const body = {};
  const place = String(form.place ?? '').trim();
  const time = String(form.time ?? '').trim();
  if (place !== String(visit?.pickup_place ?? '').trim()) body.pickup_place = place;
  // 시간을 지우면 빈 글자('')로 보낸다 — 서버는 null 이면 「안 바꿈」으로 보기 때문
  if (time !== String(visit?.arrival_time_text ?? '').trim()) body.arrival_time_text = time;
  const dl = form.deadlineMode === 'manual' ? chosenDeadline(form) : null;
  if (dl && new Date(dl).getTime() !== new Date(visit?.order_deadline_at ?? 0).getTime()) body.order_deadline_at = dl;
  return body;
}

/** 취소 본문 — 서버는 이유가 없으면 422(cancel_reason required_when_cancelled) */
export function buildCancelBody(reason) {
  return { visit_status: 'CANCELLED', cancel_reason: String(reason ?? '').trim().slice(0, REASON_MAX) };
}

/** 이 방문을 고치거나 취소할 수 있는 상태인지 (방문 완료·취소는 못 함) */
export const canEditVisit = (visit) => Boolean(visit) && !['DONE', 'CANCELLED'].includes(visit.status?.code);

/** pickup-list residents → 주문한 주민 수 (member_id 기준 · 옛 응답은 pickup_label 기준) */
export function orderedMemberCount(residents = []) {
  return new Set(residents.map((r) => r.member_id ?? r.pickup_label)).size;
}
