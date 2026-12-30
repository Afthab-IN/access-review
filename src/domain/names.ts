/**
 * Name and handle utilities for identity correlation. Application exports rarely agree with HR:
 * nicknames, accents, "Last, First" ordering, hyphenated married names and typos are all common.
 */

/** Common English nickname to formal-name pairs (both directions are resolved). */
const NICKNAMES: Record<string, string> = {
  bob: 'robert',
  rob: 'robert',
  bobby: 'robert',
  bill: 'william',
  will: 'william',
  liz: 'elizabeth',
  beth: 'elizabeth',
  kate: 'katherine',
  katie: 'katherine',
  kathy: 'katherine',
  mike: 'michael',
  jim: 'james',
  jimmy: 'james',
  tony: 'anthony',
  chris: 'christopher',
  dan: 'daniel',
  danny: 'daniel',
  dave: 'david',
  joe: 'joseph',
  tom: 'thomas',
  nick: 'nicholas',
  matt: 'matthew',
  alex: 'alexander',
  sam: 'samuel',
  ben: 'benjamin',
  jen: 'jennifer',
  jenny: 'jennifer',
  meg: 'margaret',
  peggy: 'margaret',
  sue: 'susan',
  steve: 'steven',
  greg: 'gregory',
  ed: 'edward',
  ted: 'edward',
  pat: 'patricia',
  trish: 'patricia',
  vicky: 'victoria',
  andy: 'andrew',
  drew: 'andrew',
  zach: 'zachary',
  abby: 'abigail',
  manny: 'manuel',
  rick: 'richard',
  dick: 'richard',
  larry: 'lawrence',
  gabe: 'gabriel',
};

export function canonicalFirst(first: string): string {
  return NICKNAMES[first] ?? first;
}

/** Lowercase, strip accents and punctuation, turn "Last, First" into "first last". */
export function normalizeName(raw: string): string {
  let s = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/\(.*?\)/g, ' ');
  const comma = s.indexOf(',');
  if (comma > -1) s = `${s.slice(comma + 1)} ${s.slice(0, comma)}`;
  s = s.toLowerCase().replace(/^dr\.?\s+/, '');
  s = s.replace(/[^a-z\s-]/g, ' ').replace(/\s+/g, ' ');
  return s.trim();
}

export function splitName(normalized: string): { first: string; last: string } {
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) return { first: '', last: '' };
  if (tokens.length === 1) return { first: tokens[0] ?? '', last: '' };
  return { first: tokens[0] ?? '', last: tokens.slice(1).join(' ') };
}

/** Jaro-Winkler similarity in [0, 1]. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatch = new Array<boolean>(a.length).fill(false);
  const bMatch = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - window);
    const hi = Math.min(b.length - 1, i + window);
    for (let j = lo; j <= hi; j++) {
      if (bMatch[j] || a[i] !== b[j]) continue;
      aMatch[i] = true;
      bMatch[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

function firstNameScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  // An initial ("S.") is consistent with any first name starting with that letter, but weak.
  if (a.length === 1 || b.length === 1) return a[0] === b[0] ? 0.75 : 0;
  if (canonicalFirst(a) === canonicalFirst(b)) return 0.9;
  return jaroWinkler(a, b);
}

function lastNameScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const aParts = a.split(/[\s-]+/);
  const bParts = b.split(/[\s-]+/);
  // Hyphenated or double-barrelled surnames: a shared part is a strong but not exact signal.
  if (aParts.length > 1 || bParts.length > 1) {
    if (aParts.some((p) => bParts.includes(p))) return 0.85;
  }
  return jaroWinkler(a, b);
}

/**
 * Similarity between two person names in [0, 1]. Surname carries more weight than first name
 * because first names are where nicknames and initials live.
 */
export function nameSimilarity(rawA: string, rawB: string): number {
  const a = splitName(normalizeName(rawA));
  const b = splitName(normalizeName(rawB));
  if (!a.first || !b.first) return 0;
  const direct = 0.4 * firstNameScore(a.first, b.first) + 0.6 * lastNameScore(a.last, b.last);
  // Exports sometimes swap order without a comma ("Rhodes Tamika").
  const swapped = 0.4 * firstNameScore(a.last, b.first) + 0.6 * lastNameScore(a.first, b.last);
  return Math.max(direct, swapped * 0.95);
}

function ascii(s: string): string {
  return normalizeName(s).replace(/[\s-]/g, '');
}

/** Login handles an organisation typically derives from a person's name. */
export function handlesFor(first: string, last: string): string[] {
  const f = ascii(first);
  const l = ascii(last);
  if (!f || !l) return [];
  return [`${f}.${l}`, `${f[0]}${l}`, `${f}${l[0]}`, `${f}_${l}`, `${f}${l}`, `${f[0]}.${l}`];
}

/** The comparable handle inside a username or email local part: prefix and digit suffix removed. */
export function handleOf(username: string, prefix = ''): string {
  let u = username.toLowerCase().trim();
  const at = u.indexOf('@');
  if (at > -1) u = u.slice(0, at);
  if (prefix && u.startsWith(prefix)) u = u.slice(prefix.length);
  return u.replace(/\d+$/, '');
}

/** Lowercase, trimmed, with "+tag" sub-addressing removed. */
export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return null;
  const local = e.slice(0, at).replace(/\+.*$/, '');
  return `${local}@${e.slice(at + 1)}`;
}

export function domainOf(email: string | null | undefined): string | null {
  const e = normalizeEmail(email);
  return e ? e.slice(e.lastIndexOf('@') + 1) : null;
}
