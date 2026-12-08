import { Link } from 'react-router';
import { LoginForm } from '../../components/LoginForm/LoginForm.tsx';
import { ROUTES } from '../../constants.ts';
import './LoginPage.css';

// Customer login, following the Login screen of the design.
export function LoginPage() {
  return (
    <div className="login-page">
      <div className="login-page__body">
        <section className="login-page__intro">
          <Link to={ROUTES.home} className="login-page__logo">
            Bastion Bank
          </Link>
          <div>
            <h1>Welcome back.</h1>
            <p>Log in to check balances, send transfers and download your statements.</p>
          </div>
          <p className="login-page__hint">
            Bastion Bank will never ask for your password by phone or email.
          </p>
        </section>

        <section className="login-page__form">
          <LoginForm title="Log in" portal="customer" redirectTo={ROUTES.overview}>
            <p className="login-page__signup">
              {/* Static for now (out of scope in the spec). */}
              New to Bastion? <a href="#">Open an account</a>
            </p>
          </LoginForm>
        </section>
      </div>
    </div>
  );
}
