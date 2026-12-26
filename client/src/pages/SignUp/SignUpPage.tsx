import { Link } from 'react-router';
import { ROUTES } from '../../constants.ts';
import { SignUpForm } from './SignUpForm.tsx';
// Same two-column layout as the Login page.
import '../Login/LoginPage.css';

// Public sign up page (specs/sign-up.md).
export function SignUpPage() {
  return (
    <div className="login-page">
      <div className="login-page__body">
        <section className="login-page__intro">
          <Link to={ROUTES.home} className="login-page__logo">
            Bastion Bank
          </Link>
          <div>
            <h1>Welcome to Bastion.</h1>
            <p>Open an account to check balances, send transfers and download your statements.</p>
          </div>
          <p className="login-page__hint">
            Bastion Bank will never ask for your password by phone or email.
          </p>
        </section>

        <section className="login-page__form">
          <SignUpForm />
        </section>
      </div>
    </div>
  );
}
