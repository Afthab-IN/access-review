import { describe, expect, it } from 'vitest';
import type { AccountFinding } from './analysis';
import { assignReviewer, buildItems, delegateItems, inScope, previewScope } from './campaign';
import { CAST } from './catalog';
import { account, item, person } from './fixtures.test-helpers';
import type { Account, Correlation, Flag, Identity } from './types';

const people: Identity[] = [
  person(CAST.ceo, 'Evelyn', 'Castellano', { department: 'Leadership' }),
  person(CAST.compliance, 'Simone', 'Duvall', { department: 'Leadership' }),
  person(CAST.itDirector, 'Rosa', 'Delgado', { department: 'IT' }),
  person(CAST.frontDeskManager, 'Gloria', 'Benitez', { managerId: CAST.ceo }),
  person(CAST.coo, 'Lillian', 'Brandt', { department: 'Leadership' }),
  person('M1', 'Mia', 'Manager', { managerId: CAST.frontDeskManager }),
  person('S1', 'Sam', 'Staff', { managerId: 'M1' }),
  person('S2', 'Sue', 'Orphaned', { managerId: 'GONE' }),
  person('GONE', 'Gone', 'Person', { status: 'terminated', endDate: '2026-01-01' }),
];
const ids = new Map(people.map((p) => [p.id, p]));
const ctx = { identities: ids, owners: {} as Record<string, string> };

function finding(
  a: Account,
  identity: Identity | null,
  cls: Correlation['accountClass'] = 'human',
  flags: Flag[] = [],
): AccountFinding {
  return {
    account: a,
    identity,
    flags,
    correlation: {
      accountId: a.id,
      identityId: identity?.id ?? null,
      confidence: identity ? 1 : 0,
      band: identity ? 'high' : 'none',
      method: identity ? 'email' : 'none',
      accountClass: cls,
      candidates: [],
      ambiguous: false,
      reasons: [],
    },
  };
}

describe('assignReviewer', () => {
  it("sends a person's ordinary access to their manager", () => {
    expect(assignReviewer(finding(account('m365', 's1'), ids.get('S1')!), ctx)).toEqual({
      reviewerId: 'M1',
      assignment: 'manager',
    });
  });
  it('falls back to the department head when the manager has left', () => {
    expect(assignReviewer(finding(account('m365', 's2'), ids.get('S2')!), ctx)).toEqual({
      reviewerId: CAST.frontDeskManager,
      assignment: 'department-head',
    });
  });
  it('sends privileged access to the app owner', () => {
    const a = account('m365', 's1', { roles: ['Global Administrator'] });
    expect(assignReviewer(finding(a, ids.get('S1')!), ctx)).toEqual({
      reviewerId: CAST.itDirector,
      assignment: 'app-owner',
    });
  });
  it('sends shared, service and orphaned accounts to the app owner', () => {
    expect(assignReviewer(finding(account('ehr', 'frontdesk2'), null, 'shared'), ctx)).toEqual({
      reviewerId: CAST.coo,
      assignment: 'app-owner',
    });
    expect(assignReviewer(finding(account('m365', 'x'), null, 'orphan'), ctx).assignment).toBe('app-owner');
  });
  it('never lets the app owner review their own privileged access', () => {
    const a = account('m365', 'rosa', { roles: ['Global Administrator'] });
    expect(assignReviewer(finding(a, ids.get(CAST.itDirector)!), ctx)).toEqual({
      reviewerId: CAST.compliance,
      assignment: 'escalation',
    });
  });
  it('escalates past the compliance officer when she is the subject', () => {
    const a = account('m365', 'simone', { roles: ['Global Administrator'] });
    const own = {
      ...ctx,
      identities: new Map([
        ...ids,
        [CAST.itDirector, { ...ids.get(CAST.itDirector)!, status: 'terminated' as const }],
      ]),
    };
    expect(assignReviewer(finding(a, ids.get(CAST.compliance)!), own)).toEqual({
      reviewerId: CAST.ceo,
      assignment: 'escalation',
    });
  });
  it('treats the owner of a shared account as its subject', () => {
    const a = account('m365', 'frontdesk', { roles: ['Shared Mailbox'] });
    const owned = { ...ctx, owners: { [a.id]: CAST.itDirector } };
    expect(assignReviewer(finding(a, null, 'shared'), owned).reviewerId).toBe(CAST.compliance);
  });
});

describe('scope and items', () => {
  const findings = [
    finding(account('m365', 's1'), ids.get('S1')!),
    finding(account('m365', 'adm', { roles: ['Global Administrator'] }), ids.get('S1')!),
    finding(account('ehr', 's1', { roles: ['Scheduler'] }), ids.get('S1')!),
    finding(account('m365', 'off', { status: 'disabled' }), ids.get('S1')!),
    finding(account('m365', 'risky'), ids.get('S2')!, 'human', [
      { code: 'dormant', severity: 'high', detail: '' },
    ]),
    finding(account('m365', 'mailbox'), null, 'shared'),
  ];
  it('excludes disabled accounts and apps outside scope', () => {
    const items = buildItems({ id: 'C1', scopeAppIds: ['m365'], scope: 'all' }, findings, ctx);
    expect(items.map((i) => i.accountId)).toEqual(['m365:adm', 'm365:mailbox', 'm365:risky', 'm365:s1']);
    expect(items.map((i) => i.id)).toEqual(['C1-0001', 'C1-0002', 'C1-0003', 'C1-0004']);
    expect(items.every((i) => i.decision === null && i.delegatedFromId === null)).toBe(true);
  });
  it('the focused scope keeps only privileged, high-risk and non-person accounts', () => {
    expect(inScope(findings[0]!, { scopeAppIds: ['m365'], scope: 'privileged-and-flagged' })).toBe(false);
    const items = buildItems(
      { id: 'C2', scopeAppIds: ['m365', 'ehr'], scope: 'privileged-and-flagged' },
      findings,
      ctx,
    );
    expect(items.map((i) => i.accountId)).toEqual(['m365:adm', 'm365:mailbox', 'm365:risky']);
    expect(items[0]?.privileged).toBe(true);
  });
  it('previews workload by rule and app', () => {
    const p = previewScope(
      buildItems({ id: 'C1', scopeAppIds: ['m365', 'ehr'], scope: 'all' }, findings, ctx),
    );
    expect(p).toMatchObject({ items: 5, privileged: 1, flagged: 1 });
    expect(p.byRule).toEqual({ manager: 2, 'department-head': 1, 'app-owner': 2, escalation: 0 });
    expect(p.byApp).toEqual({ m365: 4, ehr: 1 });
    expect(p.reviewers).toBe(3);
  });
});

describe('delegateItems', () => {
  const list = [
    item('a', { reviewerId: 'M1', identityId: 'S1' }),
    item('b', { reviewerId: 'M1', identityId: 'S2' }),
    item('c', {
      reviewerId: 'M1',
      identityId: 'S2',
      decision: {
        kind: 'certify',
        removeRoles: [],
        reason: '',
        decidedBy: 'M1',
        decidedAt: 't',
        exception: false,
      },
    }),
    item('d', { reviewerId: 'OTHER', identityId: 'S2' }),
  ];
  it('moves pending items and skips the delegate’s own access', () => {
    const r = delegateItems(list, 'M1', 'S1', ids);
    expect(r.delegated.map((i) => i.id)).toEqual(['b']);
    expect(r.delegated[0]).toMatchObject({ reviewerId: 'S1', delegatedFromId: 'M1' });
    expect(Object.fromEntries(r.skipped.map((s) => [s.item.id, s.reason]))).toEqual({
      a: 'Sam would review their own access',
      c: 'Already decided',
      d: 'Not assigned to you',
    });
  });
  it('keeps the original delegator through a second hop', () => {
    const r = delegateItems(
      [item('x', { reviewerId: 'S1', delegatedFromId: 'M1', identityId: 'S2' })],
      'S1',
      CAST.ceo,
      ids,
    );
    expect(r.delegated[0]?.delegatedFromId).toBe('M1');
  });
  it('rejects a leaver or yourself as delegate', () => {
    expect(() => delegateItems(list, 'M1', 'GONE', ids)).toThrow(/active/);
    expect(() => delegateItems(list, 'M1', 'M1', ids)).toThrow(/other than yourself/);
  });
});
