import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { parseAuditEntries, type AuditEntry } from './admin-audit-data.ts';
import { classifyAdminResourceError } from './admin-customers-data.ts';

type AuditResource =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: AuditEntry[] };

const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function AdminAuditPage() {
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [auditLog, setAuditLog] = useState<AuditResource>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    setAuditLog({ status: 'loading' });
    api<unknown>(API.adminAudit)
      .then((data) => {
        if (active) setAuditLog({ status: 'ready', data: parseAuditEntries(data) });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const action = classifyAdminResourceError(error);
        if (action.type === 'redirect') {
          navigate(action.path, { replace: true });
          return;
        }
        setAuditLog({ status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [attempt, navigate]);

  return (
    <div className="admin-customers">
      <header className="admin-page-header">
        <h1>Audit log</h1>
        <p>Review recent security and account activity.</p>
      </header>
      <section className="admin-directory" aria-labelledby="audit-log-heading">
        <div className="admin-directory-header">
          <h2 id="audit-log-heading">Recent events</h2>
        </div>
        {auditLog.status === 'loading' && (
          <p className="admin-directory-note" role="status">
            Loading audit log…
          </p>
        )}
        {auditLog.status === 'error' && (
          <div className="admin-error">
            <p role="alert">Could not load the audit log.</p>
            <button
              className="admin-button"
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Retry audit log
            </button>
          </div>
        )}
        {auditLog.status === 'ready' && auditLog.data.length === 0 && (
          <p className="admin-directory-note" role="status">
            No audit events yet.
          </p>
        )}
        {auditLog.status === 'ready' && auditLog.data.length > 0 && (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="Audit log table"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.data.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{entry.event}</th>
                    <td>{entry.actorUsername ?? 'Anonymous'}</td>
                    <td>
                      <time dateTime={entry.createdAt}>
                        {dateTime.format(new Date(entry.createdAt))}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
