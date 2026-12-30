import { ORG_DOMAIN } from './catalog';
import { domainOf, handleOf, handlesFor, nameSimilarity, normalizeEmail } from './names';
import type { Account, AccountClass, AppDef, Candidate, Correlation, Identity, MatchBand } from './types';

export const HIGH_CONFIDENCE = 0.9;
export const MEDIUM_CONFIDENCE = 0.75;
/** Two candidates closer than this are treated as ambiguous. */
export const AMBIGUITY_MARGIN = 0.03;
export const AMBIGUITY_PENALTY = 0.2;

const SERVICE_RE =
  /(^|[\s._-])(svc|service|api|integration|interface|sync|bot|noreply|no-reply|batch|backup)([\s._-]|\d|$)/i;
const SHARED_RE =
  /^(front ?desk|frontdesk|reception|nurses?|billing|scheduling|referrals|info|team|clinic|shared|training|admin|helpdesk|it)[\s._-]?\d*$/i;
const SHARED_NAME_RE = /\b(front desk|shared|team|training|reception|mailbox|station|kiosk)\b/i;

export function bandFor(confidence: number): MatchBand {
  if (confidence >= HIGH_CONFIDENCE) return 'high';
  if (confidence >= MEDIUM_CONFIDENCE) return 'medium';
  if (confidence > 0) return 'low';
  return 'none';
}

/** Detects non-person accounts from what the source system says and from naming patterns. */
export function classifyNonPerson(account: Account): 'service' | 'shared' | null {
  if (account.sourceType === 'service') return 'service';
  if (account.sourceType === 'shared') return 'shared';
  const local = handleOf(account.email ?? account.username);
  const raw = (account.email ?? account.username).toLowerCase().split('@')[0] ?? '';
  if (SERVICE_RE.test(raw) || SERVICE_RE.test(account.displayName ?? '')) return 'service';
  if (SHARED_RE.test(raw) || SHARED_RE.test(local) || SHARED_NAME_RE.test(account.displayName ?? '')) {
    return 'shared';
  }
  return null;
}

export interface CorrelationIndex {
  identities: Identity[];
  byId: Map<string, Identity>;
  byEmail: Map<string, Identity>;
  byAlias: Map<string, Identity>;
  handles: Map<string, string[]>;
}

export function buildIndex(identities: Identity[]): CorrelationIndex {
  const byId = new Map<string, Identity>();
  const byEmail = new Map<string, Identity>();
  const byAlias = new Map<string, Identity>();
  const handles = new Map<string, string[]>();
  for (const p of identities) {
    byId.set(p.id, p);
    const e = normalizeEmail(p.email);
    if (e) byEmail.set(e, p);
    for (const a of p.aliases) {
      const n = normalizeEmail(a);
      if (n) byAlias.set(n, p);
    }
    handles.set(p.id, handlesFor(p.firstName, p.lastName));
  }
  return { identities, byId, byEmail, byAlias, handles };
}

function fullName(p: Identity): string {
  return `${p.firstName} ${p.lastName}`;
}

/** Scores every HR identity against an account that has no exact email match. */
export function scoreCandidates(account: Account, app: AppDef, index: CorrelationIndex): Candidate[] {
  const handle = handleOf(account.email ?? account.username, app.usernamePrefix);
  const out: Candidate[] = [];
  for (const p of index.identities) {
    const signals: string[] = [];
    const handleHit = handle.length > 1 && (index.handles.get(p.id) ?? []).includes(handle);
    const sim = account.displayName ? nameSimilarity(account.displayName, fullName(p)) : 0;
    let score: number;
    if (handleHit) {
      signals.push(`username "${handle}" fits the naming pattern`);
      // Handles collide (two J. Smiths), so the display name still decides between them.
      score = account.displayName ? 0.6 + 0.37 * sim : 0.9;
    } else {
      score = sim * 0.95;
    }
    if (sim > 0) signals.push(`name similarity ${(sim * 100).toFixed(0)}%`);
    if (score >= 0.5) out.push({ identityId: p.id, score: Math.round(score * 1000) / 1000, signals });
  }
  return out.sort((a, b) => b.score - a.score || a.identityId.localeCompare(b.identityId)).slice(0, 3);
}

/**
 * Matches one account to an HR identity. Order of evidence: a manual decision, an exact email,
 * a former email, then a scored comparison of username handle and display name.
 * `override` undefined means no manual decision; null means "confirmed: not a person in HR".
 */
export function correlateAccount(
  account: Account,
  app: AppDef,
  index: CorrelationIndex,
  override?: string | null,
): Correlation {
  const base = { accountId: account.id, candidates: [] as Candidate[], ambiguous: false };
  const email = normalizeEmail(account.email);
  const external = email !== null && domainOf(email) !== ORG_DOMAIN;
  const nonPerson = classifyNonPerson(account);

  if (override !== undefined) {
    if (override && index.byId.has(override)) {
      return {
        ...base,
        identityId: override,
        confidence: 1,
        band: 'high',
        method: 'manual',
        accountClass: 'human',
        reasons: ['Linked by a reviewer'],
      };
    }
    const cls: AccountClass = nonPerson ?? (external ? 'external' : 'orphan');
    return {
      ...base,
      identityId: null,
      confidence: 0,
      band: 'none',
      method: 'manual',
      accountClass: cls,
      reasons: ['A reviewer confirmed no HR identity owns this account'],
    };
  }

  if (nonPerson) {
    return {
      ...base,
      identityId: null,
      confidence: 0,
      band: 'none',
      method: 'none',
      accountClass: nonPerson,
      reasons: [
        account.sourceType === nonPerson
          ? `${app.name} marks this as a ${nonPerson} account`
          : `Name pattern looks like a ${nonPerson} account`,
      ],
    };
  }

  if (email) {
    const exact = index.byEmail.get(email);
    if (exact) {
      return {
        ...base,
        identityId: exact.id,
        confidence: 1,
        band: 'high',
        method: 'email',
        accountClass: 'human',
        reasons: ['Email matches the HR record exactly'],
      };
    }
    const alias = index.byAlias.get(email);
    if (alias) {
      return {
        ...base,
        identityId: alias.id,
        confidence: 0.97,
        band: 'high',
        method: 'alias-email',
        accountClass: 'human',
        reasons: ['Email matches a former or secondary address on the HR record'],
      };
    }
  }

  const candidates = scoreCandidates(account, app, index);
  const best = candidates[0];
  if (!best) {
    return {
      ...base,
      identityId: null,
      confidence: 0,
      band: 'none',
      method: 'none',
      accountClass: external ? 'external' : 'orphan',
      reasons: [external ? 'Outside domain and no HR identity resembles it' : 'No HR identity resembles it'],
    };
  }
  const second = candidates[1];
  const ambiguous = second !== undefined && best.score - second.score < AMBIGUITY_MARGIN;
  const confidence = Math.max(
    0,
    Math.round((best.score - (ambiguous ? AMBIGUITY_PENALTY : 0)) * 1000) / 1000,
  );
  const band = bandFor(confidence);
  const matched = band === 'high' || band === 'medium';
  const method = best.signals.some((s) => s.startsWith('username')) ? 'handle' : 'name';
  const reasons = [...best.signals];
  if (ambiguous) reasons.push('Two or more people match almost equally well');
  if (!matched) reasons.push('Confidence too low to link automatically');
  return {
    ...base,
    candidates,
    ambiguous,
    identityId: matched ? best.identityId : null,
    confidence,
    band,
    method: matched ? method : 'none',
    accountClass: matched ? 'human' : external ? 'external' : 'orphan',
    reasons,
  };
}

export function correlateAll(
  accounts: Account[],
  apps: Record<string, AppDef>,
  identities: Identity[],
  links: Record<string, string | null> = {},
): Map<string, Correlation> {
  const index = buildIndex(identities);
  const out = new Map<string, Correlation>();
  for (const a of accounts) {
    const app = apps[a.appId];
    if (!app) continue;
    out.set(a.id, correlateAccount(a, app, index, a.id in links ? links[a.id] : undefined));
  }
  return out;
}
