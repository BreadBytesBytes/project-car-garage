import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseEventService } from '../apps/mobile/src/services/events.ts';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';
import { screenHarness } from './helpers/screen-harness.mjs';

const vehicleId = 'a1111111-1111-4111-8111-111111111111',
  eventId = 'a2222222-2222-4222-8222-222222222222';
const event = {
  id: eventId,
  vehicleId,
  name: 'Recorded Track Day',
  eventOn: '2026-12-20',
  type: 'track_day',
  status: 'planned',
  revision: 1,
  url: 'https://example.test/event',
};
const detail = {
  event,
  items: [
    {
      id: 'check',
      title: 'Review organizer instructions',
      source: 'template',
      phase: 'event_day',
      status: 'pending',
    },
    {
      id: 'task-link',
      title: 'Confirmed work',
      source: 'task',
      isBlocker: true,
      sourceEntityId: 'task',
      status: 'pending',
    },
    {
      id: 'after',
      title: 'Save observations',
      source: 'template',
      phase: 'post_event',
      status: 'pending',
    },
  ],
  tasks: [{ id: 'task', status: 'ready' }],
};
test('Event completion validates facts before RPC and preserves completion identity', async () => {
  const calls = [];
  const service = new SupabaseEventService({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: detail, error: null };
    },
  });
  const input = {
    completionId: vehicleId,
    revision: 1,
    occurredOn: event.eventOn,
    motorsport: true,
    notes: ' recorded ',
  };
  for (const bad of [
    { occurredOn: '2026-02-30' },
    { motorsport: null },
    { notes: 'x'.repeat(10001) },
    { completionId: '' },
  ])
    assert.equal(
      (await service.completeEvent(eventId, { ...input, ...bad })).error.code,
      'VALIDATION',
    );
  assert.equal(calls.length, 0);
  assert.equal((await service.completeEvent(eventId, input)).ok, true);
  await service.completeEvent(eventId, input);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].args.requested_completion_id, vehicleId);
  await service.setChecklistStatus(eventId, 'check', 1, 'completed');
  assert.equal(calls[2].name, 'set_event_checklist_status');
});
test('Event Day toggles directly, retains failed completion and retries once with inherited capture context', async () => {
  let current = structuredClone(detail),
    fails = true;
  const completions = [],
    toggles = [];
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/events/[eventId]/day.tsx', import.meta.url),
    { eventId },
    {
      supabase: { supabase: {} },
      events: {
        SupabaseEventService: class {
          async getEvent() {
            return { ok: true, data: current };
          }
          async setChecklistStatus(id, itemId, revision, status) {
            toggles.push({ id, itemId, revision, status });
            current = {
              ...current,
              event: { ...current.event, revision: 2 },
              items: current.items.map((item) =>
                item.id === itemId ? { ...item, status } : item,
              ),
            };
            return { ok: true, data: current };
          }
          async completeEvent(id, input) {
            completions.push({ id, input });
            if (fails)
              return {
                ok: false,
                error: { message: 'Connection unavailable' },
              };
            current = {
              ...current,
              event: { ...current.event, status: 'completed' },
              usage: {
                occurredOn: input.occurredOn,
                motorsport: input.motorsport,
              },
            };
            return { ok: true, data: current };
          }
        },
      },
    },
  );
  await app.mount();
  app.click('Quick Add observation');
  assert.equal(app.navigation[0].params.eventId, eventId);
  assert.equal(app.navigation[0].params.vehicleId, vehicleId);
  app.click('Complete Review organizer instructions');
  await app.flush();
  assert.equal(toggles.length, 1);
  app.click('Undo Review organizer instructions');
  await app.flush();
  assert.equal(toggles[1].status, 'pending');
  assert.ok(
    !app
      .nodes(app.render())
      .some(
        (node) => node.props.accessibilityLabel === 'Complete Confirmed work',
      ),
  );
  app.click('Complete Event');
  app.enter('Actual Event date', '2026-12-19');
  app.enter('Event completion notes', 'Tire observations');
  app.click('Save Event completion');
  await app.flush();
  assert.match(app.text(app.render()), /Connection unavailable/);
  await app.refresh();
  assert.equal(
    app.nodes(app.render()).find((node) => node.type === 'DateField').props
      .value,
    '2026-12-19',
  );
  fails = false;
  app.click('Save Event completion');
  await app.flush();
  assert.equal(completions.length, 2);
  assert.deepEqual(completions[0], completions[1]);
  assert.equal(completions[0].input.motorsport, true);
  assert.match(app.text(app.render()), /One motorsport Event recorded/);
  assert.ok(!app.text(app.render()).includes('Save Event completion'));
  assert.ok(app.text(app.render()).includes('Save observations'));
  app.click('Open Event URL');
  await app.flush();
  assert.equal(app.navigation.at(-1), event.url);
});
test('AC-007 completed motorsport context makes an event-count rule due without inventing service history', async () => {
  const schedule = { mode: 'interval', eventCount: 1 };
  const snapshot = {
    version: 1,
    origin: 'user_custom',
    source: { label: 'Owner interval', url: null, version: '1' },
    sourceSchedule: schedule,
    schedule,
  };
  const row = {
    rule: {
      id: 'rule',
      vehicle_id: vehicleId,
      component_id: null,
      title: 'Review after participation',
      kind: 'service',
      origin: 'user_custom',
      source_label: 'Owner interval',
      source_version: '1',
      source_url: null,
      source_schedule: schedule,
      schedule,
      version: 1,
      archived_at: null,
    },
    instance: {
      id: 'instance',
      rule_id: 'rule',
      rule_snapshot: snapshot,
      status: 'pending',
      last_service_at: '2026-12-18T12:00:00Z',
      last_service_mileage: null,
      last_service_mileage_unit: null,
      manual_due: false,
    },
  };
  const context = {
    vehicleId,
    now: '2026-12-21T12:00:00Z',
    currentComponentIds: [],
    mileage: { amount: 1100, unit: 'mi' },
    completedEvents: [],
  };
  const service = new SupabaseMaintenanceService({
    rpc: async () => ({ data: { items: [row], context }, error: null }),
  });
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'current',
  );
  context.completedEvents = [
    { id: eventId, vehicleId, completedAt: '2026-12-20T04:00:00Z' },
  ];
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'due',
  );
  context.completedEvents.push({ ...context.completedEvents[0] });
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'due',
  );
  context.completedEvents[0].completedAt = '2026-12-17T04:00:00Z';
  context.completedEvents.pop();
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'current',
  );
  row.instance.last_service_at = null;
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'unknown',
  );
});
