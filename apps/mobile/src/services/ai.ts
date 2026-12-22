import { classifyInbox, type Classification } from '@project-car-garage/ai';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AISettings = {
  mode: 'off' | 'on_demand';
  configured: boolean;
  monthlyBudgetUsd: number;
  projectRemainingUsd: number;
  ownReservedOrEstimatedUsd: number;
  model: string | null;
};
export const aiStatusMessage = (status: string) =>
  ({
    off: 'AI is off. Choose a destination manually.',
    unconfigured:
      'AI is not configured on this server. Choose a destination manually.',
    budget:
      'The monthly AI budget has no room for this request. All manual actions still work.',
    busy: 'This suggestion is already being requested. Try again shortly.',
    input_limit:
      'This capture is too long for AI classification. Choose a destination manually.',
    retry_required:
      'This request did not complete. Retry to start a new request.',
  })[status] ??
  'AI could not provide a suggestion. Your capture is unchanged; retry or choose manually.';

function settings(value: unknown): AISettings {
  if (!value || typeof value !== 'object')
    throw Error('AI settings are unavailable.');
  const v = value as AISettings;
  if (
    !['off', 'on_demand'].includes(v.mode) ||
    typeof v.configured !== 'boolean' ||
    ![
      v.monthlyBudgetUsd,
      v.projectRemainingUsd,
      v.ownReservedOrEstimatedUsd,
    ].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) ||
    !(v.model === null || typeof v.model === 'string')
  )
    throw Error('AI settings are unavailable.');
  return v;
}
export class SupabaseAIService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }
  async getSettings(): Promise<AISettings> {
    const result = await this.client.rpc('get_ai_settings');
    if (result.error)
      throw Error('AI settings could not be loaded. Retry when connected.');
    return settings(result.data);
  }
  async saveMode(mode: AISettings['mode']): Promise<AISettings> {
    const result = await this.client.rpc('save_ai_mode', {
      requested_mode: mode,
    });
    if (result.error)
      throw Error('AI mode could not be saved. Retry when connected.');
    return settings(result.data);
  }
  async classify(
    text: string,
    requestId: string,
  ): Promise<{ classification?: Classification; message?: string }> {
    const rule = classifyInbox(text);
    if (rule) return { classification: rule };
    const result = await this.client.functions.invoke('ai-gateway', {
      body: { operation: 'inbox_classification', text, requestId },
    });
    if (result.error) return { message: aiStatusMessage('unavailable') };
    const c = result.data?.classification as Classification | undefined;
    if (
      ['rules', 'cached', 'completed'].includes(result.data?.status) &&
      c &&
      ['issue', 'task', 'part', 'research', 'note'].includes(c.destination) &&
      ['ai', 'rules'].includes(c.method) &&
      typeof c.reason === 'string' &&
      c.reason.length <= 200 &&
      typeof c.confidence === 'number' &&
      Number.isFinite(c.confidence) &&
      c.confidence >= 0 &&
      c.confidence <= 1
    )
      return { classification: c };
    return { message: aiStatusMessage(result.data?.status) };
  }
}
