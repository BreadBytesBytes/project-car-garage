import { gatewayHandler } from '../../../packages/ai/src/handler.ts';
import { OpenAIProvider } from '../../../packages/ai/src/provider.ts';
import type { GatewayStore } from '../../../packages/ai/src/gateway.ts';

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
  }),
);
