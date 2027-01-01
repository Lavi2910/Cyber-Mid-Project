import { useEffect } from 'react';
import { Link } from 'react-router';
import { PublicLayout } from '../../components/PublicLayout/PublicLayout.tsx';
import { ROUTES } from '../../constants.ts';
import { HelpSearch } from './HelpSearch.tsx';
import './HomePage.css';

// The three cards under "Everything in one account". Icons are simple stroke drawings.
const FEATURES = [
  {
    title: 'Everyday account',
    text: 'A current account with a debit card, direct debits and instant notifications.',
    icon: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </>
    ),
  },
  {
    title: 'Transfers',
    text: 'Send money to saved payees or any account number in a few steps.',
    icon: <path d="M7 7h13l-4-4M17 17H4l4 4" />,
  },
  {
    title: 'Statements',
    text: 'Search every transaction and download monthly PDF statements.',
    icon: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" />
      </>
    ),
  },
];

// Public home page, following the Home screen of the design. No login needed.
// The "#..." links jump to sections of this same page.
export function HomePage() {
  // Opening "/#help" from another page: the browser looks for the section before React has
  // drawn it, so scroll there once the page is on screen.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);

  return (
    <PublicLayout>
      <section id="personal" className="home__hero">
        <div className="public-layout__container home__hero-row">
          <div className="home__hero-text">
            <p className="home__eyebrow">Online banking</p>
            <h1>Banking that stays out of your way.</h1>
            <p>
              Check balances, move money and download statements from one place, any time, on any
              device.
            </p>
            <div className="home__hero-actions">
              <Link
                to={ROUTES.login}
                className="public-layout__button public-layout__button--light"
              >
                Log in to online banking
              </Link>
              <a href="#help" className="public-layout__button public-layout__button--ghost">
                How it works
              </a>
            </div>
          </div>
          <div className="home__card" aria-hidden="true">
            <span className="home__card-brand">Bastion</span>
            <span className="home__card-number">•••• •••• •••• 4821</span>
            <span className="home__card-footer">
              <span>ISRAEL ISRAELI</span>
              <span>09/29</span>
            </span>
          </div>
        </div>
      </section>

      <section id="features" className="public-layout__container home__section">
        <h2>Everything in one account</h2>
        <div className="home__features">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="home__feature">
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
                {feature.icon}
              </svg>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="help" className="home__help">
        <div className="public-layout__container home__section">
          <h2>Help centre</h2>
          <HelpSearch />
        </div>
      </section>

      <section className="public-layout__container home__section home__cta">
        <div>
          <h2>Already a customer?</h2>
          <p>Log in to see your accounts, pay people and message support.</p>
        </div>
        <Link to={ROUTES.login} className="public-layout__button public-layout__button--primary">
          Log in
        </Link>
      </section>
    </PublicLayout>
  );
}
