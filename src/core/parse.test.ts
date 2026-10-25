import { describe, expect, it } from 'vitest';
import { normalizeArabic } from './normalize';
import { parseDuration, parseSeverity } from './parse';

const dur = (text: string) => parseDuration(normalizeArabic(text));
const sev = (text: string) => parseSeverity(normalizeArabic(text));

describe('parseDuration', () => {
  it('parses digit + unit', () => {
    expect(dur('من 3 أيام')).toEqual({ value: 3, unit: 'day' });
  });

  it('parses Arabic-Indic digits', () => {
    expect(dur('بقالي ٥ ساعات')).toEqual({ value: 5, unit: 'hour' });
  });

  it('parses number words', () => {
    expect(dur('من تلات أسابيع')).toEqual({ value: 3, unit: 'week' });
  });

  it('parses dual forms', () => {
    expect(dur('بقالي يومين')).toEqual({ value: 2, unit: 'day' });
    expect(dur('من ساعتين تقريبا')).toEqual({ value: 2, unit: 'hour' });
    expect(dur('شهرين')).toEqual({ value: 2, unit: 'month' });
  });

  it('parses relative words', () => {
    expect(dur('من امبارح')).toEqual({ value: 1, unit: 'day' });
  });

  it('treats a bare unit as one', () => {
    expect(dur('من أسبوع')).toEqual({ value: 1, unit: 'week' });
    expect(dur('بقالها سنة')).toEqual({ value: 1, unit: 'year' });
  });

  it('is robust to taa-marbuta spelling variants', () => {
    expect(dur('من ساعه')).toEqual({ value: 1, unit: 'hour' });
  });

  it('returns null when nothing parses', () => {
    expect(dur('مش فاكر بصراحة')).toBeNull();
    expect(dur('')).toBeNull();
  });
});

describe('parseSeverity', () => {
  it('parses explicit N من 10', () => {
    expect(sev('تقريبا 7 من 10')).toBe(7);
  });

  it('parses Arabic-Indic N من 10', () => {
    expect(sev('٨ من ١٠')).toBe(8);
  });

  it('parses a bare in-range number', () => {
    expect(sev('6')).toBe(6);
    expect(sev('حوالي ٤')).toBe(4);
  });

  it('parses number words', () => {
    expect(sev('تمانية من عشرة تقريبا')).toBe(8);
  });

  it('ignores out-of-range numbers', () => {
    expect(sev('من 15 سنة')).toBeNull();
  });

  it('maps descriptive words', () => {
    expect(sev('الألم جامد أوي')).toBe(8);
    expect(sev('وجع خفيف')).toBe(3);
    expect(sev('متوسط يعني')).toBe(5);
  });

  it('maps intolerable-pain phrases to 10', () => {
    expect(sev('ألم مش مستحمل خالص')).toBe(10);
  });

  it('prefers an explicit number over words', () => {
    expect(sev('شديد جدا يمكن 9 من 10')).toBe(9);
  });

  it('returns null when nothing parses', () => {
    expect(sev('مش عارف أقيمه')).toBeNull();
  });
});
