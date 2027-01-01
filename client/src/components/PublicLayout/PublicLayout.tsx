import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '../../constants.ts';
import './PublicLayout.css';

// Header and footer around the public pages that need no login: Home and the 404 page.
// The "/#..." links jump to sections of Home. They are plain links so the browser does the
// scrolling, also when they are clicked on another page.
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public-layout">
      <header className="public-layout__header">
        <div className="public-layout__container public-layout__header-row">
          <Link to={ROUTES.home} className="public-layout__logo">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <path
                className="public-layout__logo-shield"
                d="M16 3l11 4v8c0 7-4.7 12-11 14C9.7 27 5 22 5 15V7l11-4z"
              />
              <path className="public-layout__logo-check" d="M11 16l3.5 3.5L21 13" />
            </svg>
            <span className="public-layout__logo-name">Bastion Bank</span>
          </Link>
          <nav aria-label="Main" className="public-layout__nav">
            <a href="/#personal">Personal</a>
            <a href="/#features">Business</a>
            <a href="/#help">Help centre</a>
          </nav>
          <div className="public-layout__header-actions">
            <Link
              to={ROUTES.login}
              className="public-layout__button public-layout__button--outline"
            >
              Log in
            </Link>
            <Link
              to={ROUTES.signUp}
              className="public-layout__button public-layout__button--primary"
            >
              Open an account
            </Link>
          </div>
        </div>
      </header>

      {children}

      <footer className="public-layout__footer">
        <div className="public-layout__container public-layout__footer-row">
          <span>© 2026 Bastion Bank, fictional, built for a security course.</span>
          <nav aria-label="Footer" className="public-layout__footer-nav">
            <a href="/#help">Security</a>
            <a href="/#help">Privacy</a>
            <a href="/#help">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
