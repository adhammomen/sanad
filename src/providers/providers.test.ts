import { describe, expect, it } from 'vitest';
import { DEFAULT_PROVIDER_ID, getProvider, PROVIDERS } from './index';
import { offlineProvider } from './offline';

describe('provider registry', () => {
  it('defaults to the offline provider', () => {
    expect(DEFAULT_PROVIDER_ID).toBe('offline');
    expect(getProvider(DEFAULT_PROVIDER_ID)).toBe(offlineProvider);
    expect(getProvider(DEFAULT_PROVIDER_ID).offline).toBe(true);
  });

  it('throws on an unknown provider id, naming the known ones', () => {
    expect(() => getProvider('gpt-9')).toThrow(/Unknown provider 'gpt-9'.*offline/);
  });

  it('has unique provider ids', () => {
    const ids = PROVIDERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('offline provider', () => {
  it('always defers to the engine text', async () => {
    const result = await offlineProvider.phrase({
      // The offline provider ignores its context entirely.
      session: undefined as never,
      engineReply: { kind: 'question', textAr: 'سؤال' },
      patientText: 'إجابة',
    });
    expect(result).toBeNull();
  });
});
