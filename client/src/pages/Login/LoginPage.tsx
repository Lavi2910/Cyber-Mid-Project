import { LoginForm } from '../../components/LoginForm/LoginForm.tsx';
import { LoginLayout } from '../../components/LoginLayout/LoginLayout.tsx';
import { ROUTES } from '../../constants.ts';
import './LoginPage.css';

// Customer login, following the Login screen of the design.
export function LoginPage() {
  return (
    <LoginLayout
      title="Welcome back."
      text="Log in to check balances, send transfers and download your statements."
    >
      <LoginForm title="Log in" portal="customer" redirectTo={ROUTES.overview}>
        <p className="login-page__signup">
          {/* Static for now (out of scope in the spec). */}
          New to Bastion? <a href="#">Open an account</a>
        </p>
      </LoginForm>
    </LoginLayout>
  );
}
