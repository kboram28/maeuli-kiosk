// src/admin/adminContext.js
// 관리자 화면 전체가 함께 쓰는 값 — AdminApp 이 채우고 각 화면이 useAdmin() 으로 꺼낸다.
//   perms    : API-ACC-02 응답 { role{code,label}, scope, menus[], actions[] }
//   villages : API-ACC-05 담당 마을 items[]
//   notify   : 위쪽 토스트 띄우기 (문장 1개)
// (AdminApp.jsx 와 화면 파일이 서로 import 하지 않도록 따로 뺐다)
import { createContext, useContext } from 'react';

export const AdminContext = createContext(null);
export const useAdmin = () => useContext(AdminContext);

/** 이 역할이 이 동작(ROLE_ACTIONS)을 할 수 있는지 */
export const can = (perms, action) => Boolean(perms?.actions?.includes(action));
