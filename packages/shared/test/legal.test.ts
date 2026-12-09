import { describe, expect, it } from 'vitest';
import { PRIVACY, TERMS } from '../src/legal';

describe('legal texts', () => {
  for (const doc of [PRIVACY, TERMS]) {
    it(`${doc.title} is complete and plainly written`, () => {
      expect(doc.sections.length).toBeGreaterThan(5);
      const text = [doc.intro, ...doc.sections.flatMap((s) => [s.heading, ...s.paragraphs])].join('\n');
      expect(text).not.toMatch(/[–—]/); // no en or em dashes
      for (const s of doc.sections) expect(s.paragraphs.length).toBeGreaterThan(0);
    });
  }

  it('the privacy policy names deletion, retention and the chain', () => {
    const headings = PRIVACY.sections.map((s) => s.heading);
    expect(headings).toEqual(expect.arrayContaining(['Delete your data', 'How long we keep it', 'On the blockchain']));
  });

  it('the terms disclaim advice and endorsement', () => {
    const headings = TERMS.sections.map((s) => s.heading);
    expect(headings).toEqual(expect.arrayContaining(['Not financial advice', 'No endorsement']));
  });
});
