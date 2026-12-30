import { APP_BY_ID, FLAG_INFO } from './catalog';
import { toCsv } from './csv';
import { hasHighRisk } from './flags';
import type { AppId, Campaign, Identity, ReviewItem, Ticket } from './types';

export interface AppSummary {
  appId: AppId;
  name: string;
  total: number;
  certified: number;
  revoked: number;
  modified: number;
  pending: number;
  exceptions: number;
  verified: number;
  unverified: number;
  reviewers: string[];
}

export interface ExceptionRow {
  itemId: string;
  appId: AppId;
  subject: string;
  kind: 'certified-high-risk' | 'not-reviewed' | 'revocation-unverified';
  detail: string;
}

export interface EvidencePack {
  campaign: Campaign;
  generatedAt: string;
  totals: {
    items: number;
    decided: number;
    certified: number;
    revoked: number;
    modified: number;
    pending: number;
  };
  apps: AppSummary[];
  exceptions: ExceptionRow[];
  reviewers: { id: string; name: string; decided: number; total: number; lastDecision: string | null }[];
  tickets: { total: number; verified: number; open: number };
  rows: string[][];
}

export const CSV_HEADER = [
  'campaign',
  'item',
  'application',
  'account',
  'subject',
  'employee_id',
  'department',
  'account_class',
  'roles',
  'flags',
  'reviewer',
  'assignment',
  'delegated_from',
  'decision',
  'roles_removed',
  'reason',
  'exception',
  'decided_at',
  'ticket',
  'ticket_status',
  'verified_at',
];

/** Assembles everything an auditor asks for about one campaign. Pure: same inputs, same pack. */
export function buildEvidence(
  campaign: Campaign,
  items: ReviewItem[],
  tickets: Ticket[],
  people: Map<string, Identity>,
  accountLabel: (accountId: string) => string,
  generatedAt: string,
): EvidencePack {
  const name = (id: string | null) => {
    if (!id) return '';
    const p = people.get(id);
    return p ? `${p.firstName} ${p.lastName}` : id;
  };
  const ticketByItem = new Map(tickets.map((t) => [t.itemId, t]));
  const sorted = [...items].sort((a, b) => a.appId.localeCompare(b.appId) || a.id.localeCompare(b.id));

  const apps = new Map<AppId, AppSummary>();
  const reviewerStats = new Map<string, { decided: number; total: number; last: string | null }>();
  const exceptions: ExceptionRow[] = [];
  const rows: string[][] = [CSV_HEADER];

  for (const i of sorted) {
    const s =
      apps.get(i.appId) ??
      ({
        appId: i.appId,
        name: APP_BY_ID[i.appId].name,
        total: 0,
        certified: 0,
        revoked: 0,
        modified: 0,
        pending: 0,
        exceptions: 0,
        verified: 0,
        unverified: 0,
        reviewers: [],
      } satisfies AppSummary);
    s.total += 1;
    const d = i.decision;
    const t = ticketByItem.get(i.id);
    if (!d) s.pending += 1;
    else if (d.kind === 'certify') s.certified += 1;
    else if (d.kind === 'revoke') s.revoked += 1;
    else s.modified += 1;
    if (t?.status === 'verified') s.verified += 1;
    else if (t) s.unverified += 1;
    const reviewer = d?.decidedBy ?? i.reviewerId;
    if (!s.reviewers.includes(name(reviewer))) s.reviewers.push(name(reviewer));
    apps.set(i.appId, s);

    const rs = reviewerStats.get(i.reviewerId) ?? { decided: 0, total: 0, last: null };
    rs.total += 1;
    if (d) {
      rs.decided += 1;
      if (!rs.last || d.decidedAt > rs.last) rs.last = d.decidedAt;
    }
    reviewerStats.set(i.reviewerId, rs);

    if (d?.exception) {
      s.exceptions += 1;
      exceptions.push({
        itemId: i.id,
        appId: i.appId,
        subject: i.subject,
        kind: 'certified-high-risk',
        detail: `Kept despite ${i.flags
          .filter((f) => hasHighRisk([f]))
          .map((f) => FLAG_INFO[f.code].title.toLowerCase())
          .join(', ')}. Reason: ${d.reason}`,
      });
    }
    if (!d) {
      exceptions.push({
        itemId: i.id,
        appId: i.appId,
        subject: i.subject,
        kind: 'not-reviewed',
        detail: 'No decision recorded.',
      });
    }
    if (t && t.status !== 'verified') {
      exceptions.push({
        itemId: i.id,
        appId: i.appId,
        subject: i.subject,
        kind: 'revocation-unverified',
        detail: `${t.id} is ${t.status}${t.note ? `: ${t.note}` : ''}.`,
      });
    }

    const person = i.identityId ? people.get(i.identityId) : undefined;
    rows.push([
      campaign.name,
      i.id,
      APP_BY_ID[i.appId].name,
      accountLabel(i.accountId),
      i.subject,
      i.identityId ?? '',
      person?.department ?? '',
      i.accountClass,
      i.roles.join('; '),
      i.flags.map((f) => f.code).join('; '),
      name(d?.decidedBy ?? i.reviewerId),
      i.assignment,
      name(i.delegatedFromId),
      d?.kind ?? 'pending',
      d?.removeRoles.join('; ') ?? '',
      d?.reason ?? '',
      d?.exception ? 'yes' : 'no',
      d?.decidedAt ?? '',
      t?.id ?? '',
      t?.status ?? '',
      t?.verifiedAt ?? '',
    ]);
  }

  const decided = items.filter((i) => i.decision);
  const campaignTickets = tickets.filter((t) => t.campaignId === campaign.id);
  return {
    campaign,
    generatedAt,
    totals: {
      items: items.length,
      decided: decided.length,
      certified: decided.filter((i) => i.decision?.kind === 'certify').length,
      revoked: decided.filter((i) => i.decision?.kind === 'revoke').length,
      modified: decided.filter((i) => i.decision?.kind === 'modify').length,
      pending: items.length - decided.length,
    },
    apps: [...apps.values()],
    exceptions,
    reviewers: [...reviewerStats]
      .map(([id, r]) => ({ id, name: name(id), decided: r.decided, total: r.total, lastDecision: r.last }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    tickets: {
      total: campaignTickets.length,
      verified: campaignTickets.filter((t) => t.status === 'verified').length,
      open: campaignTickets.filter((t) => t.status !== 'verified').length,
    },
    rows,
  };
}

export function evidenceCsv(pack: EvidencePack): string {
  return toCsv(pack.rows);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The digest an approver signs: SHA-256 of the exact CSV the auditor receives. */
export function evidenceDigest(pack: EvidencePack): Promise<string> {
  return sha256Hex(evidenceCsv(pack));
}

/** Closing needs every item decided. Unverified revocations are allowed but listed as exceptions. */
export function closeBlockers(items: ReviewItem[]): string[] {
  const pending = items.filter((i) => !i.decision).length;
  return pending ? [`${pending} item${pending === 1 ? '' : 's'} still need a decision.`] : [];
}
