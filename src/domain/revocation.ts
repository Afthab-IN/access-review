import { APP_BY_ID } from './catalog';
import { addBusinessDays, dateOf } from './dates';
import type { Account, ISOStamp, ReviewItem, Ticket } from './types';

const URGENT_FLAGS = new Set(['terminated-active', 'post-termination-login', 'contract-ended', 'external']);

/** SLA in business days: leavers and outsiders in 1, privileged in 2, everything else in 5. */
export function slaDays(item: ReviewItem): number {
  if (item.flags.some((f) => URGENT_FLAGS.has(f.code))) return 1;
  if (item.privileged) return 2;
  return 5;
}

export function ticketId(seq: number): string {
  return `RV-${String(seq).padStart(4, '0')}`;
}

/** A revoke or modify decision becomes a ticket for the app owner to carry out. */
export function createTicket(item: ReviewItem, seq: number, at: ISOStamp): Ticket | null {
  const d = item.decision;
  if (!d || d.kind === 'certify') return null;
  return {
    id: ticketId(seq),
    seq,
    campaignId: item.campaignId,
    itemId: item.id,
    accountId: item.accountId,
    appId: item.appId,
    action: d.kind === 'revoke' ? 'disable' : 'remove-roles',
    rolesToRemove: d.kind === 'revoke' ? [...item.roles] : [...d.removeRoles],
    status: 'open',
    assigneeId: APP_BY_ID[item.appId].ownerId,
    createdAt: at,
    dueDate: addBusinessDays(dateOf(at), slaDays(item)),
    attempts: 0,
    actionedAt: null,
    actionedBy: null,
    verifiedAt: null,
    importId: null,
    note: null,
  };
}

/** The app owner says the change is done. It is not closed until an import proves it. */
export function markActioned(ticket: Ticket, by: string, at: ISOStamp): Ticket {
  if (ticket.status !== 'open' && ticket.status !== 'failed') {
    throw new Error(`Ticket ${ticket.id} is ${ticket.status}; only open or failed tickets can be actioned.`);
  }
  return {
    ...ticket,
    status: 'actioned',
    actionedAt: at,
    actionedBy: by,
    attempts: ticket.attempts + 1,
    note: null,
  };
}

/**
 * Checks a ticket against what the application's latest export actually shows.
 * Disable: the account must be gone or disabled. Remove roles: none of the roles may remain
 * (a disabled or deleted account also satisfies it). An open ticket whose change already shows in
 * the export is verified too; an open ticket that still shows access simply stays open.
 */
export function verifyTicket(
  ticket: Ticket,
  current: Account | undefined,
  importId: string,
  at: ISOStamp,
): Ticket {
  if (ticket.status === 'verified') return ticket;
  const gone = !current || current.status === 'disabled';
  const remaining = gone ? [] : current.roles.filter((r) => ticket.rolesToRemove.includes(r));
  const done = ticket.action === 'disable' ? gone : remaining.length === 0;
  if (done) return { ...ticket, status: 'verified', verifiedAt: at, importId, note: null };
  if (ticket.status !== 'actioned') return ticket;
  const note =
    ticket.action === 'disable'
      ? `Import ${importId} still shows the account active.`
      : `Import ${importId} still shows ${remaining.join(', ')}.`;
  return { ...ticket, status: 'failed', importId, note };
}

/**
 * Deterministic stand-in for the next nightly export. SCIM apps always reflect what IT did.
 * Manual apps reflect it except on a first attempt for every fifth ticket, which models the
 * real-world "marked done, never saved" case that closed-loop verification exists to catch.
 */
export function didChangeStick(ticket: Ticket): boolean {
  const app = APP_BY_ID[ticket.appId];
  if (app.provisioning === 'scim') return true;
  return !(ticket.attempts === 1 && ticket.seq % 5 === 1);
}

export function simulateImport(
  accounts: Account[],
  tickets: Ticket[],
): { accounts: Account[]; changed: number } {
  const byAccount = new Map<string, Ticket[]>();
  for (const t of tickets) {
    if (t.status === 'actioned' && didChangeStick(t))
      byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  }
  let changed = 0;
  const next = accounts.map((a) => {
    const ts = byAccount.get(a.id);
    if (!ts) return a;
    let out = a;
    for (const t of ts) {
      if (t.action === 'disable') out = { ...out, status: 'disabled' };
      else {
        const roles = out.roles.filter((r) => !t.rolesToRemove.includes(r));
        out = roles.length ? { ...out, roles } : { ...out, roles, status: 'disabled' };
      }
    }
    if (out !== a) changed += 1;
    return out;
  });
  return { accounts: next, changed };
}

export function isOverdue(ticket: Ticket, today: string): boolean {
  return (ticket.status === 'open' || ticket.status === 'failed') && today > ticket.dueDate;
}

export interface LoopStats {
  total: number;
  open: number;
  actioned: number;
  verified: number;
  failed: number;
  overdue: number;
  /** Verified share of all tickets, whole percent floored. */
  closedPct: number;
}

export function loopStats(tickets: Ticket[], today: string): LoopStats {
  const count = (s: Ticket['status']) => tickets.filter((t) => t.status === s).length;
  const verified = count('verified');
  return {
    total: tickets.length,
    open: count('open'),
    actioned: count('actioned'),
    verified,
    failed: count('failed'),
    overdue: tickets.filter((t) => isOverdue(t, today)).length,
    closedPct: tickets.length ? Math.floor((verified / tickets.length) * 100) : 100,
  };
}
