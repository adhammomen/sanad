import { describe, expect, it } from 'vitest';
import { normalizeArabic, tokenize, tokenizeClauses } from './normalize';

describe('normalizeArabic', () => {
  it('strips diacritics', () => {
    expect(normalizeArabic('أَلَمٌ فِي الصَّدْرِ')).toBe('الم في الصدر');
  });

  it('unifies alef/hamza variants', () => {
    expect(normalizeArabic('أإآٱ')).toBe('اااا');
    expect(normalizeArabic('مفاجئ')).toBe('مفاجي');
    expect(normalizeArabic('مؤلم')).toBe('مولم');
  });

  it('maps taa marbuta and alef maqsura', () => {
    expect(normalizeArabic('صعوبة')).toBe('صعوبه');
    expect(normalizeArabic('أغمى')).toBe('اغمي');
  });

  it('removes tatweel', () => {
    expect(normalizeArabic('ألـــم')).toBe('الم');
  });

  it('converts Arabic-Indic digits', () => {
    expect(normalizeArabic('من ٣ أيام')).toBe('من 3 ايام');
    expect(normalizeArabic('۴۵ دقيقة')).toBe('45 دقيقه');
  });

  it('collapses punctuation and whitespace', () => {
    expect(normalizeArabic('  ألم،،، في - الصدر؟! ')).toBe('الم في الصدر');
  });

  it('handles empty and whitespace-only input', () => {
    expect(normalizeArabic('')).toBe('');
    expect(normalizeArabic('   ')).toBe('');
  });
});

describe('tokenize', () => {
  it('splits normalized text into words', () => {
    expect(tokenize(normalizeArabic('ألم في الصدر'))).toEqual(['الم', 'في', 'الصدر']);
  });

  it('returns empty array for empty input', () => {
    expect(tokenize('')).toEqual([]);
  });
});

describe('tokenizeClauses', () => {
  const samples = [
    'لا، عندي ألم في الصدر',
    'لا بس عندي ألم في صدري؟ وكمان: بختنق…',
    'مفيش سخونية — بس عايز أموت\nوالنهارده أغمى عليا.',
    'أَلَمٌ فِي الصَّدْرِ (من ساعة) «جامد»',
    '',
  ];

  it('yields exactly the tokens the matcher always used', () => {
    for (const s of samples) {
      expect(tokenizeClauses(s).tokens).toEqual(tokenize(normalizeArabic(s)));
    }
  });

  it('starts a new clause at a comma, so "لا،" cannot govern what follows', () => {
    const { tokens, clause } = tokenizeClauses('لا، عندي ألم في الصدر');
    expect(tokens[0]).toBe('لا');
    expect(clause[0]).not.toBe(clause[1]);
  });

  it('starts a new clause at بس and at a bare و', () => {
    const a = tokenizeClauses('مفيش سخونية بس عايز أموت');
    expect(a.clause[1]).not.toBe(a.clause[2]);
    const b = tokenizeClauses('مفيش سخونية و ضيق في التنفس');
    expect(b.clause[1]).not.toBe(b.clause[2]);
  });

  it('marks a clause closed by a question mark', () => {
    const { clause, questionClause } = tokenizeClauses('مفيش ألم في الصدر؟ لا');
    expect(questionClause[clause[0] ?? -1]).toBe(true);
    expect(questionClause[clause[clause.length - 1] ?? -1]).toBe(false);
  });
});
