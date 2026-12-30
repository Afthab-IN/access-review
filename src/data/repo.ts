import { analyze } from '../domain/analysis';
import { buildItems, delegateItems, type DelegationResult } from '../domain/campaign';
import { APP_BY_ID } from '../domain/catalog';
import { addDays } from '../domain/dates';
import { canUndo, makeDecision, planBulk, type DecisionInput } from '../domain/decisions';
import { closeBlockers } from '../domain/evidence';
import { remindersDue } from '../domain/progress';
import { createTicket, markActioned, simulateImport, verifyTicket } from '../domain/revocation';
import type {
  Account,
  ActivityEvent,
  AppId,
  Campaign,
  Identity,
  ImportRun,
  ReviewItem,
  Ticket,
} from '../domain/types';
import { ALL_TABLES, type AccessReviewDB } from './db';
import { buildSeed, DEMO_TODAY } from './seed';

export interface Snapshot {
  identities: Identity[];
  accounts: Account[];
  links: Record<string, string | null>;
  owners: Record<string, string>;
  campaigns: Campaign[];
  items: ReviewItem[];
  tickets: Ticket[];
  imports: ImportRun[];
  events: ActivityEvent[];
  meta: { clockOffset: number; startDismissed: boolean; reviewerAs: string | null };
}

const SEED_VERSION = '1';

export async function ensureSeeded(db: AccessReviewDB): Promise<void> {
  const v = await db.meta.get('seed');
  if (v?.value === SEED_VERSION) return;
  await reseed(db);
}

export async function reseed(db: AccessReviewDB): Promise<void> {
  const s = buildSeed();
  await db.transaction(
    'rw',
    ALL_TABLES.map((t) => db.table(t)),
    async () => {
      await Promise.all(ALL_TABLES.map((t) => db.table(t).clear()));
      await db.identities.bulkPut(s.identities);
      await db.accounts.bulkPut(s.accounts);
      await db.owners.bulkPut(
        Object.entries(s.owners).map(([accountId, ownerId]) => ({ accountId, ownerId })),
      );
      await db.campaigns.bulkPut(s.campaigns);
      await db.items.bulkPut(s.items);
      await db.tickets.bulkPut(s.tickets);
      await db.imports.bulkPut(s.imports);
      await db.events.bulkPut(s.events);
      await db.meta.put({ key: 'seed', value: SEED_VERSION });
    },
  );
}

export async function loadSnapshot(db: AccessReviewDB): Promise<Snapshot> {
  const [identities, accounts, links, owners, campaigns, items, tickets, imports, events, meta] =
    await Promise.all([
      db.identities.toArray(),
      db.accounts.toArray(),
      db.links.toArray(),
      db.owners.toArray(),
      db.campaigns.toArray(),
      db.items.toArray(),
      db.tickets.toArray(),
      db.imports.toArray(),
      db.events.orderBy('seq').toArray(),
      db.meta.toArray(),
    ]);
  const m = Object.fromEntries(meta.map((r) => [r.key, r.value]));
  return {
    identities,
    accounts: accounts.sort((a, b) => a.id.localeCompare(b.id)),
    links: Object.fromEntries(links.map((l) => [l.accountId, l.identityId])),
    owners: Object.fromEntries(owners.map((o) => [o.accountId, o.ownerId])),
    campaigns: campaigns.sort((a, b) => b.launchedAt.localeCompare(a.launchedAt)),
    items: items.sort((a, b) => a.id.localeCompare(b.id)),
    tickets: tickets.sort((a, b) => a.seq - b.seq),
    imports: imports.sort((a, b) => a.at.localeCompare(b.at)),
    events,
    meta: {
      clockOffset: Number(m.clockOffset ?? 0) || 0,
      startDismissed: m.startDismissed === '1',
      reviewerAs: m.reviewerAs ?? null,
    },
  };
}

export async function setMeta(db: AccessReviewDB, key: string, value: string): Promise<void> {
  await db.meta.put({ key, value });
}

/** Moves the demo clock. Reads the stored offset inside the transaction so rapid clicks all count. */
export async function advanceClock(db: AccessReviewDB, days: number): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const off = Number((await db.meta.get('clockOffset'))?.value ?? 0) || 0;
    await db.meta.put({ key: 'clockOffset', value: String(off + days) });
  });
}

export async function todayOf(db: AccessReviewDB): Promise<string> {
  const off = Number((await db.meta.get('clockOffset'))?.value ?? 0) || 0;
  return addDays(DEMO_TODAY, off);
}

async function log(
  db: AccessReviewDB,
  at: string,
  actorId: string,
  kind: ActivityEvent['kind'],
  text: string,
  campaignId: string | null = null,
): Promise<void> {
  const last = await db.events.orderBy('seq').last();
  await db.events.put({ seq: (last?.seq ?? 0) + 1, at, actorId, campaignId, kind, text });
}

async function currentAnalysis(db: AccessReviewDB) {
  const [identities, accounts, links, owners, today] = await Promise.all([
    db.identities.toArray(),
    db.accounts.toArray(),
    db.links.toArray(),
    db.owners.toArray(),
    todayOf(db),
  ]);
  const ownerMap = Object.fromEntries(owners.map((o) => [o.accountId, o.ownerId]));
  return {
    identities,
    owners: ownerMap,
    analysis: analyze({
      identities,
      accounts,
      links: Object.fromEntries(links.map((l) => [l.accountId, l.identityId])),
      owners: ownerMap,
      asOf: today,
    }),
  };
}

// ---- Correlation decisions --------------------------------------------------------------------

export async function linkAccount(
  db: AccessReviewDB,
  accountId: string,
  identityId: string | null,
  actorId: string,
  at: string,
) {
  await db.transaction('rw', db.links, db.events, db.identities, async () => {
    await db.links.put({ accountId, identityId });
    const who = identityId ? await db.identities.get(identityId) : null;
    await log(
      db,
      at,
      actorId,
      'link',
      who
        ? `Linked ${accountId} to ${who.firstName} ${who.lastName}.`
        : `Confirmed ${accountId} has no owner in HR.`,
    );
  });
}

export async function clearLink(db: AccessReviewDB, accountId: string, actorId: string, at: string) {
  await db.transaction('rw', db.links, db.events, async () => {
    await db.links.delete(accountId);
    await log(db, at, actorId, 'link', `Returned ${accountId} to automatic matching.`);
  });
}

export async function setOwner(
  db: AccessReviewDB,
  accountId: string,
  ownerId: string,
  actorId: string,
  at: string,
) {
  await db.transaction('rw', db.owners, db.events, db.identities, async () => {
    await db.owners.put({ accountId, ownerId });
    const who = await db.identities.get(ownerId);
    await log(
      db,
      at,
      actorId,
      'owner',
      `Named ${who ? `${who.firstName} ${who.lastName}` : ownerId} owner of ${accountId}.`,
    );
  });
}

// ---- Campaigns --------------------------------------------------------------------------------

export interface LaunchInput {
  name: string;
  scopeAppIds: AppId[];
  scope: Campaign['scope'];
  startDate: string;
  dueDate: string;
  reminderOffsets: number[];
}

export function validateLaunch(input: LaunchInput): string[] {
  const errors: string[] = [];
  if (input.name.trim().length < 4) errors.push('Give the campaign a name.');
  if (input.scopeAppIds.length === 0) errors.push('Choose at least one application.');
  if (!input.startDate || !input.dueDate) errors.push('Set a start and due date.');
  else if (input.dueDate <= input.startDate) errors.push('The due date must be after the start date.');
  return errors;
}

export async function previewCampaign(db: AccessReviewDB, input: LaunchInput): Promise<ReviewItem[]> {
  const { identities, owners, analysis } = await currentAnalysis(db);
  return buildItems(
    { id: 'PREVIEW', scopeAppIds: input.scopeAppIds, scope: input.scope },
    analysis.findings,
    {
      identities: new Map(identities.map((p) => [p.id, p])),
      owners,
    },
  );
}

export async function launchCampaign(
  db: AccessReviewDB,
  input: LaunchInput,
  actorId: string,
  at: string,
): Promise<string> {
  const errors = validateLaunch(input);
  if (errors.length) throw new Error(errors.join(' '));
  const { identities, owners, analysis } = await currentAnalysis(db);
  const existing = await db.campaigns.count();
  const id = `UAR-${at.slice(0, 4)}-${String(existing + 1).padStart(2, '0')}`;
  const campaign: Campaign = {
    id,
    name: input.name.trim(),
    scopeAppIds: input.scopeAppIds,
    scope: input.scope,
    ownerId: actorId,
    startDate: input.startDate,
    dueDate: input.dueDate,
    reminderOffsets: [...input.reminderOffsets].sort((a, b) => b - a),
    reminders: [],
    status: 'active',
    launchedAt: at,
    closedAt: null,
    signoff: null,
  };
  const items = buildItems(campaign, analysis.findings, {
    identities: new Map(identities.map((p) => [p.id, p])),
    owners,
  });
  if (items.length === 0)
    throw new Error('Nothing in scope: every account in those applications is disabled.');
  await db.transaction('rw', db.campaigns, db.items, db.events, async () => {
    await db.campaigns.put(campaign);
    await db.items.bulkPut(items);
    await log(
      db,
      at,
      actorId,
      'launch',
      `Launched ${campaign.name}: ${items.length} items across ${input.scopeAppIds.length} applications.`,
      id,
    );
  });
  return id;
}

// ---- Decisions --------------------------------------------------------------------------------

async function nextTicketSeq(db: AccessReviewDB): Promise<number> {
  const all = await db.tickets.toArray();
  return all.reduce((m, t) => Math.max(m, t.seq), 0) + 1;
}

async function recordDecision(
  db: AccessReviewDB,
  item: ReviewItem,
  input: DecisionInput,
  actorId: string,
  at: string,
) {
  const decision = makeDecision(item, input, actorId, at);
  const decided = { ...item, decision };
  await db.items.put(decided);
  const verb = { certify: 'Certified', revoke: 'Revoked', modify: 'Modified' }[decision.kind];
  await log(
    db,
    at,
    actorId,
    'decision',
    `${verb} ${item.subject} in ${APP_BY_ID[item.appId].name}${decision.exception ? ' (exception)' : ''}.`,
    item.campaignId,
  );
  const ticket = createTicket(decided, await nextTicketSeq(db), at);
  if (ticket) {
    await db.tickets.put(ticket);
    await log(
      db,
      at,
      actorId,
      'ticket',
      `${ticket.id} opened: ${ticket.action === 'disable' ? 'disable' : `remove ${ticket.rolesToRemove.join(', ')} from`} ${item.accountId}.`,
      item.campaignId,
    );
  }
  return ticket;
}

async function assertActive(db: AccessReviewDB, campaignId: string) {
  const c = await db.campaigns.get(campaignId);
  if (!c || c.status !== 'active') throw new Error('This campaign is closed.');
}

export async function decide(
  db: AccessReviewDB,
  itemId: string,
  input: DecisionInput,
  actorId: string,
  at: string,
) {
  return db.transaction('rw', db.items, db.tickets, db.events, db.campaigns, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new Error('Item not found.');
    await assertActive(db, item.campaignId);
    return recordDecision(db, item, input, actorId, at);
  });
}

export async function bulkDecide(
  db: AccessReviewDB,
  itemIds: string[],
  kind: 'certify' | 'revoke',
  reason: string,
  actorId: string,
  at: string,
) {
  return db.transaction('rw', db.items, db.tickets, db.events, db.campaigns, async () => {
    const items = (await db.items.bulkGet(itemIds)).filter((i): i is ReviewItem => !!i);
    for (const c of new Set(items.map((i) => i.campaignId))) await assertActive(db, c);
    const plan = planBulk(items, kind, actorId, reason);
    for (const item of plan.eligible) await recordDecision(db, item, { kind, reason }, actorId, at);
    return {
      applied: plan.eligible.length,
      skipped: plan.skipped.map((s) => ({ id: s.item.id, subject: s.item.subject, reason: s.reason })),
    };
  });
}

export async function undoDecision(db: AccessReviewDB, itemId: string, actorId: string, at: string) {
  await db.transaction('rw', db.items, db.tickets, db.events, db.campaigns, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new Error('Item not found.');
    const campaign = await db.campaigns.get(item.campaignId);
    const ticket = await db.tickets.where('itemId').equals(itemId).first();
    if (!canUndo(item, ticket, campaign?.status === 'closed'))
      throw new Error('IT has already acted on this decision.');
    if (item.decision?.decidedBy !== actorId)
      throw new Error('Only the person who decided can withdraw the decision.');
    await db.items.put({ ...item, decision: null });
    if (ticket) await db.tickets.delete(ticket.id);
    await log(
      db,
      at,
      actorId,
      'undo',
      `Withdrew the decision on ${item.subject} in ${APP_BY_ID[item.appId].name}${ticket ? ` and cancelled ${ticket.id}` : ''}.`,
      item.campaignId,
    );
  });
}

export async function delegate(
  db: AccessReviewDB,
  itemIds: string[],
  fromId: string,
  toId: string,
  at: string,
): Promise<DelegationResult> {
  return db.transaction('rw', db.items, db.identities, db.events, db.campaigns, async () => {
    const items = (await db.items.bulkGet(itemIds)).filter((i): i is ReviewItem => !!i);
    for (const c of new Set(items.map((i) => i.campaignId))) await assertActive(db, c);
    const people = new Map((await db.identities.toArray()).map((p) => [p.id, p]));
    const result = delegateItems(items, fromId, toId, people);
    await db.items.bulkPut(result.delegated);
    const to = people.get(toId);
    if (result.delegated.length) {
      await log(
        db,
        at,
        fromId,
        'delegate',
        `Delegated ${result.delegated.length} item${result.delegated.length === 1 ? '' : 's'} to ${to?.firstName} ${to?.lastName}.`,
        items[0]?.campaignId ?? null,
      );
    }
    return result;
  });
}

export async function sendReminders(
  db: AccessReviewDB,
  campaignId: string,
  actorId: string,
  at: string,
  today: string,
) {
  return db.transaction('rw', db.campaigns, db.items, db.events, async () => {
    const c = await db.campaigns.get(campaignId);
    if (!c) throw new Error('Campaign not found.');
    const items = await db.items.where('campaignId').equals(campaignId).toArray();
    const due = remindersDue(c, items, today);
    if (!due.length) return 0;
    await db.campaigns.put({ ...c, reminders: [...c.reminders, ...due.map((d) => ({ ...d, sentAt: at }))] });
    await log(
      db,
      at,
      actorId,
      'reminder',
      `Sent ${due.length} reminder${due.length === 1 ? '' : 's'} (${due.reduce((s, d) => s + d.pending, 0)} items pending).`,
      campaignId,
    );
    return due.length;
  });
}

export async function closeCampaign(
  db: AccessReviewDB,
  campaignId: string,
  actorId: string,
  at: string,
  digest: string,
  statement: string,
) {
  await db.transaction('rw', db.campaigns, db.items, db.events, async () => {
    const c = await db.campaigns.get(campaignId);
    if (!c || c.status !== 'active') throw new Error('Campaign is not active.');
    const blockers = closeBlockers(await db.items.where('campaignId').equals(campaignId).toArray());
    if (blockers.length) throw new Error(blockers.join(' '));
    if (statement.trim().length < 20) throw new Error('Write the attestation statement.');
    await db.campaigns.put({
      ...c,
      status: 'closed',
      closedAt: at,
      signoff: { by: actorId, at, digest, statement: statement.trim() },
    });
    await log(
      db,
      at,
      actorId,
      'close',
      `Closed and signed ${c.name}. Evidence digest ${digest.slice(0, 12)}.`,
      campaignId,
    );
  });
}

// ---- Revocation loop --------------------------------------------------------------------------

export async function markTicketDone(db: AccessReviewDB, ticketId: string, actorId: string, at: string) {
  await db.transaction('rw', db.tickets, db.events, async () => {
    const t = await db.tickets.get(ticketId);
    if (!t) throw new Error('Ticket not found.');
    const next = markActioned(t, actorId, at);
    await db.tickets.put(next);
    await log(
      db,
      at,
      actorId,
      'actioned',
      `${t.id} marked done in ${APP_BY_ID[t.appId].name} (attempt ${next.attempts}).`,
      t.campaignId,
    );
  });
}

export async function runImport(
  db: AccessReviewDB,
  actorId: string,
  at: string,
): Promise<ImportRun & { failedIds: string[] }> {
  return db.transaction('rw', [db.accounts, db.tickets, db.imports, db.events], async () => {
    const accounts = await db.accounts.toArray();
    const tickets = await db.tickets.toArray();
    const id = `IMP-${String((await db.imports.count()) + 1).padStart(3, '0')}`;
    const sim = simulateImport(accounts, tickets);
    const after = new Map(sim.accounts.map((a) => [a.id, a]));
    const changed = sim.accounts.filter((a, k) => a !== accounts[k]);
    const checked = tickets.filter((t) => t.status !== 'verified');
    const results = checked.map((t) => verifyTicket(t, after.get(t.accountId), id, at));
    const newlyVerified = results.filter(
      (t, k) => t.status === 'verified' && checked[k]?.status !== 'verified',
    );
    const failed = results.filter((t, k) => t.status === 'failed' && checked[k]?.status === 'actioned');
    await db.accounts.bulkPut(changed);
    await db.tickets.bulkPut(results);
    const run: ImportRun = {
      id,
      at,
      checked: checked.length,
      verified: newlyVerified.length,
      failed: failed.length,
      changedAccounts: changed.length,
    };
    await db.imports.put(run);
    await log(
      db,
      at,
      actorId,
      'import',
      `Import ${id}: ${run.verified} verified, ${run.failed} still showing access, ${changed.length} accounts changed.`,
    );
    for (const t of newlyVerified)
      await log(
        db,
        at,
        actorId,
        'verified',
        `${t.id} verified: change confirmed in ${APP_BY_ID[t.appId].name}.`,
        t.campaignId,
      );
    for (const t of failed)
      await log(db, at, actorId, 'failed', `${t.id} failed verification. ${t.note ?? ''}`, t.campaignId);
    return { ...run, failedIds: failed.map((t) => t.id) };
  });
}
