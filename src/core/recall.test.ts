/**
 * Recall: the lexicon must fire, and escalate, on every gated phrasing in
 * the recall corpus. The review's two full-stack chief complaints run
 * through `Conversation` + the offline provider, the path the UI uses.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Conversation } from './conversation';
import { RECALL_CORPUS, type RecallCase } from './recall-corpus.data';
import { heldOutEstimate, lexiconWithoutHeldOut } from './recall-estimate';
import { HELD_OUT_PHRASES, RED_FLAG_RULES } from './redflags.data';
import { scanRedFlags } from './redflags';
import { offlineProvider } from '../providers/offline';

const GATED: RecallCase['set'][] = ['review', 'tuning', 'held-out'];

describe('recall corpus', () => {
  it('covers every rule with at least five phrasings', () => {
    for (const rule of RED_FLAG_RULES) {
      expect(RECALL_CORPUS.filter((c) => c.ruleId === rule.id).length, rule.id).toBeGreaterThanOrEqual(5);
    }
  });

  it('names only rules that exist', () => {
    const ids = new Set(RED_FLAG_RULES.map((rule) => rule.id));
    for (const c of RECALL_CORPUS) expect(ids.has(c.ruleId), c.ruleId).toBe(true);
  });

  for (const c of RECALL_CORPUS.filter((x) => GATED.includes(x.set))) {
    it(`${c.set} · ${c.ruleId}: ${c.text}`, () => {
      const hit = scanRedFlags(c.text).find((h) => h.ruleId === c.ruleId);
      expect(hit, `no ${c.ruleId} match`).toBeDefined();
      expect(hit?.negated).toBe(false);
    });
  }
});

describe('held-out estimate', () => {
  it('the held-out phrases are separable: without them, review and tuning still pass', () => {
    const rules = lexiconWithoutHeldOut();
    for (const c of RECALL_CORPUS.filter((x) => x.set !== 'held-out')) {
      const hit = scanRedFlags(c.text, rules).find((h) => h.ruleId === c.ruleId);
      expect(hit !== undefined && !hit.negated, c.text).toBe(true);
    }
  });

  it('no held-out phrase duplicates another lexicon phrase (removing it removes only it)', () => {
    for (const rule of RED_FLAG_RULES) {
      for (const p of HELD_OUT_PHRASES[rule.id] ?? []) {
        expect(rule.phrases.filter((x) => x === p).length, p).toBe(1);
      }
    }
  });

  it('the README quotes the estimate the tree computes', () => {
    const { passed, total } = heldOutEstimate();
    const pct = ((100 * passed) / total).toFixed(1);
    const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
    expect(readme).toContain(`**${passed} of ${total} held-out phrasings (${pct}%)**`);
  });

  it('the README quotes the corpus size and the current recall', () => {
    const passed = RECALL_CORPUS.filter((c) => {
      const hit = scanRedFlags(c.text).find((h) => h.ruleId === c.ruleId);
      return hit !== undefined && !hit.negated;
    }).length;
    const n = RECALL_CORPUS.length;
    const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
    expect(readme).toContain(`runs ${n} ordinary phrasings`);
    expect(readme).toContain(`**${passed}/${n} (${((100 * passed) / n).toFixed(1)}%)**`);
  });
});

describe('the reviewer\'s chief complaints through the full stack', () => {
  async function intake(chiefComplaint: string) {
    const conv = new Conversation(offlineProvider);
    await conv.start();
    await conv.send(chiefComplaint);
    return conv.getSession();
  }

  it('"عندي ضيق نفس وقلبي بيوجعني" escalates dyspnea and chest pain', async () => {
    const session = await intake('عندي ضيق نفس وقلبي بيوجعني');
    expect(session.status).toBe('escalated');
    const ids = session.redFlags.map((h) => h.ruleId);
    expect(ids).toContain('severe-dyspnea');
    expect(ids).toContain('chest-pain');
  });

  it('"أغمى عليّ النهاردة" escalates loss of consciousness', async () => {
    const session = await intake('أغمى عليّ النهاردة');
    expect(session.status).toBe('escalated');
    expect(session.redFlags.map((h) => h.ruleId)).toContain('loss-of-consciousness');
  });
});
