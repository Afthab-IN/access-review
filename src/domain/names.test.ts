import { describe, expect, it } from 'vitest';
import { handleOf, handlesFor, jaroWinkler, nameSimilarity, normalizeEmail, normalizeName } from './names';

describe('normalizeName', () => {
  it('strips accents, punctuation, titles and parentheticals', () => {
    expect(normalizeName('Dr. José Hernández')).toBe('jose hernandez');
    expect(normalizeName('Front Desk 2 (Charlotte)')).toBe('front desk');
  });
  it('turns "Last, First" into "first last"', () => {
    expect(normalizeName('Rhodes, Tamika')).toBe('tamika rhodes');
  });
});

describe('jaroWinkler', () => {
  it('matches the textbook values', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('dwayne', 'duane')).toBeCloseTo(0.84, 2);
  });
  it('is 1 for identical and 0 for disjoint strings', () => {
    expect(jaroWinkler('patel', 'patel')).toBe(1);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
    expect(jaroWinkler('', 'x')).toBe(0);
  });
  it('is symmetric', () => {
    expect(jaroWinkler('kathryn', 'katherine')).toBeCloseTo(jaroWinkler('katherine', 'kathryn'), 10);
  });
});

describe('nameSimilarity', () => {
  it('scores exact names, accents and reordering as 1', () => {
    expect(nameSimilarity('Jose Hernandez', 'José Hernández')).toBe(1);
    expect(nameSimilarity('Okafor, Robert', 'Robert Okafor')).toBe(1);
  });
  it('treats nicknames as strong but not exact evidence', () => {
    const s = nameSimilarity('Bob Okafor', 'Robert Okafor');
    expect(s).toBeGreaterThan(0.9);
    expect(s).toBeLessThan(1);
  });
  it('gives a hyphenated married name partial credit', () => {
    const s = nameSimilarity('Priya Raman', 'Priya Raman-Cole');
    expect(s).toBeCloseTo(0.91, 2);
  });
  it('ranks the right surname well above a different person with the same first name', () => {
    expect(nameSimilarity('Kathryn Novak', 'Kathryn Novak')).toBeGreaterThan(
      nameSimilarity('Kathryn Novak', 'Kathryn Vance') + 0.2,
    );
  });
  it('treats an initial as weak evidence for any first name with that letter', () => {
    expect(nameSimilarity('Patel, S.', 'Sam Patel')).toBeCloseTo(
      nameSimilarity('Patel, S.', 'Sanjay Patel'),
      10,
    );
    expect(nameSimilarity('Patel, S.', 'Rohan Patel')).toBeLessThan(0.7);
  });
});

describe('handles and emails', () => {
  it('derives the usual login handles', () => {
    expect(handlesFor('Tamika', 'Rhodes')).toEqual([
      'tamika.rhodes',
      'trhodes',
      'tamikar',
      'tamika_rhodes',
      'tamikarhodes',
      't.rhodes',
    ]);
    expect(handlesFor('Priya', 'Raman-Cole')).toContain('pramancole');
  });
  it('extracts the comparable handle from a username', () => {
    expect(handleOf('nce_jsmith2', 'nce_')).toBe('jsmith');
    expect(handleOf('Tamika.Rhodes@cedarlinehealth.example')).toBe('tamika.rhodes');
  });
  it('normalizes case and plus-addressing', () => {
    expect(normalizeEmail(' Ana.Lima+claims@Example.org ')).toBe('ana.lima@example.org');
    expect(normalizeEmail('not-an-email')).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });
});
