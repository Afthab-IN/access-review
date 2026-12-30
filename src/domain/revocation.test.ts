import { describe, expect, it } from 'vitest';
import { account, item } from './fixtures.test-helpers';
import {
  createTicket,
  didChangeStick,
  isOverdue,
  loopStats,
  markActioned,
  simulateImport,
  slaDays,
  verifyTicket,
} from './revocation';
import type { Decision, ReviewItem, Ticket } from './types';

const AT = '2026-12-11T10:00'; // a Friday
const dec = (kind: Decision['kind'], removeRoles: string[] = []): Decision => ({
  kind,
  removeRoles,
  reason: 'x',
  decidedBy: 'R1',
  decidedAt: AT,
  exception: false,
});
const revoked = (p: Partial<ReviewItem> = {}) =>
  item('a', {
    accountId: 'ehr:mbell',
    appId: 'ehr',
    roles: ['Scheduler', 'Billing Coder'],
    decision: dec('revoke'),
    ...p,
  });

describe('createTicket', () => {
  it('turns a revoke into a disable ticket for the app owner', () => {
    const t = createTicket(revoked(), 7, AT)!;
    expect(t).toMatchObject({
      id: 'RV-0007',
      action: 'disable',
      rolesToRemove: ['Scheduler', 'Billing Coder'],
      status: 'open',
      assigneeId: 'E1003',
      attempts: 0,
    });
  });
  it('turns a modify into a remove-roles ticket for just those roles', () => {
    const t = createTicket(revoked({ decision: dec('modify', ['Billing Coder']) }), 1, AT)!;
    expect(t).toMatchObject({ action: 'remove-roles', rolesToRemove: ['Billing Coder'] });
  });
  it('makes no ticket for a certify or an undecided item', () => {
    expect(createTicket(revoked({ decision: dec('certify') }), 1, AT)).toBeNull();
    expect(createTicket(revoked({ decision: null }), 1, AT)).toBeNull();
  });
  it('sets the SLA in business days by urgency, skipping the weekend', () => {
    const leaver = revoked({ flags: [{ code: 'terminated-active', severity: 'critical', detail: '' }] });
    expect(slaDays(leaver)).toBe(1);
    expect(createTicket(leaver, 1, AT)!.dueDate).toBe('2026-12-14'); // Friday + 1 business day = Monday
    expect(slaDays(revoked({ privileged: true }))).toBe(2);
    expect(createTicket(revoked(), 1, AT)!.dueDate).toBe('2026-12-18');
  });
});

describe('closed loop', () => {
  const open = createTicket(revoked(), 2, AT)!;
  it('marking done moves to actioned and counts the attempt', () => {
    const t = markActioned(open, 'E1003', '2026-12-12T09:00');
    expect(t).toMatchObject({ status: 'actioned', attempts: 1, actionedBy: 'E1003' });
    expect(() => markActioned(t, 'E1003', AT)).toThrow(/only open or failed/);
  });
  it('verifies a disable when the account is gone or disabled', () => {
    const t = markActioned(open, 'E1003', AT);
    expect(verifyTicket(t, undefined, 'IMP-2', AT).status).toBe('verified');
    const v = verifyTicket(t, account('ehr', 'mbell', { status: 'disabled' }), 'IMP-2', AT);
    expect(v).toMatchObject({ status: 'verified', importId: 'IMP-2', verifiedAt: AT });
  });
  it('fails an actioned disable that the import still shows active', () => {
    const v = verifyTicket(markActioned(open, 'E1003', AT), account('ehr', 'mbell'), 'IMP-2', AT);
    expect(v).toMatchObject({ status: 'failed', note: 'Import IMP-2 still shows the account active.' });
  });
  it('checks only the removed roles for a modify', () => {
    const m = markActioned(
      createTicket(revoked({ decision: dec('modify', ['Billing Coder']) }), 3, AT)!,
      'E1003',
      AT,
    );
    expect(verifyTicket(m, account('ehr', 'mbell', { roles: ['Scheduler'] }), 'I', AT).status).toBe(
      'verified',
    );
    const f = verifyTicket(m, account('ehr', 'mbell', { roles: ['Scheduler', 'Billing Coder'] }), 'I', AT);
    expect(f).toMatchObject({ status: 'failed', note: 'Import I still shows Billing Coder.' });
  });
  it('leaves an untouched open ticket open, but verifies one already fixed', () => {
    expect(verifyTicket(open, account('ehr', 'mbell'), 'I', AT).status).toBe('open');
    expect(verifyTicket(open, undefined, 'I', AT).status).toBe('verified');
  });
  it('a failed ticket can be actioned again and then verified', () => {
    const failed = verifyTicket(markActioned(open, 'E1003', AT), account('ehr', 'mbell'), 'I1', AT);
    const again = markActioned(failed, 'E1003', AT);
    expect(again).toMatchObject({ status: 'actioned', attempts: 2, note: null });
    expect(verifyTicket(again, undefined, 'I2', AT).status).toBe('verified');
  });
});

describe('simulateImport', () => {
  const t = (seq: number, appId: Ticket['appId'], p: Partial<Ticket> = {}): Ticket => ({
    ...createTicket(revoked({ appId, accountId: `${appId}:u${seq}` }), seq, AT)!,
    status: 'actioned',
    attempts: 1,
    ...p,
  });
  it('SCIM apps always reflect the change; manual apps miss a first attempt on every fifth ticket', () => {
    expect(didChangeStick(t(1, 'm365'))).toBe(true);
    expect(didChangeStick(t(1, 'ehr'))).toBe(false);
    expect(didChangeStick(t(2, 'ehr'))).toBe(true);
    expect(didChangeStick(t(6, 'voip'))).toBe(false);
    expect(didChangeStick(t(6, 'voip', { attempts: 2 }))).toBe(true);
  });
  it('applies actioned tickets only, and disables an account left with no roles', () => {
    const accounts = [
      account('ehr', 'u2', { roles: ['Scheduler', 'Billing Coder'] }),
      account('m365', 'u3', { roles: ['User'] }),
      account('crm', 'u4', { roles: ['Agent', 'Manager'] }),
      account('vpn', 'u5'),
    ];
    const tickets = [
      t(2, 'ehr'),
      t(3, 'm365', { status: 'open' }),
      { ...t(4, 'crm'), action: 'remove-roles' as const, rolesToRemove: ['Manager'] },
      { ...t(5, 'vpn'), action: 'remove-roles' as const, rolesToRemove: ['User'] },
    ];
    const r = simulateImport(accounts, tickets);
    expect(r.changed).toBe(3);
    expect(r.accounts.map((a) => [a.id, a.status, a.roles.join('+')])).toEqual([
      ['ehr:u2', 'disabled', 'Scheduler+Billing Coder'],
      ['m365:u3', 'active', 'User'],
      ['crm:u4', 'active', 'Agent'],
      ['vpn:u5', 'disabled', ''],
    ]);
    expect(accounts[0]?.status).toBe('active'); // input untouched
  });
});

describe('loopStats and overdue', () => {
  const base = createTicket(revoked(), 1, AT)!;
  it('counts by status and computes the verified share', () => {
    const list: Ticket[] = [
      { ...base, status: 'open' },
      { ...base, status: 'actioned' },
      { ...base, status: 'verified' },
      { ...base, status: 'failed' },
      { ...base, status: 'verified' },
    ];
    expect(loopStats(list, '2026-12-15')).toEqual({
      total: 5,
      open: 1,
      actioned: 1,
      verified: 2,
      failed: 1,
      overdue: 0,
      closedPct: 40,
    });
    expect(loopStats(list, '2026-12-21').overdue).toBe(2);
    expect(loopStats([], '2026-12-15').closedPct).toBe(100);
  });
  it('actioned tickets are never overdue: they are waiting on the import', () => {
    expect(isOverdue({ ...base, status: 'actioned' }, '2027-01-30')).toBe(false);
    expect(isOverdue({ ...base, status: 'open' }, base.dueDate)).toBe(false);
  });
});
