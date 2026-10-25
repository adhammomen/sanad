/**
 * Provider registry. To plug in a real model backend, implement
 * `ModelProvider` (see `src/core/provider.ts` for the contract and its
 * safety constraints) and add it to PROVIDERS.
 */

import type { ModelProvider } from '../core/provider';
import { offlineProvider } from './offline';

export const PROVIDERS: ModelProvider[] = [offlineProvider];

export const DEFAULT_PROVIDER_ID = offlineProvider.id;

export function getProvider(id: string): ModelProvider {
  const provider = PROVIDERS.find((p) => p.id === id);
  if (provider === undefined) {
    const known = PROVIDERS.map((p) => p.id).join(', ');
    throw new Error(`Unknown provider '${id}' (known: ${known})`);
  }
  return provider;
}
