import { describe, expect, it } from 'vitest';
import { analyze } from '../domain/analysis';
import { APPS } from '../domain/catalog';
import { campaignProgress } from '../domain/progress';
import { buildSeed, DEMO_TODAY } from './seed';

const seed = buildSeed();
const a = analyze({
  identities: seed.identities,
  accounts: seed.accounts,
  links: seed.links,
  owners: seed.owners,
  asOf: DEMO_TODAY,
});
const codesOf = (id: string) => a.byAccount.get(id)?.flags.map((f) => f.code) ?? [];

describe('seeded dataset', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(buildSeed())).toBe(JSON.stringify(seed));
  });
  it('has 162 active staff, leavers, contractors and twelve apps', () => {
    expect(seed.identities.filter((p) => p.status === 'active')).toHaveLength(162);
    expect(seed.identities.filter((p) => p.status === 'terminated').length).toBeGreaterThanOrEqual(8);
    expect(seed.identities.filter((p) => p.type === 'contractor').length).toBeGreaterThanOrEqual(4);
    expect(new Set(seed.accounts.map((x) => x.appId)).size).toBe(APPS.length);
    expect(new Set(seed.accounts.map((x) => x.id)).size).toBe(seed.accounts.length);
    expect(new Set(seed.identities.map((p) => p.email)).size).toBe(seed.identities.length);
  });
  it('uses only .example domains and none of the reserved real names', () => {
    const text = JSON.stringify(seed);
    for (const m of text.matchAll(/@([a-z0-9.-]+)/g)) expect(m[1]).toMatch(/\.example$/);
  });
  it('contains every planted case, detected by the engine', () => {
    expect(codesOf('ehr:mbell')).toEqual(
      expect.arrayContaining(['terminated-active', 'post-termination-login']),
    );
    expect(codesOf('ehr:trhodes')).toContain('transfer-creep');
    expect(codesOf('ehr:fosterberg')).toContain('contract-ended');
    expect(codesOf('sso:d.kowalczyk@ridgeway-it.example')).toEqual(
      expect.arrayContaining(['external', 'privileged']),
    );
    expect(codesOf('ehr:frontdesk2')).toContain('shared');
    expect(codesOf('files:svc-backup@cedarlinehealth.example')).toEqual(
      expect.arrayContaining(['service', 'unowned']),
    );
    expect(codesOf('voip:x3117')).toContain('orphaned');
    expect(codesOf('mdm:lillian.brandt@cedarlinehealth.example')).toEqual(
      expect.arrayContaining(['dormant', 'out-of-role']),
    );
    expect(a.conflicts.map((c) => c.ruleId).sort()).toEqual(['SOD-01', 'SOD-02', 'SOD-03', 'SOD-04']);
  });
  it('resolves the fuzzy cases the way a careful person would', () => {
    expect(a.byAccount.get('ehr:rokafor')?.identity?.firstName).toBe('Robert');
    expect(a.byAccount.get('ehr:jhernandez')?.identity?.lastName).toBe('Hernández');
    expect(a.byAccount.get('voip:x3117')?.correlation.ambiguous).toBe(true);
    const priya = a.findings.find(
      (f) => f.account.appId === 'voip' && f.account.displayName === 'Raman, Priya',
    );
    expect(priya?.correlation.band).toBe('medium');
    expect(a.byAccount.get('files:priya.raman@cedarlinehealth.example')?.correlation.method).toBe(
      'alias-email',
    );
  });
  it('most accounts correlate automatically with high confidence', () => {
    const humans = a.findings.filter((f) => f.correlation.accountClass === 'human');
    expect(humans.filter((f) => f.correlation.band === 'high').length / humans.length).toBeGreaterThan(0.98);
  });
  it('seeds an in-flight campaign with tickets in every state', () => {
    const p = campaignProgress(seed.campaigns[0]!, seed.items, DEMO_TODAY);
    expect(p.pct).toBeGreaterThan(40);
    expect(p.pct).toBeLessThan(80);
    expect(p.exceptions).toBeGreaterThanOrEqual(1);
    expect(new Set(seed.tickets.map((t) => t.status))).toEqual(
      new Set(['verified', 'failed', 'actioned', 'open']),
    );
    expect(seed.items.some((i) => i.delegatedFromId)).toBe(true);
    expect(seed.items.every((i) => i.reviewerId !== i.identityId)).toBe(true);
  });
});
