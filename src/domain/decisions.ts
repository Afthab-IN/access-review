import { hasHighRisk } from './flags';
import type { Decision, DecisionKind, ISOStamp, ReviewItem, Ticket } from './types';

export const MIN_REASON = 12;
export const BULK_LIMIT = 50;

export interface DecisionInput {
  kind: DecisionKind;
  reason: string;
  /** For modify: roles to remove. */
  removeRoles?: string[];
}

/** Whether this decision needs a written reason, and why. */
export function reasonRequired(item: ReviewItem, kind: DecisionKind): string | null {
  if (item.privileged) return 'Privileged access needs a written reason for every decision.';
  if (kind === 'modify') return 'Say what changes and why.';
  if (kind === 'certify' && hasHighRisk(item.flags)) {
    return 'Keeping access with a high-risk flag is an exception and needs a written reason.';
  }
  return null;
}

export function validateDecision(item: ReviewItem, input: DecisionInput, actorId: string): string[] {
  const errors: string[] = [];
  if (item.decision) errors.push('A decision is already recorded for this item.');
  if (item.reviewerId !== actorId) errors.push('Only the assigned reviewer can decide this item.');
  if (item.identityId && item.identityId === actorId) errors.push('You cannot review your own access.');
  if (reasonRequired(item, input.kind) && input.reason.trim().length < MIN_REASON) {
    errors.push(`Write a reason of at least ${MIN_REASON} characters.`);
  }
  if (input.kind === 'modify') {
    const remove = input.removeRoles ?? [];
    if (remove.length === 0) errors.push('Choose at least one role to remove.');
    if (remove.some((r) => !item.roles.includes(r)))
      errors.push('You can only remove roles the account holds.');
    if (remove.length >= item.roles.length) errors.push('Removing every role is a revoke, not a modify.');
  }
  return errors;
}

export function makeDecision(
  item: ReviewItem,
  input: DecisionInput,
  actorId: string,
  at: ISOStamp,
): Decision {
  const errors = validateDecision(item, input, actorId);
  if (errors.length) throw new Error(errors.join(' '));
  return {
    kind: input.kind,
    removeRoles: input.kind === 'modify' ? [...(input.removeRoles ?? [])] : [],
    reason: input.reason.trim(),
    decidedBy: actorId,
    decidedAt: at,
    exception: input.kind === 'certify' && hasHighRisk(item.flags),
  };
}

export interface BulkPlan {
  eligible: ReviewItem[];
  skipped: { item: ReviewItem; reason: string }[];
}

/**
 * Bulk actions with guardrails. Bulk certify only ever touches clean, non-privileged items that are
 * assigned to the actor; anything risky needs individual attention. Bulk revoke needs one shared
 * reason. Both are capped so a reviewer cannot rubber-stamp a whole campaign in one click.
 */
export function planBulk(
  items: ReviewItem[],
  kind: 'certify' | 'revoke',
  actorId: string,
  reason = '',
): BulkPlan {
  const eligible: ReviewItem[] = [];
  const skipped: BulkPlan['skipped'] = [];
  for (const item of items) {
    let why: string | null = null;
    if (item.decision) why = 'Already decided';
    else if (item.reviewerId !== actorId) why = 'Not assigned to you';
    else if (item.identityId === actorId) why = 'Your own access';
    else if (kind === 'certify' && item.privileged) why = 'Privileged: decide individually with a reason';
    else if (kind === 'certify' && hasHighRisk(item.flags)) why = 'High-risk flag: decide individually';
    else if (kind === 'revoke' && reason.trim().length < MIN_REASON) why = 'Reason too short';
    else if (eligible.length >= BULK_LIMIT) why = `Over the ${BULK_LIMIT}-item limit for one bulk action`;
    if (why) skipped.push({ item, reason: why });
    else eligible.push(item);
  }
  return { eligible, skipped };
}

/** A decision can be withdrawn until IT has acted on the resulting ticket. */
export function canUndo(item: ReviewItem, ticket: Ticket | undefined, campaignClosed: boolean): boolean {
  if (!item.decision || campaignClosed) return false;
  return !ticket || ticket.status === 'open';
}
