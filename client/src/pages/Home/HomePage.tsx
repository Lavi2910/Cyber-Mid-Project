import { Link } from 'react-router';
import { ROUTES } from '../../constants.ts';

// Placeholder until the public Home page is built (slice A).
export function HomePage() {
  return (
    <main>
      <h1>Bastion Bank</h1>
      <p>Home page coming soon.</p>
      <Link to={ROUTES.login}>Sign in</Link>
    </main>
  );
}
