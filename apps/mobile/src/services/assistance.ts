import type {
  AssistanceContext,
  AssistanceOutput,
} from '@project-car-garage/ai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapAttachment, type AttachmentRow } from './attachments.ts';

export type AudioTranscript = {
  transcript: string | null;
  status: 'not_requested' | 'pending' | 'completed' | 'failed';
  revision: number;
  editedAt: string | null;
  model: string | null;
};
export type AssistanceResult = {
  status: string;
  output?: AssistanceOutput;
  context?: AssistanceContext;
};
export const assistanceMessage = (status: string) =>
  ({
    target_removed:
      'The transcript target was removed while the request was running. No note was recreated.',
    off: 'AI is off. Your saved material is unchanged.',
    unconfigured:
      'This optional AI operation is not configured. Your saved material is unchanged.',
    sources_missing:
      'Saved source text is not available. Open the original source; no technical summary was generated.',
    safety_source_only:
      'Use the original authoritative source for this safety-critical subject.',
    unsupported_audio:
      'This recording is outside the supported transcription formats or limits. The original audio is retained.',
    no_candidates:
      'No additional connections are available from the saved tasks.',
    deterministic_first:
      'Reload the Work Plan to load its ordinary suggestions first.',
    conflict:
      'The transcript changed during this request. Your saved edit was retained; reload to see it.',
    budget:
      'The monthly AI budget has no room for this request. Core garage actions still work.',
    busy: 'This request is already in progress. Try reloading shortly.',
    input_limit:
      'The saved input is too large for this optional operation. Your data is unchanged.',
    retry_required:
      'The previous request did not complete. Retry deliberately to start a new request.',
  })[status] ??
  'The optional operation could not finish. Your saved material is retained; retry when connected.';
function transcript(value: unknown): AudioTranscript {
  if (!value || typeof value !== 'object')
    throw Error('Transcript could not be loaded.');
  const v = value as AudioTranscript;
  if (
    !(v.transcript === null || typeof v.transcript === 'string') ||
    !['not_requested', 'pending', 'completed', 'failed'].includes(v.status) ||
    !Number.isSafeInteger(v.revision) ||
    v.revision < 0
  )
    throw Error('Transcript could not be loaded.');
  return v;
}
export class SupabaseAssistanceService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }
  async getTranscript(attachmentId: string) {
    const { data, error } = await this.client.rpc('get_audio_transcript', {
      requested_attachment_id: attachmentId,
    });
    if (error)
      throw Error('Transcript could not be loaded. Retry when connected.');
    return transcript(data);
  }
  async saveTranscript(attachmentId: string, revision: number, text: string) {
    if (!text.trim() || text.trim().length > 50000)
      throw Error('Enter transcript text (up to 50,000 characters).');
    const { data, error } = await this.client.rpc('save_audio_transcript', {
      requested_attachment_id: attachmentId,
      expected_revision: revision,
      transcript_text: text.trim(),
    });
    if (error)
      throw Error(
        error.code === '40001'
          ? 'Transcript changed elsewhere. Keep your text and reload the saved version before trying again.'
          : 'Transcript could not be saved. Your text is retained; retry.',
      );
    return transcript(data);
  }
  async request(
    operation: 'transcription' | 'source_summary' | 'related_reasoning',
    targetId: string,
    sourceKind: 'attachment' | 'reference' | 'knowledge' | 'work_plan',
    requestId: string,
  ): Promise<AssistanceResult> {
    const { data, error } = await this.client.functions.invoke('ai-gateway', {
      body: { operation, targetId, sourceKind, requestId },
    });
    if (error || !data || typeof data.status !== 'string')
      return { status: 'unavailable' };
    return data as AssistanceResult;
  }
  async voices(cursor?: { createdAt: string; id: string }) {
    const { data, error } = await this.client.rpc('get_voice_notes', {
      before_at: cursor?.createdAt ?? null,
      before_id: cursor?.id ?? null,
    });
    if (
      error ||
      !data ||
      !Array.isArray(data.items) ||
      typeof data.hasMore !== 'boolean'
    )
      throw Error('Voice notes could not be loaded. Retry when connected.');
    return {
      items: (data.items as AttachmentRow[]).map(mapAttachment),
      hasMore: data.hasMore as boolean,
    };
  }
  async operationSettings(): Promise<
    Record<string, { configured: boolean; model: string | null }>
  > {
    const { data, error } = await this.client.rpc('get_ai_operation_settings');
    if (error || !data)
      throw Error('Optional operation availability could not be loaded.');
    return data;
  }
}
