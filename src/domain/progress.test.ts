import { describe, expect, it } from 'vitest';
import { item } from './fixtures.test-helpers';
import { campaignProgress, reminderLabel, remindersDue, tally } from './progress';
import type { Campaign, Decision, ReviewItem } from './types';

const campaign: Campaign = {
  id: 'C1',
  name: 'Q4',
  scopeAppIds: ['m365'],
  scope: 'all',
  ownerId: 'O',
  startDate: '2026-12-01',
  dueDate: '2026-12-22',
  reminderOffsets: [7, 3, 1, 0],
  reminders: [],
  status: 'active',
  launchedAt: '2026-12-01T09:00',
  closedAt: null,
  signoff: null,
};
const d = (kind: Decision['kind'], exception = false): Decision => ({
  kind,
  removeRoles: kind === 'modify' ? ['X'] : [],
  reason: 'r',
  decidedBy: 'R',
  decidedAt: '2026-12-05T10:00',
  exception,
});
function mk(n: number, decided: number, reviewerId = 'R1'): ReviewItem[] {
  return Array.from({ length: n }, (_, k) =>
    item(`${reviewerId}-${k}`, { reviewerId, decision: k < decided ? d('certify') : null }),
  );
}

describe('tally', () => {
  it('floors the percentage so nearly done never reads as done', () => {
    expect(tally(mk(1000, 999)).pct).toBe(99);
    expect(tally(mk(3, 1)).pct).toBe(33);
    expect(tally(mk(3, 2)).pct).toBe(66);
    expect(tally(mk(3, 3)).pct).toBe(100);
  });
  it('an empty set counts as complete', () => {
    expect(tally([])).toEqual({ total: 0, decided: 0, pending: 0, pct: 100 });
  });
});

describe('campaignProgress', () => {
  it('counts decision kinds and exceptions', () => {
    const items = [
      item('a', { decision: d('certify') }),
      item('b', { decision: d('certify', true) }),
      item('c', { decision: d('revoke') }),
      item('e', { decision: d('modify') }),
      item('f'),
    ];
    const p = campaignProgress(campaign, items, '2026-12-10');
    expect(p).toMatchObject({
      total: 5,
      decided: 4,
      pending: 1,
      pct: 80,
      certified: 2,
      revoked: 1,
      modified: 1,
      exceptions: 1,
    });
  });
  it('computes the time window and the pace needed to finish', () => {
    const p = campaignProgress(campaign, mk(100, 40), '2026-12-15');
    expect(p.daysTotal).toBe(21);
    expect(p.daysElapsed).toBe(14);
    expect(p.daysLeft).toBe(7);
    expect(p.timeElapsed).toBeCloseTo(14 / 21, 6);
    // 60 pending over 8 working days (today counts) = 7.5, rounded up.
    expect(p.requiredPerDay).toBe(8);
  });
  it('is on track while completion keeps within 15 points of elapsed time', () => {
    // 14/21 elapsed = 66.7%; 52% decided is inside the margin, 51% is not.
    expect(campaignProgress(campaign, mk(100, 52), '2026-12-15').state).toBe('on-track');
    expect(campaignProgress(campaign, mk(100, 51), '2026-12-15').state).toBe('at-risk');
  });
  it('reports overdue after the due date and complete when nothing is pending', () => {
    expect(campaignProgress(campaign, mk(10, 9), '2026-12-23').state).toBe('overdue');
    expect(campaignProgress(campaign, mk(10, 10), '2026-12-23').state).toBe('complete');
    expect(campaignProgress(campaign, mk(10, 0), '2026-11-30').state).toBe('not-started');
  });
  it('clamps elapsed days to the window', () => {
    const p = campaignProgress(campaign, mk(10, 0), '2027-01-30');
    expect(p.daysElapsed).toBe(21);
    expect(p.daysLeft).toBeLessThan(0);
    expect(p.requiredPerDay).toBe(10);
  });
  it('lists reviewers slowest first, with delegated-in counts', () => {
    const items = [
      ...mk(4, 4, 'Fast'),
      ...mk(4, 1, 'Slow'),
      item('dx', { reviewerId: 'Slow', delegatedFromId: 'Fast' }),
    ];
    const p = campaignProgress(campaign, items, '2026-12-10');
    expect(p.byReviewer.map((r) => [r.reviewerId, r.pct, r.delegatedIn])).toEqual([
      ['Slow', 20, 1],
      ['Fast', 100, 0],
    ]);
  });
});

describe('remindersDue', () => {
  const items = [...mk(3, 1, 'R1'), ...mk(2, 2, 'R2'), ...mk(5, 0, 'R3')];
  it('sends nothing before the first threshold', () => {
    expect(remindersDue(campaign, items, '2026-12-14')).toEqual([]);
  });
  it('sends the 7-day reminder to reviewers with pending items only, busiest first', () => {
    expect(remindersDue(campaign, items, '2026-12-15')).toEqual([
      { reviewerId: 'R3', offset: 7, pending: 5 },
      { reviewerId: 'R1', offset: 7, pending: 2 },
    ]);
  });
  it('does not resend a threshold already sent, but sends the next one', () => {
    const sent = {
      ...campaign,
      reminders: [{ reviewerId: 'R3', offset: 7, sentAt: '2026-12-15T09:00', pending: 5 }],
    };
    expect(remindersDue(sent, items, '2026-12-16').map((r) => r.reviewerId)).toEqual(['R1']);
    expect(remindersDue(sent, items, '2026-12-19').map((r) => [r.reviewerId, r.offset])).toEqual([
      ['R3', 3],
      ['R1', 3],
    ]);
  });
  it('only uses the most recent threshold when several were skipped', () => {
    expect(remindersDue(campaign, items, '2026-12-21').every((r) => r.offset === 1)).toBe(true);
    expect(remindersDue(campaign, items, '2026-12-22').every((r) => r.offset === 0)).toBe(true);
  });
  it('escalates once after the due date and nothing for a closed campaign', () => {
    expect(remindersDue(campaign, items, '2026-12-23').every((r) => r.offset === -1)).toBe(true);
    expect(remindersDue({ ...campaign, status: 'closed' }, items, '2026-12-15')).toEqual([]);
  });
  it('labels offsets in plain words', () => {
    expect([7, 1, 0, -1].map(reminderLabel)).toEqual([
      '7 days left',
      '1 day left',
      'Due today',
      'Overdue escalation',
    ]);
  });
});
