import { inspectAudio } from './audio.ts';

export interface TranscriptionProvider {
  transcribe(input: {
    bytes: Uint8Array;
    mime: string;
    extension: string;
    model: string;
  }): Promise<{
    text: string;
    inputTokens?: number;
    outputTokens?: number;
    reportedSeconds?: number;
  }>;
}
export interface TranscriptionStore {
  context(
    ownerId: string,
    attachmentId: string,
  ): Promise<{
    attachment: { storage_path: string };
    transcript: string | null;
    revision: number;
  }>;
  policy(
    ownerId: string,
  ): Promise<{ mode: string; enabled: boolean; model: string | null }>;
  download(ownerId: string, path: string): Promise<Uint8Array>;
  reserve(input: {
    ownerId: string;
    requestId: string;
    attachmentId: string;
    cacheKey: string;
    bytes: number;
    seconds: number;
  }): Promise<{ status: string; model?: string }>;
  begin(requestId: string): Promise<{ status: string }>;
  finish(
    requestId: string,
    result: {
      text: string;
      inputTokens?: number;
      outputTokens?: number;
      reportedSeconds?: number;
    } | null,
  ): Promise<{ status: string }>;
}
export async function fingerprint(value: unknown) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
}
export async function transcribeWithGateway(
  input: { ownerId: string; requestId: string; attachmentId: string },
  store: TranscriptionStore,
  provider: TranscriptionProvider | null,
) {
  const context = await store.context(input.ownerId, input.attachmentId);
  if (context.transcript) return { status: 'existing' };
  const policy = await store.policy(input.ownerId);
  if (policy.mode === 'off') return { status: 'off' };
  if (!policy.enabled || !policy.model || !provider)
    return { status: 'unconfigured' };
  const bytes = await store.download(
    input.ownerId,
    context.attachment.storage_path,
  );
  let audio: ReturnType<typeof inspectAudio>;
  try {
    audio = inspectAudio(bytes);
  } catch {
    return { status: 'unsupported_audio' };
  }
  const contentHash = await crypto.subtle.digest(
    'SHA-256',
    new Uint8Array(bytes),
  );
  const cacheKey = await fingerprint([
    'transcription',
    1,
    policy.model,
    input.attachmentId,
    context.revision,
    Array.from(new Uint8Array(contentHash)),
  ]);
  const reservation = await store.reserve({
    ...input,
    cacheKey,
    bytes: bytes.length,
    seconds: audio.seconds,
  });
  if (reservation.status !== 'reserved') return { status: reservation.status };
  try {
    if (reservation.model !== policy.model) throw Error('Policy changed.');
    const prepared = await store.begin(input.requestId);
    if (prepared.status !== 'ready') return prepared;
    const result = await provider.transcribe({
      bytes,
      mime: audio.mime,
      extension: audio.extension,
      model: reservation.model,
    });
    if (
      typeof result.text !== 'string' ||
      !result.text.trim() ||
      result.text.trim().length > 16000 ||
      [result.inputTokens, result.outputTokens].some(
        (n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0),
      )
    )
      throw Error('Invalid transcript.');
    if (
      result.reportedSeconds !== undefined &&
      (!Number.isFinite(result.reportedSeconds) ||
        result.reportedSeconds < 0 ||
        result.reportedSeconds > audio.seconds)
    )
      throw Error('Reported audio exceeds the inspected duration.');
    return await store.finish(input.requestId, result);
  } catch {
    await store.finish(input.requestId, null);
    return { status: 'unavailable' };
  }
}

export class OpenAITranscriptionProvider implements TranscriptionProvider {
  private readonly key: string;
  private readonly fetcher: typeof fetch;
  constructor(key: string, fetcher: typeof fetch = fetch) {
    this.key = key;
    this.fetcher = fetcher;
  }
  async transcribe(input: Parameters<TranscriptionProvider['transcribe']>[0]) {
    const form = new FormData();
    form.set('model', input.model);
    form.set('response_format', 'json');
    form.set(
      'file',
      new Blob([new Uint8Array(input.bytes)], { type: input.mime }),
      `voice.${input.extension}`,
    );
    const response = await this.fetcher(
      'https://api.openai.com/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.key}` },
        body: form,
        signal: AbortSignal.timeout(60000),
      },
    );
    if (!response.ok) throw Error('Transcription provider unavailable.');
    const data = await response.json();
    const usage = data.usage;
    if (!usage || !['tokens', 'duration'].includes(usage.type))
      throw Error('Missing transcription usage.');
    if (
      usage.type === 'duration' &&
      (typeof usage.seconds !== 'number' ||
        !Number.isFinite(usage.seconds) ||
        usage.seconds < 0)
    )
      throw Error('Invalid duration usage.');
    if (
      usage.type === 'tokens' &&
      (!Number.isSafeInteger(usage.input_tokens) ||
        usage.input_tokens < 0 ||
        !Number.isSafeInteger(usage.output_tokens) ||
        usage.output_tokens < 0)
    )
      throw Error('Invalid token usage.');
    return {
      text: data.text as string,
      ...(usage.type === 'tokens'
        ? {
            inputTokens: usage.input_tokens as number,
            outputTokens: usage.output_tokens as number,
          }
        : { reportedSeconds: usage.seconds as number }),
    };
  }
}
