import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';
import { buildEvidence, closeBlockers, CSV_HEADER, evidenceCsv, evidenceDigest, sha256Hex } from './evidence';
import { item, person } from './fixtures.test-helpers';
import type { Campaign, Decision, Ticket } from './types';

const campaign: Campaign = {
  id: 'C1',
  name: 'Q4 2026',
  scopeAppIds: ['m365', 'ehr'],
  scope: 'all',
  ownerId: 'O',
  startDate: '2026-12-01',
  dueDate: '2026-12-22',
  reminderOffsets: [7],
  reminders: [],
  status: 'active',
  launchedAt: '2026-12-01T09:00',
  closedAt: null,
  signoff: null,
};
const dec = (kind: Decision['kind'], p: Partial<Decision> = {}): Decision => ({
  kind,
  removeRoles: [],
  reason: '',
  decidedBy: 'R1',
  decidedAt: '2026-12-05T10:00',
  exception: false,
  ...p,
});
const people = new Map([
  ['R1', person('R1', 'Gloria', 'Benitez')],
  ['P-b', person('P-b', 'Marcus', 'Bell')],
]);
const items = [
  item('a', { appId: 'm365', decision: dec('certify') }),
  item('b', {
    appId: 'ehr',
    identityId: 'P-b',
    subject: 'Marcus Bell',
    roles: ['Scheduler'],
    flags: [{ code: 'terminated-active', severity: 'critical', detail: '' }],
    decision: dec('revoke', { decidedAt: '2026-12-09T11:00' }),
  }),
  item('c', {
    appId: 'ehr',
    flags: [{ code: 'external', severity: 'high', detail: '' }],
    decision: dec('certify', { reason: 'Vendor under BAA', exception: true }),
  }),
  item('d', { appId: 'ehr' }),
];
const tickets = [
  {
    id: 'RV-0001',
    itemId: 'b',
    campaignId: 'C1',
    status: 'failed',
    note: 'Import I still shows the account active.',
    verifiedAt: null,
  } as Ticket,
];
const pack = buildEvidence(
  campaign,
  items,
  tickets,
  people,
  (id) => id.split(':')[1] ?? id,
  '2026-12-15T12:00',
);

describe('buildEvidence', () => {
  it('totals decisions', () => {
    expect(pack.totals).toEqual({ items: 4, decided: 3, certified: 2, revoked: 1, modified: 0, pending: 1 });
  });
  it('summarises per application, with reviewers by name', () => {
    expect(
      pack.apps.map((a) => [a.appId, a.total, a.certified, a.revoked, a.pending, a.exceptions, a.unverified]),
    ).toEqual([
      ['ehr', 3, 1, 1, 1, 1, 1],
      ['m365', 1, 1, 0, 0, 0, 0],
    ]);
    expect(pack.apps[0]?.reviewers).toEqual(['Gloria Benitez']);
  });
  it('lists every exception an auditor would ask about', () => {
    expect(pack.exceptions.map((e) => [e.itemId, e.kind])).toEqual([
      ['b', 'revocation-unverified'],
      ['c', 'certified-high-risk'],
      ['d', 'not-reviewed'],
    ]);
    expect(pack.exceptions[1]?.detail).toBe('Kept despite outside domain. Reason: Vendor under BAA');
    expect(pack.exceptions[0]?.detail).toContain('RV-0001 is failed');
  });
  it('builds one CSV row per item after the header', () => {
    expect(pack.rows[0]).toEqual(CSV_HEADER);
    expect(pack.rows).toHaveLength(5);
    const b = pack.rows.find((r) => r[1] === 'b')!;
    expect(b[CSV_HEADER.indexOf('decision')]).toBe('revoke');
    expect(b[CSV_HEADER.indexOf('ticket_status')]).toBe('failed');
    expect(b[CSV_HEADER.indexOf('reviewer')]).toBe('Gloria Benitez');
    expect(pack.rows.find((r) => r[1] === 'd')![CSV_HEADER.indexOf('decision')]).toBe('pending');
  });
  it('tracks each reviewer’s last decision', () => {
    expect(pack.reviewers).toEqual([
      { id: 'R1', name: 'Gloria Benitez', decided: 3, total: 4, lastDecision: '2026-12-09T11:00' },
    ]);
  });
});

describe('digest and closing', () => {
  it('hashes with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('the digest changes when any decision changes', async () => {
    const a = await evidenceDigest(pack);
    const changed = buildEvidence(
      campaign,
      items.map((i) => (i.id === 'a' ? { ...i, decision: dec('revoke') } : i)),
      tickets,
      people,
      (x) => x,
      '2026-12-15T12:00',
    );
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await evidenceDigest(changed)).not.toBe(a);
    expect(await evidenceDigest(pack)).toBe(a);
  });
  it('closing needs every item decided', () => {
    expect(closeBlockers(items)).toEqual(['1 item still need a decision.']);
    expect(closeBlockers(items.slice(0, 3))).toEqual([]);
  });
  it('CSV output quotes and neutralises formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1]])).toBe('a,1\r\n');
    expect(evidenceCsv(pack).split('\r\n')[0]).toBe(CSV_HEADER.join(','));
  });
});
