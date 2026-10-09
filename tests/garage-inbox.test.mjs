import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('More opens the protected Garage Inbox route', async () => {
  const more = await readFile(
    new URL('apps/mobile/src/app/(tabs)/more.tsx', root),
    'utf8',
  );
  const layout = await readFile(
    new URL('apps/mobile/src/app/_layout.tsx', root),
    'utf8',
  );

  assert.match(more, /router\.push\('\/inbox'\)/);
  assert.match(more, /Open Garage Inbox/);
  assert.match(layout, /name="inbox"/);
  assert.match(layout, /title: 'Garage Inbox'/);
});

test('Garage Inbox offers the five manual destinations without Inbox Zero pressure', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/inbox.tsx', root),
    'utf8',
  );

  for (const destination of ['Issue', 'Task', 'Part', 'Research', 'Note']) {
    assert.match(screen, new RegExp(`label: '${destination}'`));
  }
  assert.match(screen, /advisory only/);
  assert.match(screen, /none yet — choose manually/);
  assert.match(screen, /There is no requirement to clear/);
  assert.doesNotMatch(screen, /Inbox Zero/);
});

test('Garage Inbox syncs offline captures before review and preserves source fields', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/inbox.tsx', root),
    'utf8',
  );

  assert.ok(
    screen.indexOf('syncPendingInbox(supabase)') <
      screen.indexOf('new SupabaseInboxService(supabase).list()'),
  );
  assert.match(
    screen,
    /service\.process\(action\.itemId, action\.destination\)/,
  );
  assert.match(screen, /service\.dismiss\(action\.itemId\)/);
  assert.match(screen, /The original capture remains preserved/);
  assert.match(screen, /item\.rawText/);
  assert.match(screen, /item\.savedUrl/);
  assert.match(screen, /item\.attachmentIds\.length/);
  assert.match(screen, /LocalAttachmentPreview/);
  assert.match(screen, /localAttachmentStore\.listForInbox/);
});
