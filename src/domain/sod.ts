import type { Account, HeldEntitlement, SodConflict, SodRule } from './types';

function holds(held: HeldEntitlement[], side: SodRule['left']): HeldEntitlement[] {
  return held.filter((h) => side.some((e) => e.appId === h.appId && e.role === h.role));
}

/** Active entitlements per HR identity, gathered across every application. */
export function entitlementsByIdentity(
  accounts: Account[],
  ownerOf: (accountId: string) => string | null,
): Map<string, HeldEntitlement[]> {
  const out = new Map<string, HeldEntitlement[]>();
  for (const a of accounts) {
    if (a.status !== 'active') continue;
    const who = ownerOf(a.id);
    if (!who) continue;
    const list = out.get(who) ?? [];
    for (const role of a.roles) list.push({ appId: a.appId, role, accountId: a.id });
    out.set(who, list);
  }
  return out;
}

/**
 * A conflict exists when one person holds at least one entitlement from each side of a rule,
 * whether in one account or spread across several accounts and applications.
 */
export function detectSod(held: Map<string, HeldEntitlement[]>, rules: SodRule[]): SodConflict[] {
  const out: SodConflict[] = [];
  for (const [identityId, list] of held) {
    for (const rule of rules) {
      const left = holds(list, rule.left);
      const right = holds(list, rule.right);
      if (left.length && right.length) out.push({ ruleId: rule.id, identityId, left, right });
    }
  }
  return out.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.identityId.localeCompare(b.identityId));
}

/** What a reviewer would have to remove to resolve the conflict (the smaller side). */
export function resolutionOptions(c: SodConflict): HeldEntitlement[][] {
  return c.left.length <= c.right.length ? [c.left, c.right] : [c.right, c.left];
}
