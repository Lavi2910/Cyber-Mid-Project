import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '../../constants.ts';
import './LoginLayout.css';

type LoginLayoutProps = {
  title: string;
  text: string;
  // The form card.
  children: ReactNode;
};

// The Login screen of the design, shared by the login, sign up and password reset pages.
export function LoginLayout({ title, text, children }: LoginLayoutProps) {
  return (
    <div className="login-layout">
      <div className="login-layout__body">
        <section className="login-layout__intro">
          <Link to={ROUTES.home} className="login-layout__logo">
            Bastion Bank
          </Link>
          <div>
            <h1>{title}</h1>
            <p>{text}</p>
          </div>
          <p className="login-layout__hint">
            Bastion Bank will never ask for your password by phone or email.
          </p>
        </section>

        <section className="login-layout__form">{children}</section>
      </div>
    </div>
  );
}
