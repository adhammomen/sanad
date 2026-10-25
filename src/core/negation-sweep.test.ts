import { describe, expect, it } from 'vitest';
import { NEGATION_SWEEP_ALL as NEGATION_SWEEP } from './negation-sweep.data';
import { scanRedFlags } from './redflags';

describe('adversarial negation sweep', () => {
  it('has at least 30 cases beyond the review reproductions', () => {
    expect(NEGATION_SWEEP.length).toBeGreaterThanOrEqual(30);
  });

  for (const c of NEGATION_SWEEP) {
    it(`${c.expect} [${c.probe}]: ${c.text.replace(/\n/g, '⏎')}`, () => {
      const hit = scanRedFlags(c.text).find((h) => h.ruleId === c.ruleId);
      // The phrase must be found at all — a miss is not a negation, but it
      // would make an 'escalate' case pass for the wrong reason.
      expect(hit, `no ${c.ruleId} match`).toBeDefined();
      expect(hit?.negated).toBe(c.expect === 'negate');
    });
  }
});
