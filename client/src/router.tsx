import { createBrowserRouter } from 'react-router';
import { RequireAuth } from './components/RequireAuth/RequireAuth.tsx';
import { ROUTES } from './constants.ts';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoginPage } from './pages/Login/LoginPage.tsx';
import { ProfilePage } from './pages/Profile/ProfilePage.tsx';
import { TransactionsPage } from './pages/Transactions/TransactionsPage.tsx';

// Every page of the app is listed here.
export const router = createBrowserRouter([
  { path: ROUTES.home, element: <HomePage /> },
  { path: ROUTES.login, element: <LoginPage /> },
  {
    // The AppShell layout will wrap signed-in pages once it lands.
    element: <RequireAuth />,
    children: [
      { path: ROUTES.transactions, element: <TransactionsPage /> },
      { path: ROUTES.profile, element: <ProfilePage /> },
    ],
  },
]);
