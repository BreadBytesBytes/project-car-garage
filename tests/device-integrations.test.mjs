import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/load-module.mjs';
import { screenHarness } from './helpers/screen-harness.mjs';
import { notificationPreset } from '../packages/domain/src/index.ts';
const owner = 'a1111111-1111-4111-8111-111111111111',
  id = 'a2222222-2222-4222-8222-222222222222';
const source = {
  kind: 'event',
  id,
  title: 'Recorded date',
  on: '2026-12-22',
  url: 'https://example.test/event',
  notes: 'Recorded observation',
};
test('native calendar adapter requests contextually, uses civil dates, updates its saved ID, and respects cancel/denial', async () => {
  let granted = false,
    action = 'saved';
  const calls = [];
  const calendar = {
    addEventWithForm: async (details) => {
      calls.push(['form', details]);
      return { action, id: action === 'saved' ? 'native-id' : null };
    },
  };
  const api = {
    getCalendarPermissions: async () => ({ granted, canAskAgain: true }),
    requestCalendarPermissions: async () => {
      calls.push(['permission']);
      return { granted };
    },
    EntityTypes: { EVENT: 'event' },
    getCalendars: async () => [{ ...calendar, allowsModifications: true }],
    getDefaultCalendarSync: () => calendar,
    ExpoCalendarEvent: {
      get: async (id) => ({
        update: async (details) => calls.push(['update', id, details]),
      }),
    },
  };
  const { calendarDevice } = await loadModule(
    new URL('../apps/mobile/src/services/calendarDevice.ts', import.meta.url),
    { 'react-native': { Platform: { OS: 'ios' } }, 'expo-calendar': api },
  );
  assert.equal(calls.length, 0);
  await assert.rejects(
    calendarDevice.save(source, null),
    (error) => error.code === 'DENIED',
  );
  assert.equal(calls.length, 1);
  granted = true;
  assert.equal((await calendarDevice.save(source, null)).id, 'native-id');
  const details = calls.find((call) => call[0] === 'form')[1];
  assert.equal(details.startDate.getDate(), 22);
  assert.equal(details.endDate.getDate(), 23);
  assert.equal(details.allDay, true);
  assert.ok(details.notes.includes(source.url));
  assert.equal(
    (await calendarDevice.save({ ...source, on: '2026-12-23' }, 'native-id'))
      .status,
    'updated',
  );
  assert.equal(calls.at(-1)[1], 'native-id');
  action = 'canceled';
  assert.equal((await calendarDevice.save(source, null)).status, 'canceled');
});
test('Android calendar form without a returned ID reports opened, never saved or updateable', async () => {
  const calendar = {
    allowsModifications: true,
    isPrimary: true,
    addEventWithForm: async () => ({ action: 'done', id: null }),
  };
  const { calendarDevice } = await loadModule(
    new URL('../apps/mobile/src/services/calendarDevice.ts', import.meta.url),
    {
      'react-native': { Platform: { OS: 'android' } },
      'expo-calendar': {
        getCalendarPermissions: async () => ({ granted: true }),
        getCalendars: async () => [calendar],
        EntityTypes: { EVENT: 'event' },
      },
    },
  );
  assert.equal((await calendarDevice.save(source, null)).status, 'opened');
});
test('native reminder adapter checks permission without prompting and schedules private data with stable IDs', async () => {
  const calls = [];
  let receive;
  const api = {
    getPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
    requestPermissionsAsync: async () => {
      calls.push('prompt');
      return { granted: true };
    },
    scheduleNotificationAsync: async (request) => {
      calls.push(request);
    },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler: (handler) => calls.push(handler),
    addNotificationResponseReceivedListener: (callback) => {
      receive = callback;
      return { remove: () => calls.push('remove') };
    },
    getLastNotificationResponseAsync: async () => null,
  };
  const { notificationDevice, listenForReminders } = await loadModule(
    new URL(
      '../apps/mobile/src/services/notificationDevice.ts',
      import.meta.url,
    ),
    {
      'react-native': { Platform: { OS: 'ios' } },
      'expo-notifications': api,
      './devicePreferences': { devicePreferences: {} },
    },
  );
  assert.equal(await notificationDevice.permission(false), false);
  assert.equal(calls.length, 0);
  assert.equal(await notificationDevice.permission(true), true);
  assert.equal(calls[0], 'prompt');
  await notificationDevice.schedule({
    identifier: 'stable',
    ownerId: owner,
    entityId: id,
    category: 'events',
    fireAt: '2026-12-22T13:00:00Z',
    body: 'Review Event preparation.',
  });
  const request = calls[1];
  assert.equal(request.identifier, 'stable');
  assert.equal(request.content.data.ownerId, owner);
  assert.equal(request.content.sound, false);
  assert.equal(request.trigger.date.toISOString(), '2026-12-22T13:00:00.000Z');
  let tapped;
  const stop = await listenForReminders(
    (data) => {
      tapped = data;
    },
    (data) => data.ownerId === owner,
  );
  receive({
    notification: { request: { content: { data: { ownerId: owner } } } },
  });
  assert.equal(tapped.ownerId, owner);
  const handler = calls.find((call) => call.handleNotification);
  assert.equal(
    (
      await handler.handleNotification({
        request: { content: { data: { ownerId: 'other' } } },
      })
    ).shouldShowBanner,
    false,
  );
  stop();
  assert.equal(calls.at(-1), 'remove');
});
test('notification settings retain failed choices and cannot overwrite preferences that failed to load', async () => {
  let fail = true;
  const saved = [];
  const modules = {
    supabase: { supabase: {} },
    AuthProvider: { useAuth: () => ({ session: { user: { id: owner } } }) },
    notificationDevice: { notificationDevice: { enabled: async () => false } },
    reminders: {
      SupabaseReminderService: class {
        async preferences() {
          return fail
            ? { ok: false, error: { message: 'Offline preferences' } }
            : { ok: true, data: notificationPreset('normal') };
        }
        async savePreferences(value) {
          saved.push(value);
          return { ok: false, error: { message: 'Save unavailable' } };
        }
      },
    },
  };
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/notifications.tsx', import.meta.url),
    {},
    modules,
  );
  await app.mount();
  assert.match(app.text(app.render()), /Offline preferences/);
  assert.ok(!app.text(app.render()).includes('Save notification preferences'));
  fail = false;
  app.click('Retry preferences');
  await app.mount();
  app.click('Minimal');
  app.click('Save notification preferences');
  await app.flush();
  assert.equal(saved[0].preset, 'minimal');
  assert.match(app.text(app.render()), /Save unavailable/);
  assert.equal(
    app
      .nodes(app.render())
      .find((node) => node.type === 'Button' && app.text(node) === 'Minimal')
      .props.accessibilityState.selected,
    true,
  );
});
test('Event observations still show local captures when synced observation loading fails', async () => {
  const app = await screenHarness(
    new URL('../apps/mobile/src/components/EventCaptures.tsx', import.meta.url),
    {},
    {
      supabase: { supabase: {} },
      inbox: {
        SupabaseInboxService: class {
          async list() {
            throw Error('offline');
          }
        },
      },
      inboxQueue: {
        pendingInboxCaptureStore: {
          list: async () => [
            { input: { eventId: id, rawText: 'Local tire observation' } },
            { input: { eventId: owner, rawText: 'Other Event' } },
          ],
        },
      },
      SavedAttachmentPreview: {
        SavedAttachmentPreview: 'SavedAttachmentPreview',
      },
      attachments: { mapAttachment: () => {} },
    },
    { eventId: id },
  );
  await app.mount();
  app.click('Event observations (1)');
  assert.match(app.text(app.render()), /Local tire observation/);
  assert.ok(!app.text(app.render()).includes('Other Event'));
  assert.match(app.text(app.render()), /Saved locally, pending sync/);
});
