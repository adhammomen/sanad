/**
 * The held-out recall estimate, reproducible from the tree: the held-out
 * set of the recall corpus, scanned against the lexicon with every phrase
 * that was added *from* that set removed. Used by `npm run recall:sweep`
 * and pinned by recall.test.ts against the number the README quotes.
 */
import { RECALL_CORPUS } from './recall-corpus.data';
import { HELD_OUT_PHRASES, RED_FLAG_RULES, type RedFlagRule } from './redflags.data';
import { scanRedFlags } from './redflags';

/** The lexicon as it stood before the held-out misses were added. */
export function lexiconWithoutHeldOut(): RedFlagRule[] {
  return RED_FLAG_RULES.map((rule) => {
    const added = new Set(HELD_OUT_PHRASES[rule.id] ?? []);
    return { ...rule, phrases: rule.phrases.filter((p) => !added.has(p)) };
  });
}

export function heldOutEstimate(): { passed: number; total: number } {
  const rules = lexiconWithoutHeldOut();
  const cases = RECALL_CORPUS.filter((c) => c.set === 'held-out');
  const passed = cases.filter((c) => {
    const hit = scanRedFlags(c.text, rules).find((h) => h.ruleId === c.ruleId);
    return hit !== undefined && !hit.negated;
  }).length;
  return { passed, total: cases.length };
}
