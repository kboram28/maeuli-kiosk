// src/admin/AdminApp.jsx
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면(/admin) 맨 바깥 — PM 시안 UX-007 MA-SC-08b 「공통 틀」 (Figma 관리자 대시보드 [G4화면])
// main.jsx 가 주소가 /admin 으로 시작할 때만 이 파일을 불러온다(키오스크와 따로).
//
//   ┌ 시험 서버 띠 「시험 서버 · 문자는 실제로 보내지 않아요」 (VITE_ADMIN_TEST_BANNER=false 면 숨김)
//   ├ 머리줄: 마을이 관리 · 이름(display_name) · 역할(role.label) · 담당: 마을 … [로그아웃]
//   ├ 왼쪽 메뉴: 서버 menus[] 순서. 화면이 없는 메뉴는 흐리게 「G4 이후」
//   └ 본문: 주소에 맞는 화면
//
// 하는 일: 로그인 확인 → ACC-02(메뉴·동작) · ACC-05(담당 마을) 받기 → 화면 그리기.
// 토큰이 끝나면(401 ADMIN_TOKEN_EXPIRED) 어느 화면에서든 로그인(08a)으로.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminContext } from './adminContext';
import { clearAdminLogin, getAdminToken, loadAdminProfile, startAdminSessionKeeper } from './adminClient';
import { getPermissions, listVillages } from './adminApi';
import {
  activeMenuKey, canOpenRoute, hasDashboard, homePathFor, menuItems, navigate, parseRoute,
} from './adminRoutes';
import { roleLabel } from './adminFormat';
import { Button, Toast } from './AdminUi';
import LoginScreen from './screens/LoginScreen';
import DashboardScreen from './screens/DashboardScreen';
import VillagesScreen from './screens/VillagesScreen';
import MembersScreen from './screens/MembersScreen';
import MemberDetailScreen from './screens/MemberDetailScreen';
import MemberRegisterScreen from './screens/MemberRegisterScreen';
import UnlockRequestsScreen from './screens/UnlockRequestsScreen';
import MarketScreen from './screens/MarketScreen';
// 11/03 PM v3: 회신·수령 화면(MarketVisitScreen · MarketReceiptsScreen)은 숨김 — 파일은 남겨 두고 연결만 끊었다.
//   다시 쓸 때는 아래 Screen 의 marketVisit · marketReceipts 줄을 그 화면으로 바꾸면 된다.
import MarketBoardScreen from './screens/MarketBoardScreen';
import VisitEditScreen from './screens/VisitEditScreen';   // 11/10 MB-05 만들기 · MB-06 고치기 · 방문 취소
import ProductListScreen from './screens/ProductListScreen'; // 11/25 MP-01 상품 관리 목록 · 숨기기/되살리기
import ProductEditScreen from './screens/ProductEditScreen'; // 11/25 MP-02 등록 · MP-03 고치기
import HelpListScreen from './screens/HelpListScreen';
import HelpDetailScreen from './screens/HelpDetailScreen';
import AccountsScreen from './screens/AccountsScreen';
import NoPermissionScreen from './screens/NoPermissionScreen';
import './admin.css';

// 시험 서버 띠: 기본은 보인다. 실제 운영 서버 빌드에서만 .env 에 VITE_ADMIN_TEST_BANNER=false
const SHOW_TEST_BANNER = import.meta.env.VITE_ADMIN_TEST_BANNER !== 'false';

/** 주소가 바뀔 때마다 다시 그리기 (뒤로 가기 포함) */
function useRoute() {
  const [route, setRoute] = useState(() => parseRoute());
  useEffect(() => {
    const update = () => setRoute(parseRoute());
    window.addEventListener('popstate', update);
    window.addEventListener('admin-route', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('admin-route', update);
    };
  }, []);
  return route;
}

export default function AdminApp() {
  const route = useRoute();
  const [authed, setAuthed] = useState(() => Boolean(getAdminToken()));
  const [perms, setPerms] = useState(null);          // API-ACC-02 응답
  const [villages, setVillages] = useState([]);      // API-ACC-05 items
  const [bootError, setBootError] = useState(null);
  const [toast, setToast] = useState('');
  const [lostReason, setLostReason] = useState(null); // 토큰 만료 안내

  // 키오스크용 body { overflow:hidden } 를 관리자 화면에서는 푼다
  useEffect(() => {
    document.body.classList.add('adm-body');
    document.title = '마을이 관리';
    return () => document.body.classList.remove('adm-body');
  }, []);

  // 어느 API 에서든 토큰이 끝나면 adminClient 가 이 이벤트를 보낸다 → 08a
  useEffect(() => {
    const onLost = (e) => {
      setAuthed(false); setPerms(null);
      setLostReason(e.detail === 'ACCOUNT_DISABLED' ? '사용이 중지된 계정이에요.' : '로그인 시간이 끝났어요. 다시 로그인해 주세요.');
      navigate('/admin/login', { replace: true });
    };
    window.addEventListener('admin-auth-lost', onLost);
    return () => window.removeEventListener('admin-auth-lost', onLost);
  }, []);

  // 로그인 상태가 되면 권한·담당 마을을 받는다 (08a 「성공 → 권한 조회 → 08b」)
  const loadBoot = useCallback(async () => {
    setBootError(null);
    try {
      const [p, v] = await Promise.all([getPermissions(), listVillages()]);
      setPerms(p);
      setVillages(v.items ?? []);
    } catch (err) {
      setBootError(err);
    }
  }, []);
  useEffect(() => { if (authed) loadBoot(); }, [authed, loadBoot]);

  // 로그인해 있는 동안 만료 5분 전 자동 연장 (최근 30분 조작이 없으면 연장 안 함)
  useEffect(() => (authed ? startAdminSessionKeeper() : undefined), [authed]);

  // 로그인 안 했으면 08a, 로그인했는데 08a 주소면 첫 화면으로.
  // 첫 화면(/admin)에 요약이 없는 역할(마트 담당자)은 첫 메뉴(마트 방문 목록)로 보낸다.
  useEffect(() => {
    if (!authed && route.name !== 'login') navigate('/admin/login', { replace: true });
    if (!authed || !perms) return;
    const home = homePathFor(perms);
    if (route.name === 'login' && home) navigate(home, { replace: true });
    if (route.name === 'home' && !hasDashboard(perms) && home) navigate(home, { replace: true });
  }, [authed, perms, route.name]);

  const onLoggedIn = useCallback(() => { setLostReason(null); setAuthed(true); }, []);
  const logout = useCallback(() => {          // 로그아웃 = 토큰 삭제 → 08a
    clearAdminLogin(); setAuthed(false); setPerms(null); setVillages([]);
    navigate('/admin/login', { replace: true });
  }, []);

  const ctx = useMemo(() => ({ perms, villages, notify: setToast, reloadVillages: loadBoot }),
    [perms, villages, loadBoot]);

  const banner = SHOW_TEST_BANNER && <div className="adm-testbar">시험 서버 · 문자는 실제로 보내지 않아요</div>;

  if (!authed || route.name === 'login') {
    return <>{banner}<LoginScreen onLoggedIn={onLoggedIn} notice={lostReason} /></>;
  }
  if (bootError) {
    return (
      <>{banner}
        <div className="adm-center">
          <p>{bootError.text}</p>
          <Button onClick={loadBoot}>다시 시도</Button>
          <Button tone="ghost" onClick={logout}>로그아웃</Button>
        </div>
      </>
    );
  }
  if (!perms) return <>{banner}<div className="adm-center"><p>권한을 확인하는 중이에요…</p></div></>;

  return (
    <AdminContext.Provider value={ctx}>
      <div className="adm-root">
        {banner}
        <Header perms={perms} villages={villages} onLogout={logout} />
        <div className="adm-body-row">
          <Nav perms={perms} route={route} />
          <main className="adm-content">
            {canOpenRoute(route.name, perms) ? <Screen route={route} perms={perms} /> : <NoPermissionScreen />}
          </main>
        </div>
        <Toast message={toast} onDone={() => setToast('')} />
      </div>
    </AdminContext.Provider>
  );
}

/** 주소 → 화면. 마트 3화면(09a·09b·09c)은 제목 줄을 화면이 직접 그린다 */
function Screen({ route, perms }) {
  const titled = (title, node) => (<><h1 className="adm-page-title">{title}</h1>{node}</>);
  switch (route.name) {
    case 'home': return hasDashboard(perms) ? titled('대시보드', <DashboardScreen />) : null;
    case 'villages': return titled('담당 마을', <VillagesScreen />);
    case 'members': return titled('회원 목록', <MembersScreen villageId={route.query.village} />);
    case 'memberNew': return titled('회원 등록', <MemberRegisterScreen />);
    case 'memberDetail': return titled('회원 상세', <MemberDetailScreen memberId={route.params.id} openUnlock={route.query.unlock === '1'} />);
    case 'unlockRequests': return titled('잠금 해제 요청', <UnlockRequestsScreen />);
    case 'accounts': return titled('권한 관리', <AccountsScreen />);
    case 'market': return <MarketBoardScreen />;                                       // MB-01 가장 가까운 방문
    case 'marketList': return <MarketScreen />;                                        // 09a 방문 목록 (G4-03)
    case 'marketVisit': return <MarketBoardScreen key={route.params.visitId} visitId={route.params.visitId} view={route.query.view} />; // MB-01·02·03
    case 'marketReceipts': return <BackToBoard visitId={route.params.visitId} />;      // 옛 수령 기록 주소 → 게시판
    case 'marketVisitNew': return <VisitEditScreen />;                                 // MB-05 방문 일정 만들기
    case 'marketVisitEdit': return <VisitEditScreen key={route.params.visitId} visitId={route.params.visitId} />; // MB-06 고치기·취소
    case 'marketProducts': return <ProductListScreen />;                                // MP-01 상품 관리 (11/25)
    case 'marketProductNew': return <ProductEditScreen />;                              // MP-02 상품 등록
    case 'marketProductEdit': return <ProductEditScreen key={route.params.productId} productId={route.params.productId} />; // MP-03 고치기
    // 목록은 제목과 [새로고침]을 한 줄에 두려고 화면이 제목을 직접 그린다 (마트 방문과 같음)
    case 'helpList': return <HelpListScreen query={route.query} />;
    case 'helpDetail': return titled('품앗이 상세', <HelpDetailScreen key={route.params.helpRequestId} helpRequestId={route.params.helpRequestId} query={route.query} />);
    default: return <NoPermissionScreen notFound />;
  }
}

/** 옛 수령 기록 주소로 들어오면 그 방문 게시판으로 돌려보낸다 (PM v3 3쪽: 주소로 바로 들어와도 MB 로) */
function BackToBoard({ visitId }) {
  useEffect(() => { navigate(`/admin/market/visits/${visitId}`, { replace: true }); }, [visitId]);
  return null;
}

/** 08b 머리줄 — 마을이 관리 · 이름 · 역할 · 담당 마을 · [로그아웃] */
function Header({ perms, villages, onLogout }) {
  const profile = loadAdminProfile();
  const isDev = perms.role?.code === 'DEVELOPER';
  // 담당 마을: 2곳까지 이름, 더 많으면 「가상마을 외 2곳」. 제작자는 전체
  const names = villages.map((v) => v.village_name);
  const scope = isDev ? `전체 마을 ${names.length}곳`
    : !names.length ? '없음'
      : names.length <= 2 ? names.join(', ') : `${names[0]} 외 ${names.length - 1}곳`;
  return (
    <header className="adm-head">
      <span className="adm-head__brand">마을이 관리</span>
      <span className="adm-head__dot">·</span>
      <strong>{profile?.display_name ?? '관리자'}</strong>
      <span className="adm-head__dot">·</span>
      <span className="adm-muted">{perms.role?.label ?? roleLabel(perms.role?.code)}</span>
      <span className="adm-head__dot">·</span>
      <button type="button" className="adm-head__scope" onClick={() => navigate('/admin/villages')} title="담당 마을 보기">
        담당: {scope}
      </button>
      <span className="adm-grow" />
      <Button tone="ghost" small onClick={onLogout} data-log="ADM-HEAD_로그아웃_버튼">로그아웃</Button>{/* [로그] 11/21 */}
    </header>
  );
}

/** 08b 왼쪽 메뉴 — 서버 menus[] 순서. 11/10 손질: 화면이 없는 값(ready=false)은 메뉴에 그리지 않는다 */
function Nav({ perms, route }) {
  const active = activeMenuKey(route.name, perms);
  return (
    <nav className="adm-nav-col" aria-label="관리 메뉴">
      {menuItems(perms).map((item) => (
        item.ready ? (
          <button key={item.key} type="button" className={`adm-nav${active === item.key ? ' is-active' : ''}`}
            data-log={`ADM-NAV_${item.key}_메뉴`} /* [로그] 11/21 메뉴 키(서버 menus 값)로 남김 */
            onClick={() => navigate(item.path)}>
            {item.label}
          </button>
        ) : null /* 준비 안 된 메뉴는 숨김 (예전: 흐린 「G4 이후 제공돼요」) */
      ))}
    </nav>
  );
}
