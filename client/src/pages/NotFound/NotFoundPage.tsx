import { Link } from 'react-router';
import { PublicLayout } from '../../components/PublicLayout/PublicLayout.tsx';
import { ROUTES } from '../../constants.ts';
import { VaultDrawing } from './VaultDrawing.tsx';
import './NotFoundPage.css';

// Shown for every address that no route matches (specs/not-found.md).
export function NotFoundPage() {
  return (
    <PublicLayout>
      <main className="not-found">
        <div className="public-layout__container not-found__row">
          <div className="not-found__text">
            <h1>We can't find that page.</h1>
            <p>
              The link may be out of date, or the address may have a typo. Your accounts aren't
              affected.
            </p>
            <div className="not-found__actions">
              <Link to={ROUTES.home} className="public-layout__button public-layout__button--light">
                Back to home
              </Link>
              <Link
                to={ROUTES.overview}
                className="public-layout__button public-layout__button--ghost"
              >
                Go to my accounts
              </Link>
            </div>
          </div>
          <VaultDrawing />
        </div>
      </main>
    </PublicLayout>
  );
}
