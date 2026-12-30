import { daysBetween } from './dates';
import type { AppId, Campaign, ReminderRecord, ReviewItem } from './types';

/** How far behind the time-elapsed line a campaign can fall before it is "at risk". */
export const AT_RISK_GAP = 0.15;

export type CampaignState = 'not-started' | 'on-track' | 'at-risk' | 'overdue' | 'complete';

export interface Tally {
  total: number;
  decided: number;
  pending: number;
  /** Whole percent, floored, so 99.6% never reads as complete. */
  pct: number;
}

export interface CampaignProgress extends Tally {
  certified: number;
  revoked: number;
  modified: number;
  exceptions: number;
  daysTotal: number;
  daysElapsed: number;
  daysLeft: number;
  /** Share of the review window that has passed, 0 to 1. */
  timeElapsed: number;
  /** Decisions needed per remaining day to finish on time (pending when due today or later). */
  requiredPerDay: number;
  state: CampaignState;
  byReviewer: (Tally & { reviewerId: string; delegatedIn: number })[];
  byApp: (Tally & { appId: AppId })[];
}

export function tally(items: ReviewItem[]): Tally {
  const total = items.length;
  const decided = items.filter((i) => i.decision).length;
  return { total, decided, pending: total - decided, pct: total ? Math.floor((decided / total) * 100) : 100 };
}

export function campaignProgress(campaign: Campaign, items: ReviewItem[], today: string): CampaignProgress {
  const t = tally(items);
  const daysTotal = Math.max(1, daysBetween(campaign.startDate, campaign.dueDate));
  const daysElapsed = Math.min(daysTotal, Math.max(0, daysBetween(campaign.startDate, today)));
  const daysLeft = daysBetween(today, campaign.dueDate);
  const timeElapsed = daysElapsed / daysTotal;
  let state: CampaignState;
  if (t.pending === 0) state = 'complete';
  else if (daysLeft < 0) state = 'overdue';
  else if (today < campaign.startDate) state = 'not-started';
  else if (t.decided / Math.max(1, t.total) < timeElapsed - AT_RISK_GAP) state = 'at-risk';
  else state = 'on-track';

  const reviewers = new Map<string, ReviewItem[]>();
  const apps = new Map<AppId, ReviewItem[]>();
  for (const i of items) {
    reviewers.set(i.reviewerId, [...(reviewers.get(i.reviewerId) ?? []), i]);
    apps.set(i.appId, [...(apps.get(i.appId) ?? []), i]);
  }
  const byReviewer = [...reviewers].map(([reviewerId, list]) => ({
    reviewerId,
    delegatedIn: list.filter((i) => i.delegatedFromId).length,
    ...tally(list),
  }));
  byReviewer.sort(
    (a, b) => a.pct - b.pct || b.pending - a.pending || a.reviewerId.localeCompare(b.reviewerId),
  );
  const byApp = [...apps].map(([appId, list]) => ({ appId, ...tally(list) }));
  byApp.sort((a, b) => a.appId.localeCompare(b.appId));

  return {
    ...t,
    certified: items.filter((i) => i.decision?.kind === 'certify').length,
    revoked: items.filter((i) => i.decision?.kind === 'revoke').length,
    modified: items.filter((i) => i.decision?.kind === 'modify').length,
    exceptions: items.filter((i) => i.decision?.exception).length,
    daysTotal,
    daysElapsed,
    daysLeft,
    timeElapsed,
    requiredPerDay: t.pending === 0 ? 0 : Math.ceil(t.pending / Math.max(1, daysLeft + 1)),
    state,
    byReviewer,
    byApp,
  };
}

export interface ReminderDue {
  reviewerId: string;
  offset: number;
  pending: number;
}

/**
 * Reminders that should go out today. Only the most recent threshold crossed counts, so a reviewer
 * is never sent the 7-day and 3-day reminder on the same morning. After the due date, a single
 * overdue escalation (offset -1) goes out.
 */
export function remindersDue(campaign: Campaign, items: ReviewItem[], today: string): ReminderDue[] {
  if (campaign.status !== 'active') return [];
  const daysLeft = daysBetween(today, campaign.dueDate);
  let offset: number | null;
  if (daysLeft < 0) offset = -1;
  else {
    const crossed = campaign.reminderOffsets.filter((o) => daysLeft <= o);
    offset = crossed.length ? Math.min(...crossed) : null;
  }
  if (offset === null) return [];
  const pending = new Map<string, number>();
  for (const i of items) if (!i.decision) pending.set(i.reviewerId, (pending.get(i.reviewerId) ?? 0) + 1);
  const out: ReminderDue[] = [];
  for (const [reviewerId, count] of pending) {
    const already = campaign.reminders.some(
      (r: ReminderRecord) => r.reviewerId === reviewerId && r.offset === offset,
    );
    if (!already) out.push({ reviewerId, offset, pending: count });
  }
  return out.sort((a, b) => b.pending - a.pending || a.reviewerId.localeCompare(b.reviewerId));
}

export function reminderLabel(offset: number): string {
  if (offset === -1) return 'Overdue escalation';
  if (offset === 0) return 'Due today';
  return `${offset} day${offset === 1 ? '' : 's'} left`;
}
