// src/admin/screens/NoPermissionScreen.jsx
// ADM-11 권한 없음 — 메뉴(API-ACC-02 menus)에 없는 주소로 들어왔을 때. 없는 주소면 notFound.
// 실제로는 서버도 403 PERMISSION_DENIED 를 주므로 데이터는 새지 않는다.
import { useAdmin } from '../adminContext';
import { homePathFor, navigate } from '../adminRoutes';
import { Button } from '../AdminUi';

export default function NoPermissionScreen({ notFound = false }) {
  const { perms } = useAdmin();
  return (
    <div className="adm-empty">
      <div className="adm-empty__icon" aria-hidden>!</div>
      <h2>{notFound ? '없는 주소예요' : '이 메뉴를 쓸 권한이 없어요'}</h2>
      <p className="adm-muted">
        {notFound ? '주소를 다시 확인해 주세요.' : `${perms?.role?.label ?? ''} 계정으로는 열 수 없어요. 필요하면 제작자에게 권한 부여를 요청해 주세요.`}
      </p>
      <Button onClick={() => navigate(homePathFor(perms))}>첫 화면으로</Button>
    </div>
  );
}
