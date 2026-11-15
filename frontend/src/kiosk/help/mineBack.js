import { getScreenFromUrl } from '../../screenFlow';

// 내 품앗이(E-10) 안에서 결과 알리기·고치기 화면이 열려 있으면 [뒤로]는 내 품앗이 목록으로만 돌아간다.
// 왜(11/13 큰글씨): 결과 알리기가 팝업이 아니라 전체 화면이 되어, [뒤로]가 품앗이 첫 화면(E-01)으로 바로 나가면 고르던 내용을 잃는다.
let reportOpen = false;

/** 결과 알리기 화면이 열리고 닫힐 때 HelpHomeScreen 이 알려 준다. */
export function setMineReportOpen(open) {
  reportOpen = Boolean(open);
}

/** [뒤로]를 결과 알리기 닫기로 썼으면 true. */
export function consumeMineBack() {
  if (!reportOpen || getScreenFromUrl() !== 'E-10') return false;
  window.dispatchEvent(new CustomEvent('kiosk-mine-report-back'));
  return true;
}
