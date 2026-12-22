import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReminderPlan,
  notificationPreset,
  reminderDestination,
} from '../packages/domain/src/index.ts';
import { SupabaseReminderService } from '../apps/mobile/src/services/reminders.ts';
const owner = 'a1111111-1111-4111-8111-111111111111',
  eventId = 'a2222222-2222-4222-8222-222222222222',
  vehicleId = 'a3333333-3333-4333-8333-333333333333';
const context = {
  now: '2026-12-21T12:00:00Z',
  nextMorningAt: '2026-12-22T13:00:00Z',
  vehicleIds: [vehicleId],
  events: [
    {
      id: eventId,
      weekAt: '2026-12-22T13:00:00Z',
      beforeAt: '2026-12-28T13:00:00Z',
      dayAt: '2026-12-29T13:00:00Z',
      blockerCount: 1,
    },
  ],
  workPlans: [{ id: vehicleId, dayAt: '2026-12-22T13:00:00Z' }],
};
test('reminder presets bound volume, preserve categories and avoid duplicate or past reminders', () => {
  assert.equal(
    buildReminderPlan(owner, notificationPreset('off'), context, []).length,
    0,
  );
  const minimal = buildReminderPlan(
    owner,
    notificationPreset('minimal'),
    context,
    [],
  );
  assert.deepEqual(minimal.map((item) => item.category).sort(), [
    'events',
    'work',
  ]);
  const normal = buildReminderPlan(
    owner,
    notificationPreset('normal'),
    context,
    [],
  );
  assert.equal(normal.length, 4);
  const detailed = buildReminderPlan(
    owner,
    notificationPreset('detailed'),
    context,
    [],
  );
  assert.equal(
    detailed.length,
    4,
    'week-before and blocker at same time collapse',
  );
  assert.equal(
    new Set(detailed.map((item) => item.identifier)).size,
    detailed.length,
  );
  assert.deepEqual(
    buildReminderPlan(
      owner,
      notificationPreset('detailed'),
      { ...context, now: '2027-01-01T12:00:00Z' },
      [],
    ),
    [],
  );
  const many = {
    ...context,
    events: Array.from({ length: 80 }, (_, i) => ({
      ...context.events[0],
      id: `a2222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
    })),
  };
  assert.equal(
    buildReminderPlan(owner, notificationPreset('detailed'), many, []).length,
    48,
  );
});
test('maintenance reminders use confirmed due facts and known time triggers, never unknown history', () => {
  const item = (status) => ({
    instance: { status: 'pending' },
    assessment: { status, triggers: [] },
  });
  const plan = (items) =>
    buildReminderPlan(
      owner,
      {
        ...notificationPreset('normal'),
        events: false,
        blockers: false,
        work: false,
      },
      context,
      [{ vehicleId, items }],
    );
  assert.deepEqual(
    plan([item('unknown'), item('not_applicable'), item('current')]),
    [],
  );
  assert.equal(plan([item('due'), item('overdue')]).length, 1);
  const known = item('current');
  known.assessment.triggers = [
    { trigger: 'time', dueAt: '2026-12-26T13:00:00Z' },
  ];
  assert.equal(plan([known])[0].fireAt, '2026-12-26T13:00:00.000Z');
  known.instance.status = 'completed';
  assert.equal(plan([known]).length, 0);
  known.assessment.status = 'due';
  assert.equal(plan([known]).length, 0);
});
test('notification routes require this app, current owner, category and a valid UUID', () => {
  const data = {
    app: 'project-car-garage',
    ownerId: owner,
    entityId: eventId,
    category: 'events',
  };
  assert.equal(reminderDestination(data, owner).pathname, '/events/[eventId]');
  for (const changes of [
    { ownerId: vehicleId },
    { entityId: '../../sign-in' },
    { category: 'https://example.test' },
    { app: 'foreign' },
  ])
    assert.equal(reminderDestination({ ...data, ...changes }, owner), null);
  assert.equal(
    reminderDestination({ ...data, category: 'maintenance' }, owner).params
      .vehicleId,
    eventId,
  );
  assert.equal(
    reminderDestination({ ...data, category: 'work' }, owner).pathname,
    '/work-plans/[workPlanId]',
  );
});
function setup() {
  let enabled = false,
    permission = true,
    prefs = notificationPreset('normal'),
    sources = structuredClone(context),
    fail = false;
  const pending = new Map(),
    calls = [];
  const device = {
    enabled: async () => enabled,
    setEnabled: async (_, value) => {
      enabled = value;
    },
    permission: async (request) => {
      calls.push(['permission', request]);
      return permission;
    },
    scheduled: async () => [...pending.values()],
    schedule: async (item) => {
      calls.push(['schedule', item.identifier]);
      pending.set(item.identifier, item);
    },
    cancel: async (id) => {
      calls.push(['cancel', id]);
      pending.delete(id);
    },
  };
  const client = {
    rpc: async (name, args) => {
      calls.push(['rpc', name]);
      if (fail) throw Error('network');
      if (name === 'get_notification_preferences')
        return { data: prefs, error: null };
      if (name === 'save_notification_preferences') {
        prefs = {
          preset: args.preset,
          maintenance: args.maintenance_enabled,
          events: args.events_enabled,
          blockers: args.blockers_enabled,
          work: args.work_enabled,
        };
        return { data: prefs, error: null };
      }
      if (name === 'get_notification_context')
        return { data: sources, error: null };
      return { data: { items: [], context: {} }, error: null };
    },
  };
  return {
    service: new SupabaseReminderService(client, device),
    device,
    client,
    pending,
    calls,
    setPermission: (value) => {
      permission = value;
    },
    setPrefs: (value) => {
      prefs = value;
    },
    setSources: (value) => {
      sources = value;
    },
    setFail: (value) => {
      fail = value;
    },
  };
}
test('device opt-in is explicit, denied permission is graceful, no synchronization prompt occurs', async () => {
  const app = setup();
  assert.equal((await app.service.synchronize(owner)).data, 0);
  assert.equal(app.calls.length, 0);
  app.setPermission(false);
  assert.equal((await app.service.enable(owner)).error.code, 'FORBIDDEN');
  assert.deepEqual(app.calls, [['permission', true]]);
  app.setPermission(true);
  await app.service.enable(owner);
  await app.service.synchronize(owner);
  assert.equal(app.pending.size, 4);
  assert.ok(
    app.calls.some((call) => call[0] === 'permission' && call[1] === false),
  );
  app.setPermission(false);
  assert.equal((await app.service.synchronize(owner)).error.code, 'FORBIDDEN');
  assert.equal(app.pending.size, 0);
});
test('serialized refreshes deduplicate, reschedule changes, cancel removed sources, and preserve on network failure', async () => {
  const app = setup();
  await app.service.enable(owner);
  await Promise.all([
    app.service.synchronize(owner),
    new SupabaseReminderService(app.client, app.device).synchronize(owner),
  ]);
  assert.equal(app.calls.filter((call) => call[0] === 'schedule').length, 4);
  const changed = structuredClone(context);
  changed.events[0].beforeAt = '2026-12-27T13:00:00Z';
  app.setSources(changed);
  await app.service.synchronize(owner);
  assert.equal(app.calls.filter((call) => call[0] === 'schedule').length, 5);
  app.setFail(true);
  assert.equal(
    (await app.service.synchronize(owner)).error.code,
    'UNAVAILABLE',
  );
  assert.equal(app.pending.size, 4);
  app.setFail(false);
  app.setSources({ ...context, events: [], workPlans: [] });
  await app.service.synchronize(owner);
  assert.equal(app.pending.size, 0);
  app.setSources(context);
  await app.service.synchronize(owner);
  app.setPrefs(notificationPreset('off'));
  await app.service.synchronize(owner);
  assert.equal(app.pending.size, 0);
});
test('sign-out/disable cleanup cancels only this owner and refresh aborts for an outdated actor', async () => {
  const app = setup();
  await app.service.enable(owner);
  await app.service.synchronize(owner);
  app.pending.set('other', {
    identifier: 'other',
    ownerId: vehicleId,
    fireAt: context.nextMorningAt,
  });
  await app.service.disable(owner);
  assert.deepEqual([...app.pending.keys()], ['other']);
  await app.service.enable(owner);
  await app.service.synchronize(owner, () => false);
  assert.equal(app.pending.size, 1);
  assert.equal(
    (
      await app.service.savePreferences({
        ...notificationPreset('normal'),
        events: null,
      })
    ).error.code,
    'VALIDATION',
  );
});
