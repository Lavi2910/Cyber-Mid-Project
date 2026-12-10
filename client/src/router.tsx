import { createBrowserRouter } from 'react-router';
import { AppShell } from './components/AppShell/AppShell.tsx';
import { ComingSoon } from './components/ComingSoon/ComingSoon.tsx';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { DashboardPage } from './pages/Dashboard/DashboardPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { TransferPage } from './pages/Transfer/TransferPage.tsx';

// Every page of the app is listed here.
export const router = createBrowserRouter([
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  {
    // Signed-in pages: RequireAuth checks the login, AppShell draws the layout.
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        // Each slice replaces its ComingSoon with its real page.
        children: [
          { path: ROUTES.overview, element: <DashboardPage /> },
          { path: ROUTES.transfer, element: <TransferPage /> },
          { path: ROUTES.transactions, element: <ComingSoon pageName="Transactions" /> },
          { path: ROUTES.support, element: <ComingSoon pageName="Support" /> },
          { path: ROUTES.profile, element: <ComingSoon pageName="Profile & security" /> },
        ],
      },
    ],
  },
]);
