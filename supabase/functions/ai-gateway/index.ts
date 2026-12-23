import { gatewayHandler } from '../../../packages/ai/src/handler.ts';
import { OpenAIProvider } from '../../../packages/ai/src/provider.ts';
import type { GatewayStore } from '../../../packages/ai/src/gateway.ts';
import {
  assistWithGateway,
  type AssistanceStore,
  type AssistanceOperation,
} from '../../../packages/ai/src/assistance.ts';
import {
  transcribeWithGateway,
  OpenAITranscriptionProvider,
  type TranscriptionStore,
} from '../../../packages/ai/src/transcription.ts';
import { maxAudioBytes } from '../../../packages/ai/src/audio.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const providerKey = Deno.env.get('OPENAI_API_KEY');

async function rpc<T>(name: string, body: unknown = {}): Promise<T> {
  const result = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!result.ok) throw Error('AI storage unavailable.');
  const text = await result.text();
  return (text ? JSON.parse(text) : null) as T;
}
const store: GatewayStore = {
  policy: (ownerId) =>
    rpc('get_ai_provider_policy', { requested_owner_id: ownerId }),
  cached: (input) =>
    rpc('get_ai_cached_result', {
      requested_owner_id: input.ownerId,
      requested_cache_key: input.cacheKey,
    }),
  reserve: (input) =>
    rpc('reserve_ai_request', {
      request_id: input.requestId,
      requested_owner_id: input.ownerId,
      requested_operation: 'inbox_classification',
      requested_cache_key: input.cacheKey,
      requested_input_bytes: input.inputBytes,
    }),
  finish: (input) =>
    rpc('finish_ai_request', {
      request_id: input.requestId,
      requested_input_tokens: input.inputTokens,
      requested_output_tokens: input.outputTokens,
      validated_output: input.output,
    }),
};
const assistanceStore: AssistanceStore = {
  context: (input) =>
    rpc('get_ai_assistance_context', {
      requested_owner_id: input.ownerId,
      requested_operation: input.operation,
      requested_kind: input.kind,
      requested_target_id: input.targetId,
    }),
  policy: (ownerId, operation) =>
    rpc('get_ai_operation_policy', {
      requested_owner_id: ownerId,
      requested_operation: operation,
    }),
  cached: store.cached,
  reserve: (input) =>
    rpc('reserve_ai_operation', {
      request_id: input.requestId,
      requested_owner_id: input.ownerId,
      requested_operation: input.operation,
      requested_cache_key: input.cacheKey,
      requested_input_bytes: input.inputBytes,
      requested_target_id: input.targetId,
    }),
  finish: (input) =>
    rpc('finish_ai_assistance', {
      request_id: input.requestId,
      measured_input_tokens: input.inputTokens,
      measured_output_tokens: input.outputTokens,
      validated_output: input.output,
    }),
};
const transcriptionStore: TranscriptionStore = {
  context: (ownerId, attachmentId) =>
    rpc('get_ai_audio_context', {
      requested_owner_id: ownerId,
      requested_attachment_id: attachmentId,
    }),
  policy: (ownerId) =>
    rpc('get_ai_operation_policy', {
      requested_owner_id: ownerId,
      requested_operation: 'transcription',
    }),
  async download(ownerId, path) {
    const parts = path.split('/');
    if (
      parts[0] !== ownerId ||
      parts.some((v) => !v || v === '.' || v === '..')
    )
      throw Error('Invalid media path.');
    const response = await fetch(
      `${url}/storage/v1/object/garage-media/${parts.map(encodeURIComponent).join('/')}`,
      {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok || !response.body) throw Error('Audio unavailable.');
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > maxAudioBytes) {
        await reader.cancel();
        throw Error('Audio too large.');
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let position = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, position);
      position += chunk.length;
    }
    return bytes;
  },
  reserve: (input) =>
    rpc('reserve_ai_operation', {
      request_id: input.requestId,
      requested_owner_id: input.ownerId,
      requested_operation: 'transcription',
      requested_cache_key: input.cacheKey,
      requested_input_bytes: input.bytes,
      requested_audio_seconds: input.seconds,
      requested_target_id: input.attachmentId,
    }),
  begin: (requestId) =>
    rpc('begin_audio_transcription', { request_id: requestId }),
  finish: (requestId, result) =>
    rpc('finish_audio_transcription', {
      request_id: requestId,
      transcript_text: result?.text ?? null,
      measured_input_tokens: result?.inputTokens ?? null,
      measured_output_tokens: result?.outputTokens ?? null,
      measured_audio_seconds: result?.reportedSeconds ?? null,
    }),
};
Deno.serve(
  gatewayHandler({
    async authenticate(token) {
      const result = await fetch(`${url}/auth/v1/user`, {
        signal: AbortSignal.timeout(10000),
        headers: { apikey: anonKey, Authorization: token },
      });
      if (!result.ok) return null;
      const user = await result.json();
      return typeof user.id === 'string' ? user.id : null;
    },
    store,
    provider: providerKey ? new OpenAIProvider(providerKey) : null,
    assist: (input) =>
      input.operation === 'transcription'
        ? transcribeWithGateway(
            {
              ownerId: input.ownerId,
              requestId: input.requestId,
              attachmentId: input.targetId,
            },
            transcriptionStore,
            providerKey ? new OpenAITranscriptionProvider(providerKey) : null,
          )
        : assistWithGateway(
            { ...input, operation: input.operation as AssistanceOperation },
            assistanceStore,
            providerKey ? new OpenAIProvider(providerKey) : null,
          ),
  }),
);
