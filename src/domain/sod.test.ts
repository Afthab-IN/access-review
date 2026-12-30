import { describe, expect, it } from 'vitest';
import { SOD_RULES } from './catalog';
import { account } from './fixtures.test-helpers';
import { detectSod, entitlementsByIdentity, resolutionOptions } from './sod';

const owner = (map: Record<string, string>) => (id: string) => map[id] ?? null;

describe('segregation of duties', () => {
  it('detects both sides held in one account', () => {
    const accts = [account('ap', 'g', { roles: ['Vendor Maintainer', 'Payment Approver'] })];
    const held = entitlementsByIdentity(accts, owner({ 'ap:g': 'P1' }));
    const c = detectSod(held, SOD_RULES);
    expect(c.map((x) => x.ruleId)).toEqual(['SOD-01']);
    expect(c[0]?.left[0]).toEqual({ appId: 'ap', role: 'Vendor Maintainer', accountId: 'ap:g' });
  });

  it('detects a conflict spread across two applications', () => {
    const accts = [
      account('ap', 'v', { roles: ['Vendor Maintainer'] }),
      account('payroll', 'p', { roles: ['Payroll Admin'] }),
    ];
    const c = detectSod(entitlementsByIdentity(accts, owner({ 'ap:v': 'P1', 'payroll:p': 'P1' })), SOD_RULES);
    expect(c.map((x) => x.ruleId)).toEqual(['SOD-05']);
  });

  it('does not combine entitlements of different people', () => {
    const accts = [
      account('ap', 'v', { roles: ['Vendor Maintainer'] }),
      account('ap', 'a', { roles: ['Payment Approver'] }),
    ];
    expect(
      detectSod(entitlementsByIdentity(accts, owner({ 'ap:v': 'P1', 'ap:a': 'P2' })), SOD_RULES),
    ).toEqual([]);
  });

  it('ignores disabled accounts and unmatched accounts', () => {
    const accts = [
      account('ap', 'v', { roles: ['Vendor Maintainer'] }),
      account('ap', 'a', { roles: ['Payment Approver'], status: 'disabled' }),
      account('ap', 'z', { roles: ['Payment Approver'] }),
    ];
    expect(
      detectSod(entitlementsByIdentity(accts, owner({ 'ap:v': 'P1', 'ap:a': 'P1' })), SOD_RULES),
    ).toEqual([]);
  });

  it('a role on only one side is not a conflict', () => {
    const accts = [account('payroll', 'c', { roles: ['Payroll Clerk'] })];
    expect(detectSod(entitlementsByIdentity(accts, owner({ 'payroll:c': 'P1' })), SOD_RULES)).toEqual([]);
  });

  it('reports several rules for one person and orders by rule then person', () => {
    const accts = [
      account('ap', 'g', { roles: ['Vendor Maintainer', 'AP Admin'] }),
      account('payroll', 'g', { roles: ['Payroll Clerk', 'Payroll Admin'] }),
      account('ehr', 'e', { roles: ['EHR Administrator', 'Audit Reviewer'] }),
    ];
    const c = detectSod(
      entitlementsByIdentity(accts, owner({ 'ap:g': 'P2', 'payroll:g': 'P2', 'ehr:e': 'P1' })),
      SOD_RULES,
    );
    expect(c.map((x) => `${x.ruleId}/${x.identityId}`)).toEqual([
      'SOD-01/P2',
      'SOD-02/P2',
      'SOD-04/P1',
      'SOD-05/P2',
    ]);
  });

  it('suggests removing the smaller side first', () => {
    const c = {
      ruleId: 'SOD-01',
      identityId: 'P1',
      left: [{ appId: 'ap' as const, role: 'Vendor Maintainer', accountId: 'a' }],
      right: [
        { appId: 'ap' as const, role: 'Payment Approver', accountId: 'a' },
        { appId: 'ap' as const, role: 'AP Admin', accountId: 'a' },
      ],
    };
    expect(resolutionOptions(c)[0]).toEqual(c.left);
  });
});
