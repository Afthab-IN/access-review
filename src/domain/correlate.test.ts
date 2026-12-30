import { describe, expect, it } from 'vitest';
import { APP_BY_ID } from './catalog';
import {
  bandFor,
  buildIndex,
  classifyNonPerson,
  correlateAccount,
  correlateAll,
  HIGH_CONFIDENCE,
} from './correlate';
import { account, person } from './fixtures.test-helpers';

const people = [
  person('P1', 'Tamika', 'Rhodes'),
  person('P2', 'Robert', 'Okafor'),
  person('P3', 'Sam', 'Patel'),
  person('P4', 'Sanjay', 'Patel'),
  person('P5', 'Priya', 'Raman-Cole', { aliases: ['priya.raman@cedarlinehealth.example'] }),
  person('P6', 'Bethany', 'Mahoney'),
  person('P7', 'Bennett', 'Mahoney'),
  person('P8', 'José', 'Hernández', { email: 'jose.hernandez@cedarlinehealth.example' }),
];
const index = buildIndex(people);
const run = (a: ReturnType<typeof account>, override?: string | null) =>
  correlateAccount(a, APP_BY_ID[a.appId], index, override);

describe('correlateAccount: exact evidence', () => {
  it('matches an exact email with full confidence, ignoring case and plus tags', () => {
    const c = run(account('m365', 'x', { email: 'Tamika.Rhodes+ehr@CedarlineHealth.example' }));
    expect(c).toMatchObject({
      identityId: 'P1',
      confidence: 1,
      band: 'high',
      method: 'email',
      accountClass: 'human',
    });
  });
  it('matches a former address through the HR alias list', () => {
    const c = run(
      account('files', 'priya.raman@cedarlinehealth.example', {
        email: 'priya.raman@cedarlinehealth.example',
      }),
    );
    expect(c).toMatchObject({ identityId: 'P5', method: 'alias-email', confidence: 0.97 });
  });
  it('lets a manual link override everything', () => {
    const c = run(account('voip', 'x3117', { displayName: 'Patel, S.' }), 'P4');
    expect(c).toMatchObject({ identityId: 'P4', method: 'manual', confidence: 1, band: 'high' });
  });
  it('records a manual "no person" decision as an orphan', () => {
    const c = run(account('ehr', 'tamika', { displayName: 'Tamika Rhodes' }), null);
    expect(c).toMatchObject({ identityId: null, accountClass: 'orphan', method: 'manual' });
  });
});

describe('correlateAccount: fuzzy evidence', () => {
  it('matches a handle plus an exact display name with high confidence', () => {
    const c = run(account('ehr', 'trhodes', { displayName: 'Tamika Rhodes' }));
    expect(c.identityId).toBe('P1');
    expect(c.method).toBe('handle');
    expect(c.confidence).toBeGreaterThanOrEqual(HIGH_CONFIDENCE);
  });
  it('matches a nickname in "Last, First" form by name alone', () => {
    const c = run(account('voip', 'x2001', { displayName: 'Okafor, Bob' }));
    expect(c).toMatchObject({ identityId: 'P2', method: 'name', band: 'high', ambiguous: false });
  });
  it('matches accents stripped by the source system', () => {
    expect(run(account('ehr', 'jhernandez', { displayName: 'Jose Hernandez' })).identityId).toBe('P8');
  });
  it('links an old surname with medium confidence (needs confirming)', () => {
    const c = run(account('voip', 'x2019', { displayName: 'Raman, Priya' }));
    expect(c).toMatchObject({ identityId: 'P5', band: 'medium' });
  });
  it('uses the display name to separate two people who share a handle', () => {
    const a = run(account('ehr', 'bmahoney', { displayName: 'Bethany Mahoney' }));
    const b = run(account('ehr', 'bmahoney2', { displayName: 'Bennett Mahoney' }));
    expect(a).toMatchObject({ identityId: 'P6', band: 'high', ambiguous: false });
    expect(b).toMatchObject({ identityId: 'P7', band: 'high', ambiguous: false });
  });
  it('refuses to link when two people match almost equally (ambiguity penalty)', () => {
    const c = run(account('voip', 'x3117', { displayName: 'Patel, S.' }));
    expect(c.ambiguous).toBe(true);
    expect(c.identityId).toBeNull();
    expect(c.accountClass).toBe('orphan');
    expect(c.candidates.map((x) => x.identityId).sort()).toEqual(['P3', 'P4']);
    expect(c.confidence).toBeCloseTo(c.candidates[0]!.score - 0.2, 3);
  });
  it('a handle alone (no display name) is enough for high confidence', () => {
    expect(run(account('claims', 'nce_trhodes')).identityId).toBe('P1');
  });
  it('returns an orphan when nothing resembles the account closely enough', () => {
    const c = run(account('claims', 'nce_kmarsh', { displayName: 'Kevin Marsh' }));
    expect(c).toMatchObject({ identityId: null, accountClass: 'orphan', method: 'none' });
    expect(['low', 'none']).toContain(c.band);
  });
  it('returns band none when no candidate scores at all', () => {
    const c = run(account('claims', 'nce_zzz', { displayName: 'Qqq Zzzzz' }));
    expect(c).toMatchObject({ identityId: null, band: 'none', confidence: 0, candidates: [] });
  });
  it('classifies an unmatched outside-domain address as external', () => {
    const c = run(
      account('sso', 'd.k@ridgeway-it.example', {
        email: 'd.k@ridgeway-it.example',
        displayName: 'Dariusz Kowalczyk',
      }),
    );
    expect(c.accountClass).toBe('external');
    expect(c.identityId).toBeNull();
  });
});

describe('non-person accounts', () => {
  it('trusts the source system type', () => {
    expect(classifyNonPerson(account('m365', 'frontdesk@x', { sourceType: 'shared' }))).toBe('shared');
    expect(classifyNonPerson(account('m365', 'scanner@x', { sourceType: 'service' }))).toBe('service');
  });
  it('detects generic and service names from patterns', () => {
    expect(classifyNonPerson(account('ehr', 'frontdesk2'))).toBe('shared');
    expect(classifyNonPerson(account('voip', 'x2100', { displayName: 'Charlotte Front Desk' }))).toBe(
      'shared',
    );
    expect(classifyNonPerson(account('ehr', 'svc_hl7_interface'))).toBe('service');
    expect(
      classifyNonPerson(account('files', 'svc-backup@x', { email: 'svc-backup@cedarlinehealth.example' })),
    ).toBe('service');
    expect(classifyNonPerson(account('ehr', 'trhodes', { displayName: 'Tamika Rhodes' }))).toBeNull();
  });
  it('never links a shared login to a person, even with a matching name', () => {
    const c = run(account('ehr', 'frontdesk2', { displayName: 'Tamika Rhodes' }));
    expect(c).toMatchObject({ identityId: null, accountClass: 'shared' });
  });
});

describe('bands and batch', () => {
  it('maps confidence to bands at the thresholds', () => {
    expect(bandFor(0.9)).toBe('high');
    expect(bandFor(0.8999)).toBe('medium');
    expect(bandFor(0.75)).toBe('medium');
    expect(bandFor(0.74)).toBe('low');
    expect(bandFor(0)).toBe('none');
  });
  it('correlates a batch and applies overrides only where given', () => {
    const accts = [
      account('ehr', 'trhodes', { displayName: 'Tamika Rhodes' }),
      account('voip', 'x3117', { displayName: 'Patel, S.' }),
    ];
    const m = correlateAll(accts, APP_BY_ID, people, { 'voip:x3117': 'P3' });
    expect(m.get('ehr:trhodes')?.method).toBe('handle');
    expect(m.get('voip:x3117')?.identityId).toBe('P3');
  });
});
