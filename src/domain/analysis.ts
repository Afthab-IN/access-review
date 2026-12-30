import { APP_BY_ID, SOD_RULES } from './catalog';
import { correlateAll } from './correlate';
import { flagsFor } from './flags';
import { detectSod, entitlementsByIdentity } from './sod';
import type { Account, AppId, Correlation, Flag, FlagCode, Identity, SodConflict } from './types';

export interface AccountFinding {
  account: Account;
  correlation: Correlation;
  identity: Identity | null;
  flags: Flag[];
}

export interface Analysis {
  asOf: string;
  findings: AccountFinding[];
  byAccount: Map<string, AccountFinding>;
  byIdentity: Map<string, AccountFinding[]>;
  conflicts: SodConflict[];
  flagCounts: Record<FlagCode, number>;
}

export interface AnalysisInput {
  identities: Identity[];
  accounts: Account[];
  links: Record<string, string | null>;
  owners: Record<string, string>;
  asOf: string;
}

/** Runs correlation, segregation-of-duties detection and every anomaly rule over the dataset. */
export function analyze(input: AnalysisInput): Analysis {
  const { identities, accounts, links, owners, asOf } = input;
  const corr = correlateAll(accounts, APP_BY_ID, identities, links);
  const idById = new Map(identities.map((p) => [p.id, p]));
  const held = entitlementsByIdentity(accounts, (id) => corr.get(id)?.identityId ?? null);
  const conflicts = detectSod(held, SOD_RULES);
  const conflictsBy = new Map<string, SodConflict[]>();
  for (const c of conflicts) conflictsBy.set(c.identityId, [...(conflictsBy.get(c.identityId) ?? []), c]);

  const findings: AccountFinding[] = [];
  const byAccount = new Map<string, AccountFinding>();
  const byIdentity = new Map<string, AccountFinding[]>();
  const flagCounts = {} as Record<FlagCode, number>;
  for (const account of accounts) {
    const correlation = corr.get(account.id);
    const app = APP_BY_ID[account.appId as AppId];
    if (!correlation || !app) continue;
    const identity = correlation.identityId ? (idById.get(correlation.identityId) ?? null) : null;
    const flags = flagsFor(account, {
      asOf,
      identity,
      correlation,
      app,
      conflicts: identity ? (conflictsBy.get(identity.id) ?? []) : [],
      ownerId: owners[account.id] ?? null,
    });
    const f: AccountFinding = { account, correlation, identity, flags };
    findings.push(f);
    byAccount.set(account.id, f);
    if (identity) byIdentity.set(identity.id, [...(byIdentity.get(identity.id) ?? []), f]);
    for (const fl of flags) flagCounts[fl.code] = (flagCounts[fl.code] ?? 0) + 1;
  }
  return { asOf, findings, byAccount, byIdentity, conflicts, flagCounts };
}
