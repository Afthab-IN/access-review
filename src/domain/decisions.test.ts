import { describe, expect, it } from 'vitest';
import { BULK_LIMIT, canUndo, makeDecision, planBulk, reasonRequired, validateDecision } from './decisions';
import { item } from './fixtures.test-helpers';
import type { Ticket } from './types';

const high = [{ code: 'terminated-active' as const, severity: 'critical' as const, detail: '' }];
const AT = '2026-12-15T10:00';

describe('validateDecision', () => {
  it('accepts a plain certify on a clean item without a reason', () => {
    expect(validateDecision(item('a'), { kind: 'certify', reason: '' }, 'R1')).toEqual([]);
  });
  it('requires a reason for every decision on privileged access', () => {
    const p = item('a', { privileged: true });
    expect(reasonRequired(p, 'certify')).toMatch(/Privileged/);
    expect(validateDecision(p, { kind: 'revoke', reason: 'too short' }, 'R1')).toEqual([
      'Write a reason of at least 12 characters.',
    ]);
    expect(validateDecision(p, { kind: 'certify', reason: 'On call admin for the EHR' }, 'R1')).toEqual([]);
  });
  it('requires a reason to keep access that has a high-risk flag, but not to revoke it', () => {
    const r = item('a', { flags: high });
    expect(validateDecision(r, { kind: 'certify', reason: '' }, 'R1')).toHaveLength(1);
    expect(validateDecision(r, { kind: 'revoke', reason: '' }, 'R1')).toEqual([]);
  });
  it('ignores whitespace when measuring the reason', () => {
    expect(
      validateDecision(item('a', { privileged: true }), { kind: 'certify', reason: '   abc        ' }, 'R1'),
    ).toHaveLength(1);
  });
  it('blocks the wrong reviewer, self-review and double decisions', () => {
    expect(validateDecision(item('a'), { kind: 'certify', reason: '' }, 'R2')).toContain(
      'Only the assigned reviewer can decide this item.',
    );
    expect(
      validateDecision(item('a', { reviewerId: 'P-a' }), { kind: 'certify', reason: '' }, 'P-a'),
    ).toContain('You cannot review your own access.');
    const done = item('a', { decision: makeDecision(item('a'), { kind: 'certify', reason: '' }, 'R1', AT) });
    expect(validateDecision(done, { kind: 'revoke', reason: '' }, 'R1')).toContain(
      'A decision is already recorded for this item.',
    );
  });
  it('modify must remove a strict, non-empty subset of held roles', () => {
    const m = item('a', { roles: ['Scheduler', 'Billing Coder'] });
    const v = (removeRoles: string[]) =>
      validateDecision(m, { kind: 'modify', reason: 'Moved to care team', removeRoles }, 'R1');
    expect(v(['Billing Coder'])).toEqual([]);
    expect(v([])).toContain('Choose at least one role to remove.');
    expect(v(['Physician'])).toContain('You can only remove roles the account holds.');
    expect(v(['Scheduler', 'Billing Coder'])).toContain('Removing every role is a revoke, not a modify.');
    expect(
      validateDecision(m, { kind: 'modify', reason: '', removeRoles: ['Billing Coder'] }, 'R1'),
    ).toHaveLength(1);
  });
});

describe('makeDecision', () => {
  it('marks a certify on a high-risk item as an exception', () => {
    const d = makeDecision(
      item('a', { flags: high }),
      { kind: 'certify', reason: '  Approved under the BAA  ' },
      'R1',
      AT,
    );
    expect(d).toEqual({
      kind: 'certify',
      removeRoles: [],
      reason: 'Approved under the BAA',
      decidedBy: 'R1',
      decidedAt: AT,
      exception: true,
    });
  });
  it('a revoke is never an exception and keeps no removeRoles', () => {
    const d = makeDecision(
      item('a', { flags: high }),
      { kind: 'revoke', reason: '', removeRoles: ['User'] },
      'R1',
      AT,
    );
    expect(d.exception).toBe(false);
    expect(d.removeRoles).toEqual([]);
  });
  it('throws with every validation error', () => {
    expect(() =>
      makeDecision(item('a', { privileged: true }), { kind: 'certify', reason: '' }, 'R2', AT),
    ).toThrow(/assigned reviewer.*reason/);
  });
});

describe('planBulk', () => {
  const list = [
    item('clean1'),
    item('clean2'),
    item('priv', { privileged: true }),
    item('risky', { flags: high }),
    item('medium', { flags: [{ code: 'dormant', severity: 'medium', detail: '' }] }),
    item('other', { reviewerId: 'R2' }),
  ];
  it('bulk certify only takes clean, non-privileged items assigned to the actor', () => {
    const p = planBulk(list, 'certify', 'R1');
    expect(p.eligible.map((i) => i.id)).toEqual(['clean1', 'clean2', 'medium']);
    expect(Object.fromEntries(p.skipped.map((s) => [s.item.id, s.reason]))).toEqual({
      priv: 'Privileged: decide individually with a reason',
      risky: 'High-risk flag: decide individually',
      other: 'Not assigned to you',
    });
  });
  it('bulk revoke accepts risky and privileged items but needs a reason', () => {
    expect(planBulk(list, 'revoke', 'R1', 'short').eligible).toEqual([]);
    expect(planBulk(list, 'revoke', 'R1', 'Clinic closed in November').eligible.map((i) => i.id)).toEqual([
      'clean1',
      'clean2',
      'priv',
      'risky',
      'medium',
    ]);
  });
  it(`caps one bulk action at ${BULK_LIMIT} items`, () => {
    const many = Array.from({ length: BULK_LIMIT + 7 }, (_, k) => item(`i${k}`));
    const p = planBulk(many, 'certify', 'R1');
    expect(p.eligible).toHaveLength(BULK_LIMIT);
    expect(p.skipped).toHaveLength(7);
    expect(p.skipped[0]?.reason).toMatch(/limit/);
  });
});

describe('canUndo', () => {
  const decided = item('a', { decision: makeDecision(item('a'), { kind: 'revoke', reason: '' }, 'R1', AT) });
  const ticket = (status: Ticket['status']) => ({ status }) as Ticket;
  it('allows undo until IT acts on the ticket, never after close', () => {
    expect(canUndo(decided, undefined, false)).toBe(true);
    expect(canUndo(decided, ticket('open'), false)).toBe(true);
    expect(canUndo(decided, ticket('actioned'), false)).toBe(false);
    expect(canUndo(decided, ticket('open'), true)).toBe(false);
    expect(canUndo(item('b'), undefined, false)).toBe(false);
  });
});
