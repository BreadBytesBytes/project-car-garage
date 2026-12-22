import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isHttpUrl,
  SupabaseInboxService,
} from '../apps/mobile/src/services/inbox.ts';

const inboxRow = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  garage_id: '11111111-1111-4111-8111-111111111111',
  vehicle_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  event_id: null,
  work_plan_id: null,
  raw_text: 'passenger rear wheel bearing making noise',
  attachment_ids: [],
  saved_url: null,
  suggested_type: null,
  suggested_component_area: null,
  classification_confidence: null,
  classification_method: 'none',
  status: 'active',
  processed_destination_type: null,
  created_at: '2026-10-08T22:00:00.000Z',
  updated_at: '2026-10-08T22:00:00.000Z',
  processed_at: null,
};

test('InboxService fetches a search-selected saved capture directly and handles missing records', async () => {
  const calls = [];
  const service = new SupabaseInboxService({
    async rpc(name, input) {
      calls.push({ name, input });
      return {
        data: {
          ...inboxRow,
          status: 'processed',
          processed_destination_type: 'research',
        },
        error: null,
      };
    },
  });
  const result = await service.get(inboxRow.id);
  assert.equal(result.ok, true);
  assert.equal(result.data.processedDestinationType, 'research');
  assert.deepEqual(calls, [
    { name: 'get_inbox_item', input: { requested_inbox_item_id: inboxRow.id } },
  ]);
  const missing = new SupabaseInboxService({
    async rpc() {
      return { data: null, error: null };
    },
  });
  assert.equal((await missing.get(inboxRow.id)).error.code, 'NOT_FOUND');
});

test('InboxService validates then captures original content and context', async () => {
  const calls = [];
  const service = new SupabaseInboxService({
    rpc: async (name, input) => {
      calls.push({ name, input });
      return { data: inboxRow, error: null };
    },
  });

  assert.equal((await service.capture({ rawText: '  ' })).ok, false);
  assert.equal(
    (await service.capture({ savedUrl: 'javascript:alert(1)' })).ok,
    false,
  );

  const result = await service.capture({
    vehicleId: inboxRow.vehicle_id,
    rawText: ` ${inboxRow.raw_text} `,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.rawText, inboxRow.raw_text);
  assert.equal(result.data.vehicleId, inboxRow.vehicle_id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'capture_inbox_item');
  assert.equal(calls[0].input.capture_raw_text, inboxRow.raw_text);
});

test('InboxService accepts only reopenable HTTP and HTTPS references', async () => {
  const calls = [];
  const service = new SupabaseInboxService({
    rpc: async (name, input) => {
      calls.push({ name, input });
      return {
        data: {
          ...inboxRow,
          raw_text: input.capture_raw_text,
          saved_url: input.capture_saved_url,
        },
        error: null,
      };
    },
  });

  assert.equal(isHttpUrl('https://example.com/product?id=123'), true);
  assert.equal(isHttpUrl('http://example.com/forum/thread'), true);
  assert.equal(isHttpUrl('javascript:alert(1)'), false);
  assert.equal(isHttpUrl('example.com/product'), false);

  const invalid = await service.capture({ savedUrl: 'example.com/product' });
  const captured = await service.capture({
    rawText: 'Compare fitment later',
    savedUrl: ' https://example.com/product?id=123 ',
  });

  assert.equal(invalid.ok, false);
  assert.equal(captured.ok, true);
  assert.equal(captured.data.rawText, 'Compare fitment later');
  assert.equal(captured.data.savedUrl, 'https://example.com/product?id=123');
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].input.capture_saved_url,
    'https://example.com/product?id=123',
  );
});

test('InboxService lists and applies controlled lifecycle operations', async () => {
  const calls = [];
  const service = new SupabaseInboxService({
    rpc: async (name, input) => {
      calls.push({ name, input });
      const data =
        name === 'get_inbox_items'
          ? [inboxRow]
          : {
              ...inboxRow,
              status: name === 'process_inbox_item' ? 'processed' : 'dismissed',
              processed_destination_type:
                name === 'process_inbox_item' ? 'issue' : null,
              processed_at: '2026-10-08T22:05:00.000Z',
            };
      return { data, error: null };
    },
  });

  const listed = await service.list();
  const invalid = await service.process(inboxRow.id, 'other');
  const processed = await service.process(inboxRow.id, 'issue');
  const dismissed = await service.dismiss(inboxRow.id);

  assert.equal(listed.ok, true);
  assert.equal(listed.data[0].rawText, inboxRow.raw_text);
  assert.equal(invalid.ok, false);
  assert.equal(processed.ok, true);
  assert.equal(processed.data.processedDestinationType, 'issue');
  assert.equal(dismissed.ok, true);
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['get_inbox_items', 'process_inbox_item', 'dismiss_inbox_item'],
  );
});
