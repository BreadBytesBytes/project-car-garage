import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { uploadPendingAttachments } from '../apps/mobile/src/services/attachmentQueue.ts';

const root = new URL('../', import.meta.url);

test('pending local attachments upload and retain failures for retry', async () => {
  const attachments = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      inboxItemId: '22222222-2222-4222-8222-222222222222',
      type: 'audio',
      localUri: 'file:///voice.m4a',
      fileName: 'voice.m4a',
      mimeType: 'audio/mp4',
      sizeBytes: null,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      inboxItemId: '22222222-2222-4222-8222-222222222222',
      type: 'photo',
      localUri: 'file:///photo.jpg',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 512,
    },
  ];
  const uploaded = [];
  const failed = [];

  const result = await uploadPendingAttachments(
    {
      async upload(input) {
        return input.type === 'audio'
          ? {
              ok: true,
              data: {
                storagePath: `owner/${input.id}/${input.fileName}`,
              },
            }
          : {
              ok: false,
              error: { code: 'UNAVAILABLE', message: 'Offline.' },
            };
      },
    },
    {
      async listPending() {
        return attachments;
      },
      async markUploaded(id, storagePath) {
        uploaded.push({ id, storagePath });
      },
      async markFailed(id, message) {
        failed.push({ id, message });
      },
    },
  );

  assert.deepEqual(result, { pending: 1, uploaded: 1 });
  assert.equal(uploaded.length, 1);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].message, 'Offline.');
});

test('media capture is local-first, restart-safe, and independent of AI', async () => {
  const queue = await readFile(
    new URL('apps/mobile/src/services/attachmentQueue.ts', root),
    'utf8',
  );
  const files = await readFile(
    new URL('apps/mobile/src/services/mediaFiles.ts', root),
    'utf8',
  );
  const component = await readFile(
    new URL('apps/mobile/src/components/QuickAddMedia.tsx', root),
    'utf8',
  );

  assert.match(queue, /create table if not exists local_attachments/);
  assert.match(queue, /where inbox_item_id is null and status = 'local'/);
  assert.match(files, /new Directory\(Paths\.document, 'garage-media'\)/);
  assert.match(files, /reader\.readAsDataURL\(blob\)/);
  assert.match(component, /requestRecordingPermissionsAsync/);
  assert.match(component, /requestCameraPermissionsAsync/);
  assert.match(component, /requestMediaLibraryPermissionsAsync/);
  assert.match(component, /directory: 'document'/);
  assert.match(component, /useAudioPlayer/);
  assert.doesNotMatch(component, /\bAI\b|transcri/i);
});

test('Quick Add links local media to the Inbox item before private upload', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/quick-add.tsx', root),
    'utf8',
  );
  const service = await readFile(
    new URL('apps/mobile/src/services/attachments.ts', root),
    'utf8',
  );
  const appConfig = JSON.parse(
    await readFile(new URL('apps/mobile/app.json', root), 'utf8'),
  );

  assert.match(screen, /attachmentIds: attachments\.map/);
  assert.match(screen, /localAttachmentStore\.attachToInbox/);
  assert.match(screen, /uploadPendingAttachments/);
  assert.match(screen, /saved locally and pending upload/);
  assert.match(service, /\.from\('garage-media'\)/);
  assert.match(service, /register_inbox_attachment/);
  assert.ok(
    appConfig.expo.plugins.some((plugin) => plugin[0] === 'expo-audio'),
  );
  assert.equal(
    appConfig.expo.plugins.find(
      (plugin) => plugin[0] === 'expo-image-picker',
    )[1].microphonePermission,
    false,
  );
});

test('attachment metadata and storage are owner scoped', async () => {
  const migration = await readFile(
    new URL(
      'supabase/migrations/20261008230000_add_media_attachments.sql',
      root,
    ),
    'utf8',
  );

  assert.match(migration, /values \('garage-media', 'garage-media', false/);
  assert.match(
    migration,
    /alter table public\.attachments enable row level security/,
  );
  assert.match(migration, /owner_id = \(select auth\.uid\(\)\)/);
  assert.match(migration, /storage\.foldername\(name\)\)\[1\]/);
  assert.match(migration, /private\.assert_inbox_item_owner/);
  assert.match(
    migration,
    /not requested_attachment_id = any\(owned_item\.attachment_ids\)/,
  );
});
