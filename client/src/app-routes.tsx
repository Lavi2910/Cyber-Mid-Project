import type { RouteObject } from 'react-router';
import { AppShell } from './components/AppShell/AppShell.tsx';
import { ComingSoon } from './components/ComingSoon/ComingSoon.tsx';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { AdminCustomersPage } from './pages/Admin/AdminCustomersPage.tsx';
import { AdminLayout } from './pages/Admin/AdminLayout.tsx';
import { AdminLoginPage } from './pages/AdminLogin/AdminLoginPage.tsx';
import { DashboardPage } from './pages/Dashboard/DashboardPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { SupportPage } from './pages/Support/SupportPage.tsx';

// Every page of the app is listed here. Keeping the route objects separate from
// the browser lets routing policy be tested without creating a real window.
export const appRoutes: RouteObject[] = [
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  { path: ROUTES.adminLogin, element: <AdminLoginPage /> },
  {
    // Signed-in customer pages use the customer login portal.
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        // Each slice replaces its ComingSoon with its real page.
        children: [
          { path: ROUTES.overview, element: <DashboardPage /> },
          { path: ROUTES.transfer, element: <ComingSoon pageName="Transfer money" /> },
          { path: ROUTES.transactions, element: <ComingSoon pageName="Transactions" /> },
          { path: ROUTES.support, element: <SupportPage /> },
          { path: ROUTES.profile, element: <ComingSoon pageName="Profile & security" /> },
        ],
      },
    ],
  },
  {
    // Admin pages must return signed-out users to the separate admin portal.
    element: <RequireAuth loginPath={ROUTES.adminLogin} />,
    children: [
      {
        path: ROUTES.admin,
        element: <AdminLayout />,
        children: [{ index: true, element: <AdminCustomersPage /> }],
      },
    ],
  },
];
