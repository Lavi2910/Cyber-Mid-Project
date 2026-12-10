import { createBrowserRouter } from 'react-router';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { DashboardPage } from './pages/Dashboard/DashboardPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';

// Every page of the app is listed here.
export const router = createBrowserRouter([
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  {
    // Signed-in pages go in children. The AppShell layout route (CMP-8) will wrap them.
    element: <RequireAuth />,
    children: [{ path: ROUTES.overview, element: <DashboardPage /> }],
  },
]);
