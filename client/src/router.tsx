import { createBrowserRouter } from 'react-router';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { AdminLoginPage } from './pages/AdminLogin/AdminLoginPage.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { SupportPage } from './pages/Support/SupportPage.tsx';

// Every page of the app is listed here.
export const router = createBrowserRouter([
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  { path: ROUTES.adminLogin, element: <AdminLoginPage /> },
  {
    // Signed-in pages go in children (the AppShell layout route and its pages).
    element: <RequireAuth />,
    children: [{ path: ROUTES.support, element: <SupportPage /> }],
  },
]);
