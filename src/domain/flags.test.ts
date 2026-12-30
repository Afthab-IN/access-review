import { describe, expect, it } from 'vitest';
import { APP_BY_ID } from './catalog';
import { flagsFor, hasHighRisk, isDormant, worstSeverity, type FlagContext } from './flags';
import { account, person } from './fixtures.test-helpers';
import type { Account, Correlation, FlagCode, Identity, SodConflict } from './types';

const ASOF = '2026-12-15';
const human = (identityId: string | null, p: Partial<Correlation> = {}): Correlation => ({
  accountId: 'a',
  identityId,
  confidence: 1,
  band: 'high',
  method: 'email',
  accountClass: 'human',
  candidates: [],
  ambiguous: false,
  reasons: [],
  ...p,
});

function codes(a: Account, identity: Identity | null, extra: Partial<FlagContext> = {}): FlagCode[] {
  return flagsFor(a, {
    asOf: ASOF,
    identity,
    correlation: human(identity?.id ?? null),
    app: APP_BY_ID[a.appId],
    conflicts: [],
    ownerId: null,
    ...extra,
  }).map((f) => f.code);
}

const fd = person('P1', 'Marcus', 'Bell');

describe('flagsFor', () => {
  it('a clean, in-role, recently used account has no flags', () => {
    expect(codes(account('ehr', 'mbell', { roles: ['Scheduler'] }), fd)).toEqual([]);
  });

  it('disabled accounts carry no flags at all', () => {
    const left = person('P1', 'Marcus', 'Bell', { status: 'terminated', endDate: '2026-10-31' });
    expect(codes(account('ehr', 'mbell', { roles: ['Scheduler'], status: 'disabled' }), left)).toEqual([]);
  });

  it('flags a leaver whose account is still active, and a sign-in after leaving', () => {
    const left = person('P1', 'Marcus', 'Bell', { status: 'terminated', endDate: '2026-10-31' });
    expect(codes(account('ehr', 'mbell', { roles: ['Scheduler'], lastLogin: '2026-10-30' }), left)).toEqual([
      'terminated-active',
    ]);
    const f = flagsFor(account('ehr', 'mbell', { roles: ['Scheduler'], lastLogin: '2026-11-04' }), {
      asOf: ASOF,
      identity: left,
      correlation: human('P1'),
      app: APP_BY_ID.ehr,
      conflicts: [],
      ownerId: null,
    });
    expect(f.map((x) => x.code)).toEqual(['terminated-active', 'post-termination-login']);
    expect(f[1]?.detail).toContain('4 days after leaving');
    expect(f.every((x) => x.severity === 'critical')).toBe(true);
  });

  it('flags a contractor whose contract has ended but not one still under contract', () => {
    const ended = person('P2', 'Felix', 'Osterberg', {
      type: 'contractor',
      department: 'Clinical',
      endDate: '2026-11-30',
    });
    const current = { ...ended, endDate: '2027-03-31' };
    expect(codes(account('ehr', 'fo', { roles: ['Physician'] }), ended)).toContain('contract-ended');
    expect(codes(account('ehr', 'fo', { roles: ['Physician'] }), current)).not.toContain('contract-ended');
  });

  it('flags orphaned accounts and explains the closest candidate', () => {
    const f = flagsFor(account('claims', 'nce_kmarsh', { roles: ['Claims Specialist'] }), {
      asOf: ASOF,
      identity: null,
      correlation: human(null, {
        accountClass: 'orphan',
        candidates: [{ identityId: 'X', score: 0.62, signals: [] }],
        ambiguous: true,
      }),
      app: APP_BY_ID.claims,
      conflicts: [],
      ownerId: null,
    });
    expect(f[0]).toMatchObject({ code: 'orphaned', severity: 'high' });
    expect(f[0]?.detail).toBe('Closest HR record scores 62% and is ambiguous.');
  });

  it('flags outside-domain addresses, critical when privileged', () => {
    const a = account('sso', 'd@ridgeway-it.example', {
      email: 'd@ridgeway-it.example',
      roles: ['Super Admin'],
    });
    const f = flagsFor(a, {
      asOf: ASOF,
      identity: null,
      correlation: human(null, { accountClass: 'external' }),
      app: APP_BY_ID.sso,
      conflicts: [],
      ownerId: null,
    });
    expect(f.find((x) => x.code === 'external')?.severity).toBe('critical');
    expect(f.map((x) => x.code)).toContain('privileged');
  });

  it('flags shared and service accounts, and unowned ones as high risk', () => {
    const shared = account('m365', 'referrals@x', { roles: ['Shared Mailbox'] });
    const base = { asOf: ASOF, identity: null, app: APP_BY_ID.m365, conflicts: [] };
    const unowned = flagsFor(shared, {
      ...base,
      correlation: human(null, { accountClass: 'shared' }),
      ownerId: null,
    });
    expect(unowned.map((x) => x.code)).toEqual(['unowned', 'shared']);
    const owned = flagsFor(shared, {
      ...base,
      correlation: human(null, { accountClass: 'shared' }),
      ownerId: 'P9',
    });
    expect(owned.map((x) => x.code)).toEqual(['shared']);
    const svc = flagsFor(account('m365', 'svc@x'), {
      ...base,
      correlation: human(null, { accountClass: 'service' }),
      ownerId: 'P9',
    });
    expect(svc.map((x) => x.code)).toEqual(['service']);
  });

  it('distinguishes access kept after a transfer from other out-of-role access', () => {
    const moved = person('P3', 'Tamika', 'Rhodes', {
      department: 'Care Coordination',
      transfer: {
        fromDepartment: 'Billing & Revenue Cycle',
        fromTitle: 'Billing Specialist',
        date: '2026-08-17',
      },
    });
    const f = flagsFor(
      account('ehr', 'trhodes', { roles: ['Care Coordinator', 'Billing Coder', 'EHR Administrator'] }),
      {
        asOf: ASOF,
        identity: moved,
        correlation: human('P3'),
        app: APP_BY_ID.ehr,
        conflicts: [],
        ownerId: null,
      },
    );
    expect(f.find((x) => x.code === 'transfer-creep')?.detail).toBe(
      'Billing Coder kept from Billing & Revenue Cycle (moved 2026-08-17).',
    );
    expect(f.find((x) => x.code === 'out-of-role')?.detail).toContain('EHR Administrator');
    expect(f.find((x) => x.code === 'out-of-role')?.detail).not.toContain('Billing Coder');
  });

  it('does not report out-of-role for non-person accounts', () => {
    const f = codes(account('ehr', 'frontdesk2', { roles: ['Physician'] }), null, {
      correlation: human(null, { accountClass: 'shared' }),
      ownerId: 'P1',
    });
    expect(f).not.toContain('out-of-role');
  });

  it('flags dormant accounts past 90 days, and high when privileged', () => {
    expect(isDormant(account('vpn', 'a', { lastLogin: '2026-09-16' }), ASOF)).toBe(false); // 90 days exactly
    expect(isDormant(account('vpn', 'a', { lastLogin: '2026-09-15' }), ASOF)).toBe(true); // 91 days
    expect(isDormant(account('vpn', 'a', { lastLogin: null, createdAt: '2026-11-20' }), ASOF)).toBe(false);
    expect(isDormant(account('vpn', 'a', { lastLogin: null, createdAt: '2026-01-02' }), ASOF)).toBe(true);
    const it = person('P4', 'Ingrid', 'Solberg', { department: 'HR' });
    const f = flagsFor(account('payroll', 'i', { roles: ['Payroll Admin'], lastLogin: '2026-08-03' }), {
      asOf: ASOF,
      identity: it,
      correlation: human('P4'),
      app: APP_BY_ID.payroll,
      conflicts: [],
      ownerId: null,
    });
    expect(f.find((x) => x.code === 'dormant')?.severity).toBe('high');
  });

  it('flags only the accounts that contribute to a SoD conflict', () => {
    const conflict: SodConflict = {
      ruleId: 'SOD-01',
      identityId: 'P5',
      left: [{ appId: 'ap', role: 'Vendor Maintainer', accountId: 'ap:g' }],
      right: [{ appId: 'ap', role: 'Payment Approver', accountId: 'ap:g' }],
    };
    const g = person('P5', 'Graham', 'Whitfield', { department: 'Finance' });
    expect(
      codes(account('ap', 'g', { roles: ['Vendor Maintainer', 'Payment Approver'] }), g, {
        conflicts: [conflict],
      }),
    ).toContain('sod-conflict');
    expect(codes(account('m365', 'g', { roles: ['User'] }), g, { conflicts: [conflict] })).not.toContain(
      'sod-conflict',
    );
  });

  it('flags medium-confidence automatic matches but not manual ones', () => {
    expect(
      codes(account('voip', 'x1', { roles: ['Extension'] }), fd, {
        correlation: human('P1', { band: 'medium', confidence: 0.86, method: 'name' }),
      }),
    ).toEqual(['weak-match']);
    expect(
      codes(account('voip', 'x1', { roles: ['Extension'] }), fd, {
        correlation: human('P1', { band: 'high', method: 'manual' }),
      }),
    ).toEqual([]);
  });

  it('orders flags by severity, worst first', () => {
    const left = person('P1', 'Marcus', 'Bell', { status: 'terminated', endDate: '2026-10-31' });
    const f = flagsFor(
      account('ehr', 'mbell', { roles: ['Scheduler', 'EHR Administrator'], lastLogin: '2026-06-01' }),
      {
        asOf: ASOF,
        identity: left,
        correlation: human('P1'),
        app: APP_BY_ID.ehr,
        conflicts: [],
        ownerId: null,
      },
    );
    const ranks = f.map((x) => ({ critical: 4, high: 3, medium: 2, low: 1 })[x.severity]);
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
    expect(worstSeverity(f)).toBe('critical');
    expect(hasHighRisk(f)).toBe(true);
    expect(worstSeverity([])).toBeNull();
  });
});
