import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ADMIN_SEARCH_DELAY_MS, API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { formatUsd } from '../../lib/format.ts';
import {
  classifyAdminResourceError,
  parseCustomers,
  type Customer,
} from './admin-customers-data.ts';

type CustomersResource =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: Customer[] };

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
              <td className="admin-balance">{formatUsd(customer.balanceCents)}</td>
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
  const [attempt, setAttempt] = useState(0);
  const [customers, setCustomers] = useState<CustomersResource>({ status: 'loading' });
  const search = query.trim();
  const queryString = search ? `?${new URLSearchParams({ q: search })}` : '';

  useEffect(() => {
    let active = true;
    setCustomers({ status: 'loading' });
    const timer = window.setTimeout(
      () => {
        api<unknown>(API.adminUsers + queryString)
          .then((data) => {
            if (active) setCustomers({ status: 'ready', data: parseCustomers(data) });
          })
          .catch((error: unknown) => {
            if (!active) return;
            const action = classifyAdminResourceError(error);
            if (action.type === 'redirect') {
              navigate(action.path, { replace: true });
              return;
            }
            setCustomers({
              status: 'error',
              message: error instanceof Error ? error.message : 'Something went wrong.',
            });
          });
      },
      search ? ADMIN_SEARCH_DELAY_MS : 0,
    );

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [attempt, navigate, queryString, search]);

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
            retry={() => setAttempt((current) => current + 1)}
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
