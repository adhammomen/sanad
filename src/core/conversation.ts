/**
 * Conversation controller.
 *
 * Owns one intake session and its transcript, and sits between the UI
 * and the model provider. This is where the safety invariants live:
 *
 * - escalation and closing replies always use the engine's text verbatim;
 *   the provider is not called for them at all;
 * - a provider that throws, or returns null/blank text, silently falls
 *   back to the engine's canned text — a broken backend degrades to the
 *   offline experience, never to a stuck or unsafe conversation.
 */

import { buildSummary, type ClinicalSummary } from './summary';
import {
  advance,
  createSession,
  currentQuestion,
  DISCLAIMER_AR,
  type IntakeReply,
  type IntakeSession,
} from './intake';
import type { ModelProvider } from './provider';

export type MessageKind = IntakeReply['kind'] | 'disclaimer';

export interface ConversationMessage {
  role: 'assistant' | 'patient';
  /** Set on assistant messages only. */
  kind?: MessageKind;
  textAr: string;
}

const PHRASABLE_KINDS: ReadonlySet<IntakeReply['kind']> = new Set([
  'question',
  'reprompt',
]);

export class Conversation {
  private session: IntakeSession = createSession();
  private started = false;
  readonly messages: ConversationMessage[] = [];

  constructor(private readonly provider: ModelProvider) {}

  getSession(): IntakeSession {
    return this.session;
  }

  isOver(): boolean {
    return this.session.status !== 'active';
  }

  summary(): ClinicalSummary {
    return buildSummary(this.session);
  }

  /** Opening turn: the disclaimer followed by the first question. */
  async start(): Promise<ConversationMessage[]> {
    if (this.started) throw new Error('Conversation already started');
    this.started = true;

    const firstStep = currentQuestion(this.session);
    if (firstStep === null) throw new Error('Fresh session has no first step');
    const opening = await this.render(
      { kind: 'question', textAr: firstStep.promptAr },
      '',
    );
    const turn: ConversationMessage[] = [
      { role: 'assistant', kind: 'disclaimer', textAr: DISCLAIMER_AR },
      opening,
    ];
    this.messages.push(...turn);
    return turn;
  }

  /**
   * Feed one patient message in; returns the assistant messages produced
   * by this turn (the transcript records both sides).
   */
  async send(patientText: string): Promise<ConversationMessage[]> {
    if (!this.started) throw new Error('Conversation not started');
    this.messages.push({ role: 'patient', textAr: patientText });

    const { session, reply } = advance(this.session, patientText);
    this.session = session;
    const rendered = await this.render(reply, patientText);
    this.messages.push(rendered);
    return [rendered];
  }

  /**
   * Turn an engine reply into the assistant message to show. Only
   * phrasable kinds ever reach the provider; anything else — and any
   * provider failure — uses the engine's text verbatim.
   */
  private async render(
    reply: IntakeReply,
    patientText: string,
  ): Promise<ConversationMessage> {
    let textAr = reply.textAr;
    if (PHRASABLE_KINDS.has(reply.kind)) {
      try {
        const phrased = await this.provider.phrase({
          session: this.session,
          engineReply: reply,
          patientText,
        });
        if (phrased !== null && phrased.trim().length > 0) {
          textAr = phrased.trim();
        }
      } catch {
        // Provider failure degrades to the engine's canned text.
      }
    }
    return { role: 'assistant', kind: reply.kind, textAr };
  }
}
