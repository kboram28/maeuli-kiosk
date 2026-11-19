import { canCancelHelp, dateWithWeekday, helpCancelDeadline, helpTimeText, isPastWorkDate, toKoreanDate, weekdayFromIso } from '../../helpFormat';

function withNim(name) {
  const text = String(name || '').trim();
  if (!text) return '';
  return text.endsWith('님') ? text : `${text}님`;
}

function deadlineLabel(item) {
  const deadline = helpCancelDeadline(item);
  if (!deadline || Number.isNaN(deadline.at)) return '';
  if (deadline.date) return `${toKoreanDate(deadline.date)} (${weekdayFromIso(deadline.date)})`;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(deadline.at));
  const num = (type) => parts.find((part) => part.type === type)?.value;
  const iso = `${num('year')}-${num('month')}-${num('day')}`;
  return `${toKoreanDate(iso)} (${weekdayFromIso(iso)})`;
}

// 왜: 상세 API에 없는 값은 빈 칸으로 만들지 않고 그 줄만 뺀다.
export function pumasiDetailLines(detail, application) {
  const lines = [];
  const host = withNim(detail?.requester_display_name);
  if (host) lines.push({ key: 'host', label: '모집한 분', value: host });
  const day = String(detail?.work_date || application?.work_date || '').slice(0, 10);
  if (day) lines.push({ key: 'date', label: '날짜', value: dateWithWeekday(day) });
  const time = helpTimeText(detail) || helpTimeText(application);
  if (time) lines.push({ key: 'time', label: '시간', value: time });
  const place = [detail?.place, detail?.place_detail].filter(Boolean).join(' ');
  if (place) lines.push({ key: 'place', label: '장소', value: place });
  if (Number.isFinite(Number(detail?.headcount)) && detail?.headcount != null
    && Number.isFinite(Number(detail?.applied_count)) && detail?.applied_count != null) {
    lines.push({
      key: 'people',
      label: '인원',
      value: `${Number(detail.headcount)}명 모집 · ${Number(detail.applied_count)}명 함께해요`,
    });
  }
  if (detail?.equipment) lines.push({ key: 'gear', label: '준비물', value: detail.equipment });
  const status = application?.status?.label || detail?.my_application_status?.label || '';
  const code = application?.status?.code || detail?.my_application_status?.code || '';
  if (status) lines.push({ key: 'status', label: '상태', value: status, past: code !== 'APPLIED' });
  return lines;
}

// 왜(11/19): 내 품앗이(E-10) 「내가 모집한 일」 카드를 누르면 같은 상세 팝업을 연다.
// 내가 모집한 일에는 내 지원 상태가 없으므로, 상태 줄은 모집 상태(모집 중·완료 등)로 채운다.
export function pumasiRecruitLines(detail) {
  const lines = pumasiDetailLines(detail, null).filter((line) => line.key !== 'status');
  const status = detail?.status?.label || '';
  const code = String(detail?.status?.code || '');
  if (status) lines.push({ key: 'status', label: '상태', value: status, past: code !== 'RECRUITING' && code !== 'FULL' });
  return lines;
}

export function pumasiCancelNote(application, detail, now = new Date()) {
  const item = {
    status: application?.status || detail?.my_application_status,
    apply_deadline_at: application?.apply_deadline_at || detail?.apply_deadline_at,
    work_date: detail?.work_date || application?.work_date,
  };
  if (canCancelHelp(item, now)) {
    const when = deadlineLabel(item);
    return {
      canCancel: true,
      text: when ? `신청 취소는 ${when} 저녁 6시까지` : '',
    };
  }
  // 왜: 작업일 전인데 마감만 지난 경우에 「작업일이 지나서」라고 하면 사실이 아니다.
  if (item.status?.code === 'APPLIED' && !isPastWorkDate(item.work_date, now)) {
    return { canCancel: false, text: '취소 마감이 지났어요' };
  }
  if (isPastWorkDate(item.work_date, now)) {
    return { canCancel: false, text: '작업일이 지나서 취소할 수 없어요' };
  }
  return { canCancel: false, text: '' };
}

export function matchHelpApplication(items, row) {
  const list = items || [];
  const byId = list.find((item) => item?.application_id && item.application_id === row?.id);
  if (byId) return byId;
  const day = String(row?.referenceDate || '').slice(0, 10);
  const title = row?.title || '';
  if (!day || !title) return null;
  return list.find((item) => String(item?.work_date || '').slice(0, 10) === day && item?.task === title) || null;
}

export function pumasiConfirmCopy(detail, application) {
  const task = detail?.task || application?.task || '';
  const day = toKoreanDate(detail?.work_date || application?.work_date);
  const time = helpTimeText(detail) || helpTimeText(application);
  const when = [day, time].filter(Boolean).join(' ');
  return {
    title: '신청을 취소할까요?',
    body: [task && when ? `${task} · ${when}` : (task || when), '취소하면 다른 분이 신청할 수 있어요'].filter(Boolean).join('\n'),
  };
}
