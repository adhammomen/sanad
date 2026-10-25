/**
 * The default provider: fully offline and deterministic.
 *
 * It defers every reply to the engine's canned Egyptian-Arabic text by
 * returning null, which is exactly the fallback path the conversation
 * controller uses when any provider fails. That makes the offline
 * provider both the zero-key demo backend and the reference for what a
 * provider is allowed to do: phrasing only, never flow or safety.
 */

import type { ModelProvider } from '../core/provider';

export const offlineProvider: ModelProvider = {
  id: 'offline',
  labelEn: 'Offline deterministic engine',
  offline: true,
  async phrase() {
    return null;
  },
};
