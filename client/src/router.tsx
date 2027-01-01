import type { RouteObject } from 'react-router';
import { AppShell } from './components/AppShell/AppShell.tsx';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { AdminCustomersPage } from './pages/Admin/AdminCustomersPage.tsx';
import { AdminLayout } from './pages/Admin/AdminLayout.tsx';
import { AdminAuditPage } from './pages/Admin/AdminAuditPage.tsx';
import { AdminSupportPage } from './pages/Admin/AdminSupportPage.tsx';
import { AdminLoginPage } from './pages/AdminLogin/AdminLoginPage.tsx';
import { DashboardPage } from './pages/Dashboard/DashboardPage.tsx';
import { ForgotPasswordPage } from './pages/ForgotPassword/ForgotPasswordPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { NotFoundPage } from './pages/NotFound/NotFoundPage.tsx';
import { ProfilePage } from './pages/Profile/ProfilePage.tsx';
import { ResetPasswordPage } from './pages/ResetPassword/ResetPasswordPage.tsx';
import { SavingsPage } from './pages/Savings/SavingsPage.tsx';
import { SignUpPage } from './pages/SignUp/SignUpPage.tsx';
import { SupportPage } from './pages/Support/SupportPage.tsx';
import { TransactionsPage } from './pages/Transactions/TransactionsPage.tsx';
import { TransferPage } from './pages/Transfer/TransferPage.tsx';

export const appRoutes: RouteObject[] = [
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  { path: ROUTES.signUp, element: <SignUpPage /> },
  { path: ROUTES.forgotPassword, element: <ForgotPasswordPage /> },
  { path: ROUTES.resetPassword, element: <ResetPasswordPage /> },
  { path: ROUTES.adminLogin, element: <AdminLoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: ROUTES.overview, element: <DashboardPage /> },
          { path: ROUTES.transfer, element: <TransferPage /> },
          { path: ROUTES.savings, element: <SavingsPage /> },
          { path: ROUTES.transactions, element: <TransactionsPage /> },
          { path: ROUTES.support, element: <SupportPage /> },
          { path: ROUTES.profile, element: <ProfilePage /> },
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
          { path: 'audit', element: <AdminAuditPage /> },
        ],
      },
    ],
  },
  // Any address no route above matches.
  { path: '*', element: <NotFoundPage /> },
];
