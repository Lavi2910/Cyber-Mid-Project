import assert from 'node:assert/strict';
import test from 'node:test';
import { ROUTES } from '../src/constants.ts';
import {
  classifyAdminSupportError,
  parseAdminTickets,
  parseTicketDetails,
  parseTicketMessage,
} from '../src/pages/Admin/admin-support-data.ts';

const message = {
  id: 1,
  authorName: 'Support Agent',
  isStaff: true,
  body: 'We are checking this.',
  createdAt: '2026-12-15T08:00:00.000Z',
};

test('validates support inbox, conversation and reply payloads', () => {
  const tickets = [
    {
      id: 42,
      subject: 'Card declined',
      status: 'open',
      customerName: 'Dana Katz',
      updatedAt: '2026-12-15T08:00:00.000Z',
    },
  ];
  assert.deepEqual(parseAdminTickets(tickets), tickets);
  assert.deepEqual(
    parseTicketDetails({ id: 42, subject: 'Card declined', status: 'open', messages: [message] }),
    { id: 42, subject: 'Card declined', status: 'open', messages: [message] },
  );
  assert.deepEqual(parseTicketMessage(message), message);
});

test('rejects malformed support payloads before rendering', () => {
  assert.throws(() => parseAdminTickets({}), /invalid ticket list/);
  assert.throws(
    () =>
      parseAdminTickets([
        {
          id: 0,
          subject: 'Bad',
          status: 'open',
          customerName: 'Dana',
          updatedAt: 'not-a-date',
        },
      ]),
    /invalid ticket list/,
  );
  assert.throws(
    () => parseTicketDetails({ id: 42, subject: 'Bad', status: 'pending', messages: [] }),
    /invalid conversation/,
  );
  assert.throws(() => parseTicketMessage({ ...message, isStaff: 'yes' }), /invalid message/);
});

test('classifies admin support authorization failures', () => {
  assert.deepEqual(classifyAdminSupportError({ status: 401 }), {
    type: 'redirect',
    path: ROUTES.adminLogin,
  });
  assert.deepEqual(classifyAdminSupportError({ status: 403 }), {
    type: 'redirect',
    path: ROUTES.home,
  });
  assert.deepEqual(classifyAdminSupportError({ status: 500 }), { type: 'show-error' });
});
