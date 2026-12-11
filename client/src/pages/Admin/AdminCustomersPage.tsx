import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ADMIN_SEARCH_DELAY_MS,
  API,
  CENTS_PER_UNIT,
  DISPLAY_CURRENCY,
  DISPLAY_LOCALE,
  MONEY_FRACTION_DIGITS,
  ROUTES,
} from '../../constants.ts';
import { parseCustomers, type Customer } from './admin-customers-data.ts';
import { useAdminResource } from './use-admin-resource.ts';

const balanceFormatter = new Intl.NumberFormat(DISPLAY_LOCALE, {
  style: 'currency',
  currency: DISPLAY_CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

function formatBalance(cents: number): string {
  const absolute = Math.abs(cents);
  const units = Math.floor(absolute / CENTS_PER_UNIT);
  const fraction = String(absolute % CENTS_PER_UNIT).padStart(MONEY_FRACTION_DIGITS, '0');
  return `${cents < 0 ? '-' : ''}${balanceFormatter.format(units)}.${fraction}`;
}

function RequestError({
  message,
  action,
  retry,
}: {
  message: string;
  action: string;
  retry: () => void;
}) {
  return (
    <div className="admin-error">
      <p role="alert">{message}</p>
      <button className="admin-button" type="button" onClick={retry}>
        {action}
      </button>
    </div>
  );
}

function CustomersTable({ customers }: { customers: Customer[] }) {
  return (
    <div
      className="admin-table-scroll"
      role="region"
      aria-label="Customer accounts table"
      tabIndex={0}
    >
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Customer</th>
            <th scope="col">User ID</th>
            <th scope="col">Role</th>
            <th scope="col">Status</th>
            <th scope="col" className="admin-balance">
              Total balance
            </th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.id}>
              <th scope="row">
                <strong>{customer.displayName}</strong>
                <span className="admin-username">{customer.username}</span>
              </th>
              <td className="admin-user-id">{customer.id}</td>
              <td className="admin-role">{customer.role}</td>
              <td>
                <span className="admin-status" data-status={customer.status}>
                  {customer.status === 'locked' ? 'Locked' : 'Active'}
                </span>
              </td>
              <td className="admin-balance">{formatBalance(customer.balanceCents)}</td>
              <td>
                <div className="admin-row-actions">
                  <button type="button" className="admin-button" disabled>
                    Edit
                  </button>
                  <button type="button" className="admin-button" disabled>
                    Reset password
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminCustomersPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const search = query.trim();
  const queryString = search ? `?${new URLSearchParams({ q: search })}` : '';
  const handleUnauthorized = useCallback(
    () => navigate(ROUTES.login, { replace: true }),
    [navigate],
  );
  const handleForbidden = useCallback(() => navigate(ROUTES.home, { replace: true }), [navigate]);
  const { resource: customers, retry: retryCustomers } = useAdminResource<Customer[]>(
    API.adminUsers + queryString,
    {
      delay: search ? ADMIN_SEARCH_DELAY_MS : 0,
      parse: parseCustomers,
      onUnauthorized: handleUnauthorized,
      onForbidden: handleForbidden,
    },
  );

  return (
    <div className="admin-customers">
      <header className="admin-page-header">
        <h1>Customers</h1>
        <p>Find customer accounts and review their balances.</p>
      </header>

      <section className="admin-directory" aria-labelledby="customer-directory-heading">
        <div className="admin-directory-header">
          <div>
            <h2 id="customer-directory-heading">Customer directory</h2>
            {customers.status === 'ready' && (
              <p className="admin-result-count" role="status">
                {customers.data.length} {customers.data.length === 1 ? 'customer' : 'customers'}
              </p>
            )}
          </div>
          <div className="admin-search">
            <label htmlFor="admin-customer-search">Search customers</label>
            <input
              id="admin-customer-search"
              type="search"
              placeholder="Name, username or email"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        {customers.status === 'loading' && (
          <p className="admin-directory-note" role="status">
            Loading customers…
          </p>
        )}
        {customers.status === 'error' && (
          <RequestError
            message={`Could not load customers. ${customers.message}`}
            action="Retry customers"
            retry={retryCustomers}
          />
        )}
        {customers.status === 'ready' &&
          (customers.data.length > 0 ? (
            <CustomersTable customers={customers.data} />
          ) : (
            <p className="admin-directory-note" role="status">
              {search ? 'No customers match this search.' : 'There are no customer accounts yet.'}
            </p>
          ))}
      </section>
    </div>
  );
}
