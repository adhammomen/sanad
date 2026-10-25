/**
 * Model-provider contract.
 *
 * A provider's only job is to phrase conversational replies. It does not
 * control the intake flow, and it cannot alter safety behaviour:
 *
 * - the deterministic engine (`intake.ts`) decides which step comes next
 *   and whether to escalate — providers are consulted after that decision;
 * - escalation and closing messages are rendered from the engine's own
 *   text and the provider is never called for them, so a misbehaving (or
 *   prompt-injected) LLM provider cannot rewrite or suppress an emergency
 *   message;
 * - every patient message is red-flag-scanned before any provider output
 *   is produced.
 *
 * A provider may only re-phrase 'question' and 'reprompt' replies — for
 * example, an LLM acknowledging the previous answer in the patient's own
 * dialect before asking the next scripted question. Returning null (or
 * failing) falls back to the engine's canned text, which is how the
 * default offline provider works and why the demo runs with no API keys.
 */

import type { IntakeReply, IntakeSession } from './intake';

export interface ProviderContext {
  /** Session state after the engine consumed the patient's message. */
  session: IntakeSession;
  /** The engine's baseline reply; its kind is 'question' or 'reprompt'. */
  engineReply: IntakeReply;
  /** The patient message that triggered this reply; '' for the opening. */
  patientText: string;
}

export interface ModelProvider {
  /** Stable identifier used by the registry, e.g. 'offline'. */
  id: string;
  /** Short human-readable name, e.g. 'Offline deterministic engine'. */
  labelEn: string;
  /** True when the provider needs no network access and no keys. */
  offline: boolean;
  /**
   * Phrase the reply shown to the patient. Only ever called for replies
   * of kind 'question' or 'reprompt'. Return null to use the engine's
   * canned text; a thrown error or blank string falls back the same way.
   */
  phrase(ctx: ProviderContext): Promise<string | null>;
}
