import { toKoreanDate } from '../../helpFormat';

/** GET /api/me/profile. 빈 값은 화면에서 줄을 빼기 위해 빈 문자열로 둔다. */
export function profileFromApi(data) {
  return {
    name: data?.display_name || '',
    village: data?.village_name || '',
    statusLabel: data?.registration_status?.label || '',
  };
}

function helpWhen(item) {
  const day = toKoreanDate(item?.work_date);
  const verb = item?.role === 'helper' ? '도와줬어요' : item?.role === 'requester' ? '도움 받았어요' : '';
  return [day, verb].filter(Boolean).join(' · ');
}

/** GET /api/me/help-balance. 최근 기록은 최대 3줄. 상대 이름은 서버가 null 이라 쓰지 않는다. */
export function helpBalanceFromApi(data) {
  const recent = (data?.recent || []).slice(0, 3).flatMap((item) => {
    const task = item?.task || '';
    if (!task) return [];
    return [{
      id: item?.help_request_id || task,
      task,
      when: helpWhen(item),
    }];
  });
  return {
    given: Number(data?.given) || 0,
    received: Number(data?.received) || 0,
    sentence: data?.sentences?.[0] || '',
    recent,
  };
}
