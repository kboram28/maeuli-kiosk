import { toKoreanDate, weekdayShort } from '../../helpFormat';

const KIND = {
  PUMASI: 'pumasi',
  EQUIPMENT: 'equipment',
};

/** 날짜 줄 끝에 붙는 말. 시안의 「작업·방문·희망」. */
export const WHEN_SUFFIX = {
  PUMASI: '작업',
  MARKET: '방문',
  EQUIPMENT: '희망',
};

function rowFromApi(item, category) {
  return {
    id: item?.item_id || '',
    category: item?.category || category,
    title: item?.title || '',
    statusLabel: item?.status?.label || '',
    // 왜(11/21): 「가장 가까운 일」에서 취소한 신청을 빼려면 글자(label)가 아니라 코드로 가려야 한다.
    statusCode: String(item?.status?.code || '').toUpperCase(),
    referenceDate: item?.reference_date || '',
    createdAt: item?.created_at || '',
  };
}

/** 방문일 한 줄을 목록에 쓰는 문구. 「10월 15일 (목) 방문」 */
export function visitTitle(isoDate) {
  const day = String(isoDate || '').slice(0, 10);
  if (!day || !day.includes('-')) return '공동구매';
  return `${toKoreanDate(day)} (${weekdayShort(day)}) 방문`;
}

function marketLine(item) {
  return {
    id: item?.item_id || item?.request_item_id || '',
    name: item?.product_name || item?.requested_name || item?.title || '주문 품목',
    quantity: item?.quantity ?? null,
    unit: item?.package_unit || '',
    // 왜: 신청내역과 같이 상태 코드가 다르면 줄을 나누려고 코드만 남긴다.
    statusCode: String(item?.status?.code || '').toUpperCase(),
    statusLabel: item?.status?.label || '',
  };
}

/** 같은 이름·같은 단위·같은 상태만 한 줄로 합치고 수량을 더한다. */
export function mergeCartLines(lines) {
  const groups = new Map();
  for (const line of lines || []) {
    // 왜: 주석은 「같은 이름·같은 단위」인데 코드는 이름만 봤고, 상태가 다르면 상태 칸을 빈칸으로 만들었다(ISSUE-015 같은 문제)
    const key = `${line.name}|${line.unit || ''}|${line.statusCode || line.statusLabel || ''}`;
    const qty = line.quantity == null ? null : Number(line.quantity) || 0;
    if (!groups.has(key)) {
      groups.set(key, { ...line, quantity: qty, statusLabel: line.statusLabel || '' });
      continue;
    }
    const group = groups.get(key);
    // 왜: 키가 같으면 단위와 상태가 같아서 빈칸으로 지우지 않고 수량만 더한다.
    if (qty != null) group.quantity = (group.quantity || 0) + qty;
  }
  return [...groups.values()];
}

/** 같은 방문일의 공동구매 품목을 한 줄로 묶는다. 한눈에 보기 API는 품목마다 따로 온다. */
export function marketGroupsFromApplications(items) {
  const groups = new Map();
  for (const item of items || []) {
    const day = String(item?.reference_date || '').slice(0, 10);
    const key = day || item?.item_id || item?.title || 'market';
    if (!groups.has(key)) {
      groups.set(key, {
        id: `market-${key}`,
        category: 'MARKET',
        title: visitTitle(day),
        referenceDate: day,
        createdAt: item?.created_at || day,
        statusLabel: item?.status?.label || '',
        items: [],
      });
    }
    const group = groups.get(key);
    if (String(item?.created_at || '') > String(group.createdAt)) group.createdAt = item.created_at;
    group.items.push(marketLine(item));
  }
  for (const group of groups.values()) {
    group.items = mergeCartLines(group.items);
  }
  for (const group of groups.values()) {
    // 왜(11/19 8002): 주민이 취소한 물건은 상세에서 안 보이는데(11/02 결정), 줄 상태가 그 물건 때문에 섞여 빈칸이 됐다 → 취소 물건은 빼고 본다.
    const live = group.items.filter((line) => !isCancelledLine(line));
    const labels = [...new Set((live.length ? live : group.items).map((line) => line.statusLabel).filter(Boolean))];
    group.statusLabel = labels.length === 1 ? labels[0] : '';
  }
  return [...groups.values()];
}

/** GET /api/me/applications 의 welfare[]. 관심 등록 시각은 「10월 13일 관심 등록」. */
export function welfareRowsFromApplications(data) {
  return (data?.welfare || []).flatMap((item) => {
    const programId = item?.item_id || '';
    if (!programId) return [];
    const day = toKoreanDate(item?.created_at);
    return [{
      programId,
      title: item?.title || '',
      savedAt: day ? `${day} 관심 등록` : '관심 등록',
    }];
  });
}

/**
 * 11/25 저장한 소식 = 공지 관심(notice[]) + 복지 관심(welfare[]). 저장한 때 최근 순으로 한 목록.
 * kind 로 [보기]·[빼기]가 갈 곳을 고른다. key 는 공지·복지 id 가 겹쳐도 안 섞이게 kind 를 붙인다.
 * 구 서버는 notice[] 가 없어 복지만 나온다.
 */
export function savedRowsFromApplications(data) {
  const make = (kind, item) => {
    const id = item?.item_id || '';
    if (!id) return [];
    const day = toKoreanDate(item?.created_at);
    return [{
      kind,
      key: `${kind}:${id}`,
      id,
      programId: kind === 'WELFARE' ? id : '', // 복지 상세(W-02)를 열 때 쓰던 이름 그대로
      title: item?.title || '',
      // 11/25 BE 191ed06: 공지만 최신 버전 번호(version_no)가 온다. 복지·구 서버는 null → 숫자가 아니면 null
      versionNo: Number.isInteger(item?.version_no) ? item.version_no : null,
      savedAt: day ? `${day} 관심 등록` : '관심 등록',
      createdAt: String(item?.created_at || ''),
    }];
  };
  const rows = [
    ...(data?.notice || []).flatMap((item) => make('NOTICE', item)),
    ...(data?.welfare || []).flatMap((item) => make('WELFARE', item)),
  ];
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rows;
}

/** GET /api/me/applications 응답에서 이 화면 탭(품앗이·공동구매·농기계)만 고른다. 복지는 빠진다. */
export function rowsFromApplications(data) {
  const rows = [];
  for (const [category, key] of Object.entries(KIND)) {
    for (const item of data?.[key] || []) rows.push(rowFromApi(item, category));
  }
  rows.push(...marketGroupsFromApplications(data?.market));
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return rows;
}

export function rowsFromLegacy(help, market) {
  const rows = [];
  for (const item of help?.items || []) {
    rows.push({
      id: item.application_id || '',
      category: 'PUMASI',
      title: item.task || '',
      statusLabel: item.status?.label || '',
      referenceDate: item.work_date || '',
      createdAt: item.applied_at || '',
    });
  }
  for (const visit of market?.visits || []) {
    const day = String(visit.visit_date || '').slice(0, 10);
    const lines = mergeCartLines((visit.items || []).map((item) => marketLine(item)));
    rows.push({
      id: visit.visit_id || day,
      category: 'MARKET',
      title: visitTitle(day),
      statusLabel: visit.status?.label || '',
      referenceDate: day,
      createdAt: day,
      items: lines,
    });
  }
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return rows;
}

export function filterRows(rows, category) {
  if (!category || category === 'ALL') return rows;
  return rows.filter((row) => row.category === category);
}

export function applicationCounts(rows) {
  return {
    ALL: rows.length,
    PUMASI: rows.filter((row) => row.category === 'PUMASI').length,
    MARKET: rows.filter((row) => row.category === 'MARKET').length,
    EQUIPMENT: rows.filter((row) => row.category === 'EQUIPMENT').length,
  };
}

/** 공동구매 탭 흰 박스. 가까운 방문일 1건의 주문 수와 예상금액. 금액이 없으면 null. */
export function marketVisitBox(rows, visits, today) {
  const market = filterRows(rows, 'MARKET');
  if (!market.length) return null;
  const upcoming = nearestUpcoming(market, today);
  const picked = upcoming || [...market].sort((a, b) => String(b.referenceDate).localeCompare(String(a.referenceDate)))[0];
  const day = String(picked?.referenceDate || '').slice(0, 10);
  const visit = (visits || []).find((item) => String(item?.visit_date || '').slice(0, 10) === day);
  // 왜(11/19 8002): 취소한 물건까지 세어 「총 주문 4건」인데 상세는 2가지였다 → 취소 물건은 세지 않는다(상세와 같게).
  const fromVisit = (visit?.items || []).filter((item) => String(item?.status?.code || '').toUpperCase() !== 'CANCELLED').length;
  const fromRow = (picked?.items || []).filter((line) => !isCancelledLine(line)).length;
  const total = visit?.expected_total;
  const rawAmount = total?.amount;
  const amount = typeof rawAmount === 'number' && (rawAmount > 0 || !total?.excluded_item_count) ? rawAmount : null;
  return {
    when: visitTitle(day),
    orderCount: fromVisit || fromRow,
    amount,
  };
}

export function formatWon(amount) {
  return `${Number(amount).toLocaleString('ko-KR')}원`;
}

/** 지금 탭에서 오늘 이후로 날짜가 가장 가까운 신청 1건. 없으면 null. */
export function nearestUpcoming(rows, today) {
  const day = String(today || '').slice(0, 10);
  let best = null;
  let bestDay = '';
  for (const row of rows || []) {
    const ref = String(row?.referenceDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ref) || ref < day) continue;
    // 왜(11/21 A안): 지원 취소한 일이 「가장 가까운 일」로 크게 뜨면 그날 가야 하는 줄 안다.
    // 취소한 줄은 아래 목록에 「지원 취소」 칩으로 남기고, 위 칸에서는 건너뛴다.
    if (row?.statusCode === 'CANCELLED') continue;
    if (!best || ref < bestDay) {
      best = row;
      bestDay = ref;
    }
  }
  return best;
}

/**
 * 공동구매 줄 제목 (11/19 큰글씨). 줄 제목이 방문일이면 날짜 칸과 같은 글이 두 번 보여서
 * 첫 물건 이름 + 「외 n가지」로 보여 준다.
 * 왜: 실서버 GET /api/me/applications 는 물건 이름 뒤에 「 x1」처럼 개수를 붙여 준다(app/api/my_page.py title)
 *     → 줄 제목에서는 개수를 떼고 이름만 쓴다.
 */
export function marketRowTitle(row) {
  // 왜(11/19 8002): 취소한 물건은 상세에서 안 보이므로 줄 제목의 「외 n가지」에서도 뺀다.
  //   같은 물건이 「우유 x2」「우유 x1」처럼 두 줄로 와도 개수를 떼면 한 가지로 센다.
  const all = row?.items || [];
  const live = all.filter((line) => !isCancelledLine(line));
  const names = [...new Set((live.length ? live : all)
    .map((line) => String(line?.name || '').replace(/\s*[x×]\s*\d+$/i, '').trim())
    .filter(Boolean))];
  if (names.length === 0) return all.length ? '주문 품목' : '공동구매 주문';
  return names.length > 1 ? `${names[0]} 외 ${names.length - 1}가지` : names[0];
}

/** 주민이 취소한 물건 줄인지 (상세·제목·건수에서 뺀다) */
function isCancelledLine(line) {
  return String(line?.statusCode || '').toUpperCase() === 'CANCELLED';
}
