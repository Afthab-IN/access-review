import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CAST } from '../domain/catalog';
import { AccessReviewDB } from './db';
import * as repo from './repo';

let db: AccessReviewDB;
let n = 0;
const AT = '2026-12-15T10:00';

beforeEach(async () => {
  db = new AccessReviewDB(`test-${n++}`);
  await repo.ensureSeeded(db);
});

const itemFor = async (accountId: string) =>
  (await db.items.toArray()).find((i) => i.accountId === accountId)!;

describe('repository (IndexedDB)', () => {
  it('seeds once and reloads the same snapshot', async () => {
    const a = await repo.loadSnapshot(db);
    await repo.ensureSeeded(db);
    const b = await repo.loadSnapshot(db);
    expect(b.items.length).toBe(a.items.length);
    expect(a.identities.filter((p) => p.status === 'active')).toHaveLength(162);
    expect(a.meta.clockOffset).toBe(0);
  });

  it('closes the loop: revoke, ticket, mark done, import verifies (retrying a failed change)', async () => {
    const item = await itemFor('ehr:mbell');
    expect(item.reviewerId).toBe(CAST.frontDeskManager);
    const ticket = await repo.decide(db, item.id, { kind: 'revoke', reason: '' }, item.reviewerId, AT);
    expect(ticket?.action).toBe('disable');
    await repo.markTicketDone(db, ticket!.id, ticket!.assigneeId, AT);
    for (let attempt = 0; attempt < 2; attempt++) {
      const run = await repo.runImport(db, CAST.itDirector, AT);
      const t = await db.tickets.get(ticket!.id);
      if (t?.status === 'verified') break;
      expect(run.failedIds).toContain(ticket!.id);
      await repo.markTicketDone(db, ticket!.id, ticket!.assigneeId, AT);
    }
    expect((await db.tickets.get(ticket!.id))?.status).toBe('verified');
    expect((await db.accounts.get('ehr:mbell'))?.status).toBe('disabled');
  });

  it('rejects a decision by the wrong reviewer and leaves no ticket behind', async () => {
    const item = await itemFor('ehr:mbell');
    const before = await db.tickets.count();
    await expect(repo.decide(db, item.id, { kind: 'revoke', reason: '' }, CAST.ceo, AT)).rejects.toThrow(
      /assigned reviewer/,
    );
    expect(await db.tickets.count()).toBe(before);
  });

  it('undo cancels an untouched ticket', async () => {
    const item = await itemFor('ehr:mbell');
    const t = await repo.decide(db, item.id, { kind: 'revoke', reason: '' }, item.reviewerId, AT);
    await repo.undoDecision(db, item.id, item.reviewerId, AT);
    expect((await db.items.get(item.id))?.decision).toBeNull();
    expect(await db.tickets.get(t!.id)).toBeUndefined();
  });

  it('bulk certify applies the guardrails', async () => {
    const pending = (await db.items.toArray()).filter(
      (i) => i.reviewerId === CAST.frontDeskManager && !i.decision,
    );
    const r = await repo.bulkDecide(
      db,
      pending.map((i) => i.id),
      'certify',
      '',
      CAST.frontDeskManager,
      AT,
    );
    expect(r.applied).toBeLessThanOrEqual(50);
    expect(r.skipped.some((s) => s.subject === 'Marcus Bell')).toBe(true);
    expect((await itemFor('ehr:mbell')).decision).toBeNull();
  });

  it('a manual link changes correlation for the next campaign', async () => {
    await repo.linkAccount(db, 'voip:x3117', 'E1078', CAST.itDirector, AT);
    const preview = await repo.previewCampaign(db, {
      name: 'Phones',
      scopeAppIds: ['voip'],
      scope: 'all',
      startDate: '2026-12-15',
      dueDate: '2026-12-31',
      reminderOffsets: [3],
    });
    expect(preview.find((i) => i.accountId === 'voip:x3117')?.identityId).toBe('E1078');
  });

  it('launches a focused campaign and refuses to close it while items are pending', async () => {
    const id = await repo.launchCampaign(
      db,
      {
        name: 'Privileged access Q1',
        scopeAppIds: ['sso', 'mdm'],
        scope: 'privileged-and-flagged',
        startDate: '2026-12-15',
        dueDate: '2026-12-29',
        reminderOffsets: [3, 1],
      },
      CAST.itDirector,
      AT,
    );
    const items = await db.items.where('campaignId').equals(id).toArray();
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.privileged || i.accountClass !== 'human' || i.flags.length)).toBe(true);
    await expect(
      repo.closeCampaign(db, id, CAST.itDirector, AT, 'x'.repeat(64), 'I attest this review is complete.'),
    ).rejects.toThrow(/need a decision/);
    expect(
      repo.validateLaunch({
        name: '',
        scopeAppIds: [],
        scope: 'all',
        startDate: '2026-12-20',
        dueDate: '2026-12-10',
        reminderOffsets: [],
      }),
    ).toHaveLength(3);
  });

  it('reset restores the seeded state', async () => {
    await repo.setMeta(db, 'clockOffset', '3');
    await repo.reseed(db);
    expect((await repo.loadSnapshot(db)).meta.clockOffset).toBe(0);
  });
});

describe('demo clock', () => {
  it('advances atomically even when calls overlap', async () => {
    const d = new AccessReviewDB(`clock-${n++}`);
    await repo.ensureSeeded(d);
    await Promise.all([repo.advanceClock(d, 1), repo.advanceClock(d, 1), repo.advanceClock(d, 1)]);
    expect(await repo.todayOf(d)).toBe('2026-12-18');
  });
});
