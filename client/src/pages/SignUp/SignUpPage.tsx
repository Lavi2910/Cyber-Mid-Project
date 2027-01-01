import { LoginLayout } from '../../components/LoginLayout/LoginLayout.tsx';
import { SignUpForm } from './SignUpForm.tsx';
// For the login link under the form, styled like the one on the Login page.
import '../Login/LoginPage.css';

// Public sign up page (specs/sign-up.md).
export function SignUpPage() {
  return (
    <LoginLayout
      title="Welcome to Bastion."
      text="Open an account to check balances, send transfers and download your statements."
    >
      <SignUpForm />
    </LoginLayout>
  );
}
