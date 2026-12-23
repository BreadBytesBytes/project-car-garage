import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

if (process.argv.includes('--help')) {
  console.log(
    'Usage: node scripts/extract-knowledge-candidate.mjs SOURCE_UUID [REQUEST_UUID]\nDevelopment only. Requires GARAGE_CURATOR_ACCESS_TOKEN in the environment. The authenticated account must have the trusted garage_curator app-metadata flag. Creates an unverified draft only.',
  );
} else {
  try {
    if (existsSync('apps/mobile/.env.local'))
      process.loadEnvFile('apps/mobile/.env.local');
    const sourceId = process.argv[2],
      requestId = process.argv[3] ?? randomUUID(),
      uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!sourceId || !uuid.test(sourceId) || !uuid.test(requestId))
      throw Error('Provide a source UUID and optional request UUID.');
    const base = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, ''),
      token = process.env.GARAGE_CURATOR_ACCESS_TOKEN;
    if (base !== 'https://dtgvcgruvslvokivftln.supabase.co')
      throw Error(
        'This helper is restricted to the linked development project.',
      );
    if (!token)
      throw Error(
        'Set the curator access token in the environment; never pass it as an argument or paste it in chat.',
      );
    const response = await fetch(base + '/functions/v1/ai-gateway', {
      method: 'POST',
      signal: AbortSignal.timeout(90000),
      headers: {
        Authorization: 'Bearer ' + token,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        operation: 'knowledge_draft',
        targetId: sourceId,
        sourceKind: 'source',
        requestId,
      }),
    });
    if (!response.ok)
      throw Error(
        'Administrative request was not accepted. Check the account and development configuration.',
      );
    const result = await response.json();
    console.log(
      JSON.stringify({
        status: result.status,
        claimId: result.output?.claimId ?? null,
        requestId,
      }),
    );
    if (!['completed', 'cached', 'previously_reviewed'].includes(result.status))
      process.exitCode = 1;
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Administrative request failed.',
    );
    process.exitCode = 1;
  }
}
