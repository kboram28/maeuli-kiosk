import { ApiError } from '../../api/client';
import { getMyApplications, getMyHelpApplications, getMyMarketRequests } from '../../api/kiosk';
import { rowsFromApplications, rowsFromLegacy } from './myApplicationRows';

/**
 * 신청 내역. 한눈에 보기 API가 있으면 그걸 쓰고,
 * 아직 그 경로가 없는 서버는 내 지원·내 주문으로 같은 줄을 만든다. 농기계는 그때 0건이다.
 */
export async function loadMyApplicationRows() {
  try {
    return rowsFromApplications(await getMyApplications());
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
  }
  const [help, market] = await Promise.all([
    getMyHelpApplications({ limit: 20 }),
    getMyMarketRequests({ limit: 20 }),
  ]);
  return rowsFromLegacy(help, market);
}
