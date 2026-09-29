// 시연 모드일 때만 App 이 이 컴포넌트를 붙인다. 채널은 여기서 한 번만 연다.
import useOperatorChannel from './useOperatorChannel';

export default function DemoBridge() {
  useOperatorChannel();
  return null;
}
