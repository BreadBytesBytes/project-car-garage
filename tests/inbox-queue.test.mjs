import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  retryPendingInboxCaptures,
  saveInboxCapture,
} from '../apps/mobile/src/services/inboxQueue.ts';

const root = new URL('../', import.meta.url);

function createStore() {
  const pending = [];
  const events = [];
  return {
    events,
    pending,
    store: {
      async add(input) {
        events.push('add');
        pending.push({
          id: 1,
          input,
          createdAt: '2026-10-08T23:00:00.000Z',
          retryCount: 0,
          lastError: null,
        });
        return 1;
      },
      async list() {
        return [...pending];
      },
      async remove(id) {
        events.push('remove');
        pending.splice(
          pending.findIndex((capture) => capture.id === id),
          1,
        );
      },
      async recordFailure(id, message) {
        events.push('failure');
        const capture = pending.find((item) => item.id === id);
        capture.retryCount += 1;
        capture.lastError = message;
      },
    },
  };
}

const capturedItem = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  rawText: 'passenger rear wheel bearing making noise',
};

test('Quick Add writes locally before sending and clears successful captures', async () => {
  const { events, pending, store } = createStore();
  const service = {
    async capture() {
      events.push('capture');
      return { ok: true, data: capturedItem };
    },
  };

  const result = await saveInboxCapture(service, store, {
    rawText: capturedItem.rawText,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.state, 'saved');
  assert.deepEqual(events, ['add', 'capture', 'remove']);
  assert.equal(pending.length, 0);
});

test('Quick Add retains offline captures and retries them later', async () => {
  const { pending, store } = createStore();
  const linked = [];
  const offlineService = {
    async capture() {
      return {
        ok: false,
        error: { code: 'UNAVAILABLE', message: 'Offline.' },
      };
    },
  };

  const queued = await saveInboxCapture(offlineService, store, {
    rawText: capturedItem.rawText,
  });
  assert.equal(queued.ok, true);
  assert.equal(queued.data.state, 'queued');
  assert.equal(pending[0].retryCount, 1);

  const retried = await retryPendingInboxCaptures(
    {
      async capture() {
        return { ok: true, data: capturedItem };
      },
    },
    store,
    async (item, input) => linked.push({ item, input }),
  );
  assert.deepEqual(retried, { pending: 0, synced: 1 });
  assert.equal(pending.length, 0);
  assert.equal(linked.length, 1);
  assert.equal(linked[0].item.id, capturedItem.id);
  assert.equal(linked[0].input.rawText, capturedItem.rawText);
});

test('local queues share one SQLite database open on web', async () => {
  const [database, inboxQueue, attachmentQueue] = await Promise.all([
    readFile(
      new URL('apps/mobile/src/services/localDatabase.ts', root),
      'utf8',
    ),
    readFile(new URL('apps/mobile/src/services/inboxQueue.ts', root), 'utf8'),
    readFile(
      new URL('apps/mobile/src/services/attachmentQueue.ts', root),
      'utf8',
    ),
  ]);

  assert.match(database, /database \?\?= import\('expo-sqlite'\)/);
  assert.match(inboxQueue, /getLocalDatabase\(\)/);
  assert.match(attachmentQueue, /getLocalDatabase\(\)/);
  assert.doesNotMatch(inboxQueue, /openDatabaseAsync/);
  assert.doesNotMatch(attachmentQueue, /openDatabaseAsync/);
});
