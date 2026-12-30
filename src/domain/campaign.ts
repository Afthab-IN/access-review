import { APP_BY_ID, DEPARTMENT_HEADS, ESCALATION_CHAIN } from './catalog';
import type { AccountFinding } from './analysis';
import { hasHighRisk } from './flags';
import type { AppId, AssignmentRule, Campaign, Identity, ReviewItem } from './types';

export interface ReviewerContext {
  identities: Map<string, Identity>;
  /** Named owners of shared and service accounts. */
  owners: Record<string, string>;
}

function usable(id: string | null | undefined, subjectId: string | null, ctx: ReviewerContext): id is string {
  if (!id || id === subjectId) return false;
  return ctx.identities.get(id)?.status === 'active';
}

/**
 * Who reviews an account, and why:
 * - privileged or non-person accounts (shared, service, external, orphaned) go to the app owner;
 * - everyone else goes to their manager, then their department head;
 * - nobody ever reviews their own access: if the chosen reviewer is the subject (or has left),
 *   the item moves down the chain and finally to the escalation chain.
 */
export function assignReviewer(
  finding: AccountFinding,
  ctx: ReviewerContext,
): { reviewerId: string; assignment: AssignmentRule } {
  const app = APP_BY_ID[finding.account.appId];
  const subject = finding.identity;
  const subjectId = subject?.id ?? ctx.owners[finding.account.id] ?? null;
  const privileged = finding.account.roles.some((r) => app.privilegedRoles.includes(r));
  const chain: { id: string | null | undefined; rule: AssignmentRule }[] = [];
  if (!subject || privileged || finding.correlation.accountClass !== 'human') {
    chain.push({ id: app.ownerId, rule: 'app-owner' });
  } else {
    chain.push({ id: subject.managerId, rule: 'manager' });
    chain.push({ id: DEPARTMENT_HEADS[subject.department], rule: 'department-head' });
    chain.push({ id: app.ownerId, rule: 'app-owner' });
  }
  for (const e of ESCALATION_CHAIN) chain.push({ id: e, rule: 'escalation' });
  for (const c of chain) if (usable(c.id, subjectId, ctx)) return { reviewerId: c.id, assignment: c.rule };
  throw new Error(`No eligible reviewer for ${finding.account.id}`);
}

export function subjectLabel(f: AccountFinding): string {
  if (f.identity) return `${f.identity.firstName} ${f.identity.lastName}`;
  return f.account.displayName ?? f.account.email ?? f.account.username;
}

export function inScope(f: AccountFinding, campaign: Pick<Campaign, 'scopeAppIds' | 'scope'>): boolean {
  if (f.account.status !== 'active') return false;
  if (!campaign.scopeAppIds.includes(f.account.appId)) return false;
  if (campaign.scope === 'all') return true;
  const app = APP_BY_ID[f.account.appId];
  const privileged = f.account.roles.some((r) => app.privilegedRoles.includes(r));
  return privileged || hasHighRisk(f.flags) || f.correlation.accountClass !== 'human';
}

/** Builds the review items for a campaign from a point-in-time analysis. */
export function buildItems(
  campaign: Pick<Campaign, 'id' | 'scopeAppIds' | 'scope'>,
  findings: AccountFinding[],
  ctx: ReviewerContext,
): ReviewItem[] {
  const items: ReviewItem[] = [];
  let n = 0;
  const ordered = [...findings].sort((a, b) => a.account.id.localeCompare(b.account.id));
  for (const f of ordered) {
    if (!inScope(f, campaign)) continue;
    const app = APP_BY_ID[f.account.appId];
    const { reviewerId, assignment } = assignReviewer(f, ctx);
    n += 1;
    items.push({
      id: `${campaign.id}-${String(n).padStart(4, '0')}`,
      campaignId: campaign.id,
      accountId: f.account.id,
      appId: f.account.appId,
      identityId: f.identity?.id ?? null,
      subject: subjectLabel(f),
      accountClass: f.correlation.accountClass,
      roles: [...f.account.roles],
      flags: f.flags.map((x) => ({ ...x })),
      privileged: f.account.roles.some((r) => app.privilegedRoles.includes(r)),
      lastLogin: f.account.lastLogin,
      reviewerId,
      assignment,
      delegatedFromId: null,
      decision: null,
    });
  }
  return items;
}

export interface ScopePreview {
  items: number;
  reviewers: number;
  privileged: number;
  flagged: number;
  byRule: Record<AssignmentRule, number>;
  byApp: Partial<Record<AppId, number>>;
}

export function previewScope(items: ReviewItem[]): ScopePreview {
  const byRule: Record<AssignmentRule, number> = {
    manager: 0,
    'department-head': 0,
    'app-owner': 0,
    escalation: 0,
  };
  const byApp: Partial<Record<AppId, number>> = {};
  for (const i of items) {
    byRule[i.assignment] += 1;
    byApp[i.appId] = (byApp[i.appId] ?? 0) + 1;
  }
  return {
    items: items.length,
    reviewers: new Set(items.map((i) => i.reviewerId)).size,
    privileged: items.filter((i) => i.privileged).length,
    flagged: items.filter((i) => hasHighRisk(i.flags)).length,
    byRule,
    byApp,
  };
}

export interface DelegationResult {
  delegated: ReviewItem[];
  skipped: { item: ReviewItem; reason: string }[];
}

/**
 * Hands pending items from one reviewer to another. Guardrails: the delegate must be an active
 * person other than the current reviewer, and is never given an item about their own access.
 */
export function delegateItems(
  items: ReviewItem[],
  fromId: string,
  toId: string,
  identities: Map<string, Identity>,
): DelegationResult {
  const to = identities.get(toId);
  if (!to || to.status !== 'active') throw new Error('The delegate must be an active member of staff.');
  if (toId === fromId) throw new Error('Choose someone other than yourself.');
  const delegated: ReviewItem[] = [];
  const skipped: DelegationResult['skipped'] = [];
  for (const item of items) {
    if (item.reviewerId !== fromId) skipped.push({ item, reason: 'Not assigned to you' });
    else if (item.decision) skipped.push({ item, reason: 'Already decided' });
    else if (item.identityId === toId)
      skipped.push({ item, reason: `${to.firstName} would review their own access` });
    else delegated.push({ ...item, reviewerId: toId, delegatedFromId: item.delegatedFromId ?? fromId });
  }
  return { delegated, skipped };
}
