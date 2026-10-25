import { describe, expect, it } from 'vitest';
import { detectEscalations, escalationLevel, scanRedFlags } from './redflags';

describe('scanRedFlags', () => {
  it('detects MSA chest pain', () => {
    const hits = scanRedFlags('عندي ألم في الصدر من ساعة');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
    expect(hits[0]?.severity).toBe('emergency');
  });

  it('detects Egyptian-dialect chest pain', () => {
    const hits = scanRedFlags('صدري بيوجعني أوي من إمبارح');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('detects red flags in fully diacritized text', () => {
    const hits = scanRedFlags('أَشْعُرُ بِأَلَمٍ شَدِيدٍ، عندي أَلَمٌ فِي الصَّدْرِ');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('tolerates a waw clitic on the first word of the phrase', () => {
    const hits = scanRedFlags('عندي كحة وصدري بيوجعني');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('detects suicidal ideation phrased in dialect', () => {
    const hits = scanRedFlags('تعبان نفسيا ومش عايز أعيش');
    const hit = hits.find((h) => h.ruleId === 'suicidal-ideation');
    expect(hit).toBeDefined();
    expect(hit?.severity).toBe('emergency');
  });

  it('detects dyspnea in dialect', () => {
    const hits = scanRedFlags('حاسس إني بختنق ومش قادر أتنفس');
    expect(hits.map((h) => h.ruleId)).toContain('severe-dyspnea');
  });

  it('marks explicitly negated symptoms as negated (pertinent negative)', () => {
    const hits = scanRedFlags('عندي كحة بس مفيش ألم في الصدر');
    const hit = hits.find((h) => h.ruleId === 'chest-pain');
    expect(hit).toBeDefined();
    expect(hit?.negated).toBe(true);
  });

  it('recognizes a negator carrying a waw clitic', () => {
    const hits = scanRedFlags('عندي كحة ومفيش ألم في الصدر');
    const hit = hits.find((h) => h.ruleId === 'chest-pain');
    expect(hit?.negated).toBe(true);
  });

  it('does not let a distant negator suppress a match', () => {
    // negator is more than 3 tokens before the phrase — must still escalate
    const hits = scanRedFlags('مش فاكر امتى بدأ بس حاسس بألم في الصدر دلوقتي');
    const hit = hits.find((h) => h.ruleId === 'chest-pain');
    expect(hit?.negated).toBe(false);
  });

  it('tolerates an intensifier inside the phrase', () => {
    // regression: found unmatched while driving the demo like a user
    const hits = scanRedFlags('عندي ألم جامد في صدري');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('tolerates a run of intensifiers inside the phrase', () => {
    const hits = scanRedFlags('عندي ألم جامد قوي خالص في صدري');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('tolerates an MSA intensifier inside the phrase', () => {
    const hits = scanRedFlags('أشعر بألم شديد في الصدر');
    expect(hits.map((h) => h.ruleId)).toContain('chest-pain');
  });

  it('escalates a denial of the intensified phrase (no *severe* chest pain)', () => {
    const hits = scanRedFlags('مفيش ألم جامد في الصدر');
    const hit = hits.find((h) => h.ruleId === 'chest-pain');
    expect(hit?.negated).toBe(false);
  });

  it('does not skip arbitrary non-intensifier words inside a phrase', () => {
    // "pain in my leg and my chest hurts a bit" must not match via skipping
    expect(
      scanRedFlags('عندي ألم بسيط ومحتمل في رجلي').map((h) => h.ruleId),
    ).not.toContain('chest-pain');
  });

  it('returns nothing for a benign complaint', () => {
    expect(scanRedFlags('عندي كحة خفيفة من يومين وشوية رشح')).toEqual([]);
  });

  it('returns nothing for empty input', () => {
    expect(scanRedFlags('')).toEqual([]);
  });

  it('reports at most one hit per rule', () => {
    const hits = scanRedFlags('ألم في الصدر ووجع في صدري');
    expect(hits.filter((h) => h.ruleId === 'chest-pain')).toHaveLength(1);
  });
});

describe('detectEscalations', () => {
  it('excludes negated matches', () => {
    const escalations = detectEscalations('مفيش ألم في الصدر الحمد لله');
    expect(escalations).toEqual([]);
  });

  it('includes un-negated matches', () => {
    const escalations = detectEscalations('بطني بتوجعني جامد');
    expect(escalations.map((h) => h.ruleId)).toContain('severe-abdominal-pain');
  });
});

describe('escalationLevel', () => {
  it('is null when nothing matched', () => {
    expect(escalationLevel(scanRedFlags('كله تمام'))).toBeNull();
  });

  it('is null when the only match is negated', () => {
    expect(escalationLevel(scanRedFlags('مفيش ألم في الصدر'))).toBeNull();
  });

  it('is urgent for urgent-only matches', () => {
    expect(escalationLevel(scanRedFlags('عندي خفقان شديد'))).toBe('urgent');
  });

  it('emergency outranks urgent', () => {
    const hits = scanRedFlags('عندي خفقان شديد وألم في الصدر');
    expect(escalationLevel(hits)).toBe('emergency');
  });
});
