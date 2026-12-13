import type { RouteObject } from 'react-router';
import { AppShell } from './components/AppShell/AppShell.tsx';
import { ComingSoon } from './components/ComingSoon/ComingSoon.tsx';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { AdminCustomersPage } from './pages/Admin/AdminCustomersPage.tsx';
import { AdminLayout } from './pages/Admin/AdminLayout.tsx';
import { AdminSupportPage } from './pages/Admin/AdminSupportPage.tsx';
import { AdminLoginPage } from './pages/AdminLogin/AdminLoginPage.tsx';
import { DashboardPage } from './pages/Dashboard/DashboardPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { SupportPage } from './pages/Support/SupportPage.tsx';
import { TransactionsPage } from './pages/Transactions/TransactionsPage.tsx';
import { TransferPage } from './pages/Transfer/TransferPage.tsx';

export const appRoutes: RouteObject[] = [
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  { path: ROUTES.adminLogin, element: <AdminLoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: ROUTES.overview, element: <DashboardPage /> },
          { path: ROUTES.transfer, element: <TransferPage /> },
          { path: ROUTES.transactions, element: <TransactionsPage /> },
          { path: ROUTES.support, element: <SupportPage /> },
          { path: ROUTES.profile, element: <ComingSoon pageName="Profile & security" /> },
        ],
      },
    ],
  },
  {
    element: <RequireAuth loginPath={ROUTES.adminLogin} />,
    children: [
      {
        path: ROUTES.admin,
        element: <AdminLayout />,
        children: [
          { index: true, element: <AdminCustomersPage /> },
          { path: 'support', element: <AdminSupportPage /> },
        ],
      },
    ],
  },
];
