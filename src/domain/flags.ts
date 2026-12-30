import { BASELINE, FLAG_INFO, SEVERITY_RANK, SOD_RULES } from './catalog';
import { daysBetween } from './dates';
import { domainOf } from './names';
import { ORG_DOMAIN } from './catalog';
import type { Account, AppDef, Correlation, Flag, FlagCode, Identity, Severity, SodConflict } from './types';

export const DORMANT_DAYS = 90;

export interface FlagContext {
  asOf: string;
  identity: Identity | null;
  correlation: Correlation;
  app: AppDef;
  /** SoD conflicts for the matched identity. */
  conflicts: SodConflict[];
  /** Named owner for a shared or service account. */
  ownerId: string | null;
}

function flag(code: FlagCode, detail: string, severity?: Severity): Flag {
  return { code, severity: severity ?? FLAG_INFO[code].severity, detail };
}

export function isDormant(account: Account, asOf: string): boolean {
  if (account.lastLogin) return daysBetween(account.lastLogin, asOf) > DORMANT_DAYS;
  return daysBetween(account.createdAt, asOf) > DORMANT_DAYS;
}

export function privilegedRoles(account: Account, app: AppDef): string[] {
  return account.roles.filter((r) => app.privilegedRoles.includes(r));
}

/** Every anomaly on one account. Disabled accounts carry no flags: they grant no access. */
export function flagsFor(account: Account, ctx: FlagContext): Flag[] {
  if (account.status !== 'active') return [];
  const { identity, correlation, app, asOf } = ctx;
  const out: Flag[] = [];
  const priv = privilegedRoles(account, app);

  if (identity?.status === 'terminated' && identity.endDate) {
    out.push(flag('terminated-active', `Left on ${identity.endDate}; account still active.`));
    if (account.lastLogin && account.lastLogin > identity.endDate) {
      const d = daysBetween(identity.endDate, account.lastLogin);
      out.push(
        flag(
          'post-termination-login',
          `Signed in on ${account.lastLogin}, ${d} day${d === 1 ? '' : 's'} after leaving.`,
        ),
      );
    }
  }
  if (
    identity?.status === 'active' &&
    identity.type === 'contractor' &&
    identity.endDate &&
    identity.endDate < asOf
  ) {
    out.push(flag('contract-ended', `Contract ended ${identity.endDate}.`));
  }

  if (correlation.accountClass === 'orphan') {
    const best = correlation.candidates[0];
    out.push(
      flag(
        'orphaned',
        best
          ? `Closest HR record scores ${(best.score * 100).toFixed(0)}%${correlation.ambiguous ? ' and is ambiguous' : ''}.`
          : 'Nothing in the HR roster resembles this account.',
      ),
    );
  }

  const domain = domainOf(account.email);
  if (domain && domain !== ORG_DOMAIN) {
    out.push(flag('external', `Address at ${domain}.`, priv.length ? 'critical' : undefined));
  }

  if (correlation.accountClass === 'shared') out.push(flag('shared', 'Used by more than one person.'));
  if (correlation.accountClass === 'service') out.push(flag('service', 'Integration or automation account.'));
  if ((correlation.accountClass === 'shared' || correlation.accountClass === 'service') && !ctx.ownerId) {
    out.push(flag('unowned', 'No named owner on file.'));
  }

  for (const c of ctx.conflicts) {
    const mine = [...c.left, ...c.right].filter((e) => e.accountId === account.id);
    if (mine.length === 0) continue;
    const rule = SOD_RULES.find((r) => r.id === c.ruleId);
    out.push(flag('sod-conflict', `${c.ruleId}: ${rule?.title ?? ''}.`, rule?.severity));
  }

  if (identity && correlation.accountClass === 'human') {
    const allowed = BASELINE[identity.department][account.appId] ?? [];
    const outside = account.roles.filter((r) => !allowed.includes(r));
    if (outside.length) {
      const prev = identity.transfer ? (BASELINE[identity.transfer.fromDepartment][account.appId] ?? []) : [];
      const kept = outside.filter((r) => prev.includes(r));
      const other = outside.filter((r) => !prev.includes(r));
      if (kept.length && identity.transfer) {
        out.push(
          flag(
            'transfer-creep',
            `${kept.join(', ')} kept from ${identity.transfer.fromDepartment} (moved ${identity.transfer.date}).`,
          ),
        );
      }
      if (other.length) {
        out.push(flag('out-of-role', `${other.join(', ')} is not expected for ${identity.department}.`));
      }
    }
  }

  if (isDormant(account, asOf)) {
    out.push(
      flag(
        'dormant',
        account.lastLogin
          ? `Last sign-in ${account.lastLogin}, ${daysBetween(account.lastLogin, asOf)} days ago.`
          : `Never signed in since creation on ${account.createdAt}.`,
        priv.length ? 'high' : undefined,
      ),
    );
  }

  if (priv.length) out.push(flag('privileged', priv.join(', ')));

  if (correlation.band === 'medium' && correlation.method !== 'manual' && correlation.identityId) {
    out.push(flag('weak-match', `Matched at ${(correlation.confidence * 100).toFixed(0)}% confidence.`));
  }

  return out.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
}

export function worstSeverity(flags: Flag[]): Severity | null {
  let best: Severity | null = null;
  for (const f of flags) if (!best || SEVERITY_RANK[f.severity] > SEVERITY_RANK[best]) best = f.severity;
  return best;
}

export function hasHighRisk(flags: Flag[]): boolean {
  return flags.some((f) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK.high);
}
