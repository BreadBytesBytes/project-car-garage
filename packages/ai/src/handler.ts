import { classifyWithGateway, type GatewayStore } from './gateway.ts';
import type { AIProvider } from './index.ts';

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function gatewayHandler(dependencies: {
  authenticate(token: string): Promise<string | null>;
  store: GatewayStore;
  provider: AIProvider | null;
}) {
  return async (request: Request): Promise<Response> => {
    const respond = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers });
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers });
    if (request.method !== 'POST')
      return respond({ status: 'method_not_allowed' }, 405);
    const token = request.headers.get('Authorization');
    if (!token?.startsWith('Bearer ') || token.length > 8192)
      return respond({ status: 'unauthenticated' }, 401);
    try {
      const ownerId = await dependencies.authenticate(token);
      if (!ownerId || !uuid.test(ownerId))
        return respond({ status: 'unauthenticated' }, 401);
      const reader = request.body?.getReader();
      if (!reader) return respond({ status: 'invalid_request' }, 400);
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 65536) {
          await reader.cancel();
          return respond({ status: 'input_limit' }, 413);
        }
        chunks.push(value);
      }
      const body = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.length;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder().decode(body));
      } catch {
        return respond({ status: 'invalid_request' }, 400);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        return respond({ status: 'invalid_request' }, 400);
      const input = parsed as Record<string, unknown>;
      if (
        Object.keys(input).sort().join(',') !== 'operation,requestId,text' ||
        input.operation !== 'inbox_classification' ||
        typeof input.text !== 'string' ||
        typeof input.requestId !== 'string' ||
        !uuid.test(input.requestId)
      )
        return respond({ status: 'invalid_request' }, 400);
      return respond(
        await classifyWithGateway(
          { ownerId, requestId: input.requestId, text: input.text },
          dependencies.store,
          dependencies.provider,
        ),
      );
    } catch {
      // Provider/network/database details and capture text never leave the server error boundary.
      return respond({ status: 'unavailable' });
    }
  };
}
