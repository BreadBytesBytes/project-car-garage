import {
  classifyInbox,
  validateClassification,
  type AIProvider,
  type Classification,
} from './index.ts';

export type GatewayResult = { status: string; classification?: Classification };
export interface GatewayStore {
  policy(ownerId: string): Promise<{
    enabled: boolean;
    model: string | null;
    mode: 'off' | 'on_demand';
  }>;
  cached(input: { ownerId: string; cacheKey: string }): Promise<unknown | null>;
  reserve(input: {
    requestId: string;
    ownerId: string;
    cacheKey: string;
    inputBytes: number;
  }): Promise<{
    status: string;
    model?: string;
    maxOutputTokens?: number;
    maxInputTokens?: number;
    output?: unknown;
  }>;
  finish(input: {
    requestId: string;
    inputTokens: number | null;
    outputTokens: number | null;
    output: unknown | null;
  }): Promise<void>;
}

export async function classifyWithGateway(
  input: {
    ownerId: string;
    requestId: string;
    text: string;
  },
  store: GatewayStore,
  provider: AIProvider | null,
): Promise<GatewayResult> {
  const bytes = new TextEncoder().encode(input.text).length;
  if (bytes < 1 || bytes > 8000) return { status: 'input_limit' };
  const rule = classifyInbox(input.text);
  if (rule) return { status: 'rules', classification: rule };
  const policy = await store.policy(input.ownerId);
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      JSON.stringify(['inbox_classification', 1, policy.model, input.text]),
    ),
  );
  const cacheKey = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
  const cached = await store.cached({ ownerId: input.ownerId, cacheKey });
  if (cached !== null)
    return { status: 'cached', classification: validateClassification(cached) };
  if (policy.mode === 'off') return { status: 'off' };
  if (!provider) return { status: 'unconfigured' };
  const reservation = await store.reserve({
    ...input,
    cacheKey,
    inputBytes: bytes,
  });
  if (reservation.status === 'cached')
    return {
      status: 'cached',
      classification: validateClassification(reservation.output),
    };
  if (reservation.status !== 'reserved') return { status: reservation.status };
  // The reservation pins the model. A concurrent policy change must not bypass its price bound.
  if (
    reservation.model !== policy.model ||
    !reservation.model ||
    !reservation.maxOutputTokens ||
    !reservation.maxInputTokens
  ) {
    await store.finish({
      requestId: input.requestId,
      inputTokens: null,
      outputTokens: null,
      output: null,
    });
    return { status: 'unavailable' };
  }
  try {
    const result = await provider.classify({
      text: input.text,
      model: reservation.model,
      maxOutputTokens: reservation.maxOutputTokens,
    });
    const classification = validateClassification(result.output);
    if (
      !Number.isSafeInteger(result.inputTokens) ||
      !Number.isSafeInteger(result.outputTokens) ||
      result.inputTokens < 0 ||
      result.inputTokens > reservation.maxInputTokens ||
      result.outputTokens < 0 ||
      result.outputTokens > reservation.maxOutputTokens
    )
      throw Error('Invalid usage.');
    await store.finish({
      requestId: input.requestId,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      output: result.output,
    });
    return { status: 'completed', classification };
  } catch {
    await store.finish({
      requestId: input.requestId,
      inputTokens: null,
      outputTokens: null,
      output: null,
    });
    return { status: 'unavailable' };
  }
}
