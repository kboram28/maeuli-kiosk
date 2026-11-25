import { ApiError } from '../../api/client';
import { getMyApplications, getMyHelpApplications, getMyMarketRequests } from '../../api/kiosk';
import { rowsFromApplications, rowsFromLegacy, savedRowsFromApplications, welfareRowsFromApplications } from './myApplicationRows';

/**
 * 신청 내역. 한눈에 보기 API가 있으면 그걸 쓰고,
 * 아직 그 경로가 없는 서버는 내 지원·내 주문으로 같은 줄을 만든다. 농기계는 그때 0건이다.
 */
/** 한 응답을 신청 내역과 복지 관심이 같이 쓴다. 구 서버(404)는 복지 0건이다. */
export async function loadMyApplicationBundle() {
  try {
    const data = await getMyApplications();
    return {
      rows: rowsFromApplications(data),
      welfare: welfareRowsFromApplications(data),
      saved: savedRowsFromApplications(data), // 11/25 저장한 소식 = 공지 + 복지
    };
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
  }
  const [help, market] = await Promise.all([
    getMyHelpApplications({ limit: 20 }),
    getMyMarketRequests({ limit: 20 }),
  ]);
  return { rows: rowsFromLegacy(help, market), welfare: [], saved: [] };
}

export async function loadMyApplicationRows() {
  return (await loadMyApplicationBundle()).rows;
}
