import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseSearchService } from '../apps/mobile/src/services/search.ts';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';

test('search trims text, keeps punctuation literal, and explicitly scopes requests', async () => {
  const calls = [];
  const result = {
    id: vehicleId,
    type: 'part',
    entityType: 'vehicle_part',
    entityId: vehicleId,
    vehicleId,
    title: 'Pads',
    excerpt: 'PCG-123',
    savedUrl: null,
    occurredAt: '2026-10-14T12:00:00Z',
  };
  const service = new SupabaseSearchService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: [result], error: null };
    },
  });
  assert.deepEqual((await service.search(' PCG-123 ', vehicleId)).data, [
    result,
  ]);
  await service.search('https://example.test/sku?code=100%');
  assert.deepEqual(calls, [
    {
      name: 'search_garage',
      input: { search_text: 'PCG-123', requested_vehicle_id: vehicleId },
    },
    {
      name: 'search_garage',
      input: {
        search_text: 'https://example.test/sku?code=100%',
        requested_vehicle_id: null,
      },
    },
  ]);
});

test('blank queries do not hit the network and oversized queries are rejected', async () => {
  const service = new SupabaseSearchService({
    async rpc() {
      assert.fail('unexpected network call');
    },
  });
  assert.deepEqual(await service.search('  '), { ok: true, data: [] });
  assert.equal(
    (await service.search('x'.repeat(201))).error.code,
    'VALIDATION',
  );
});

test('search surfaces expected scope, permission, validation and connection failures', async () => {
  for (const [code, expected] of [
    ['P0002', 'NOT_FOUND'],
    ['42501', 'FORBIDDEN'],
    ['23514', 'VALIDATION'],
    ['22000', 'VALIDATION'],
    ['XX000', 'UNAVAILABLE'],
  ]) {
    const service = new SupabaseSearchService({
      async rpc() {
        return { data: null, error: { code } };
      },
    });
    assert.equal((await service.search('brakes')).error.code, expected);
  }
});
