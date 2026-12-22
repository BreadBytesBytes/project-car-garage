import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseEventService } from '../apps/mobile/src/services/events.ts';
import { screenHarness } from './helpers/screen-harness.mjs';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const eventId = 'a2222222-2222-4222-8222-222222222222';
const template = {
  id: 'e0000000-0000-4000-8000-000000000002',
  name: 'Track Day preparation',
  eventType: 'track_day',
  version: 1,
  items: [{ title: 'Review organizer instructions', phase: 'week_before' }],
};
const event = {
  id: eventId,
  vehicleId,
  type: 'track_day',
  name: 'Test Track Day',
  eventOn: '2026-10-20',
  venue: null,
  url: 'https://example.test/register?event=1',
  notes: null,
  status: 'planned',
  revision: 1,
  isUpcoming: true,
  templateSnapshot: template,
};
const item = {
  id: 'item',
  eventId,
  title: 'Review organizer instructions',
  source: 'template',
  sourceEntityId: template.id,
  phase: 'week_before',
  targetPhase: 'prepare_now',
  targetOn: '2026-10-15',
  status: 'pending',
  isBlocker: false,
};
const detail = {
  event,
  items: [item],
  tasks: [
    { id: 'task', title: 'Recorded Task', status: 'backlog', eventId: null },
  ],
};
const vehicle = {
  id: vehicleId,
  year: 1992,
  make: 'Nissan',
  model: '240SX',
  currentMileage: 1100,
  mileageUnit: 'mi',
  configurationState: 'stock',
};
const vehicles = {
  SupabaseVehicleService: class {
    async listVehicles() {
      return { ok: true, data: [vehicle] };
    }
    async getVehicle() {
      return { ok: true, data: vehicle };
    }
    async getVehicleConfiguration() {
      return {
        ok: true,
        data: { components: [], modifications: [], usageProfiles: [] },
      };
    }
  },
};
const fields = {
  name: event.name,
  type: event.type,
  eventOn: event.eventOn,
  url: event.url,
};

test('Event service validates date/type/URL before mutation and preserves explicit IDs and template selection', async () => {
  const calls = [];
  const service = new SupabaseEventService({
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: detail, error: null };
    },
  });
  for (const invalid of [
    { name: ' ' },
    { type: 'telemetry' },
    { eventOn: '2026-02-30' },
    { eventOn: 'bad' },
    { url: 'javascript:alert(1)' },
    { notes: 'x'.repeat(10001) },
  ]) {
    assert.equal(
      (
        await service.createEvent({
          ...fields,
          id: eventId,
          vehicleId,
          templateId: template.id,
          ...invalid,
        })
      ).error.code,
      'VALIDATION',
    );
  }
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await service.createEvent({
        ...fields,
        id: eventId,
        vehicleId,
        templateId: template.id,
      })
    ).data.event.url,
    event.url,
  );
  assert.equal(calls[0].args.requested_event_id, eventId);
  assert.equal(calls[0].args.requested_template_id, template.id);
  await service.updateEvent(eventId, 3, fields);
  assert.equal(calls[1].args.expected_revision, 3);
  await service.setBlocker(eventId, 'task', true);
  assert.deepEqual(calls[2], {
    name: 'set_event_task_blocker',
    args: {
      requested_event_id: eventId,
      requested_task_id: 'task',
      confirmed: true,
    },
  });
});

test('Event service exposes stale, inaccessible and unavailable failures without success-shaped data', async () => {
  for (const [code, expected] of [
    ['P0001', 'CONFLICT'],
    ['P0002', 'NOT_FOUND'],
    ['42501', 'FORBIDDEN'],
    ['23514', 'VALIDATION'],
    ['XX000', 'UNAVAILABLE'],
  ]) {
    const service = new SupabaseEventService({
      async rpc() {
        return { data: null, error: { code } };
      },
    });
    assert.equal((await service.getEvent(eventId)).error.code, expected);
  }
});

test('new Event form inherits Vehicle context, keeps URL and request ID on failure, and creates only on explicit save', async () => {
  const calls = [];
  let succeed = false;
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/events/new.tsx', import.meta.url),
    { vehicleId },
    {
      vehicles,
      supabase: {
        supabase: {
          async rpc(name, args) {
            calls.push({ name, args });
            if (name === 'get_event_templates')
              return { data: [template], error: null };
            assert.equal(name, 'create_event');
            return succeed
              ? { data: detail, error: null }
              : { data: null, error: { code: 'XX000' } };
          },
        },
      },
      events: { SupabaseEventService },
    },
  );
  await screen.mount();
  assert.deepEqual(
    calls.map((call) => call.name),
    ['get_event_templates'],
  );
  screen.enter('Event name', event.name);
  screen.enter('Event date', event.eventOn);
  screen.click('Template and details (optional)');
  screen.enter('Event URL', event.url);
  screen.click('Create Event');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Check your connection and retry/);
  assert.equal(
    screen
      .nodes(screen.render())
      .find((node) => node.props?.accessibilityLabel === 'Event URL').props
      .value,
    event.url,
  );
  succeed = true;
  screen.click('Create Event');
  await screen.flush();
  const mutations = calls.filter((call) => call.name === 'create_event');
  assert.equal(mutations.length, 2);
  assert.deepEqual(mutations[0].args, mutations[1].args);
  assert.equal(mutations[1].args.requested_vehicle_id, vehicleId);
  assert.equal(screen.navigation[0].pathname, '/events/[eventId]');
});

test('Event create shows field-specific validation beside Save and scrolls feedback into view without expanding optional details', async () => {
  const calls = [];
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/events/new.tsx', import.meta.url),
    { vehicleId },
    {
      vehicles,
      events: { SupabaseEventService },
      supabase: {
        supabase: {
          async rpc(name) {
            calls.push(name);
            return { data: [template], error: null };
          },
        },
      },
    },
  );
  await screen.mount();
  screen.click('Create Event');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Enter an Event name/);
  screen.enter('Event name', 'Retained name');
  screen.click('Create Event');
  await screen.flush();
  const tree = screen.render();
  const nodes = screen.nodes(tree);
  const alertIndex = nodes.findIndex(
    (node) => node.props?.accessibilityRole === 'alert',
  );
  assert.match(
    screen.text(nodes[alertIndex]),
    /Choose a valid Event date from the calendar/,
  );
  assert.equal(
    screen.text(
      nodes.slice(alertIndex + 1).find((node) => node.type === 'Button'),
    ),
    'Create Event',
  );
  assert.equal(
    nodes.find(
      (node) =>
        node.props?.accessibilityLabel === 'Template and details (optional)',
    ).props.accessibilityState.expanded,
    false,
  );
  let scrolls = 0;
  tree.props.ref.current = {
    scrollToEnd(options) {
      assert.equal(options.animated, true);
      scrolls++;
    },
  };
  tree.props.onContentSizeChange();
  tree.props.onContentSizeChange();
  assert.equal(scrolls, 1);
  assert.deepEqual(
    calls,
    ['get_event_templates'],
    'invalid inputs never reach the database',
  );
  assert.equal(
    nodes.find((node) => node.props?.accessibilityLabel === 'Event name').props
      .value,
    'Retained name',
  );
  assert.ok(
    nodes.some(
      (node) => node.type === 'DateField' && node.props.label === 'Event date',
    ),
  );
});

test('Event create reports a request-ID failure and permits retry instead of silently returning', async () => {
  let fail = true;
  let writes = 0;
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/events/new.tsx', import.meta.url),
    { vehicleId },
    {
      vehicles,
      events: { SupabaseEventService },
      crypto: {
        randomUUID() {
          if (fail) throw Error('Unavailable');
          return eventId;
        },
      },
      supabase: {
        supabase: {
          async rpc(name) {
            if (name === 'get_event_templates')
              return { data: [template], error: null };
            writes++;
            return { data: detail, error: null };
          },
        },
      },
    },
  );
  await screen.mount();
  screen.enter('Event name', event.name);
  screen.enter('Event date', event.eventOn);
  screen.click('Create Event');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Your entries are still here/);
  assert.equal(writes, 0);
  fail = false;
  screen.click('Create Event');
  await screen.flush();
  assert.equal(writes, 1);
  assert.equal(screen.navigation[0].pathname, '/events/[eventId]');
});

test('Events tab Create Event navigates to the creation form', async () => {
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/(tabs)/events.tsx', import.meta.url),
    {},
    {
      vehicles,
      supabase: { supabase: {} },
      events: {
        SupabaseEventService: class {
          async listEvents() {
            return { ok: true, data: [] };
          }
        },
      },
    },
  );
  await screen.mount();
  screen.click('+ Create Event');
  assert.equal(screen.navigation[0], '/events/new');
});

test('Event detail opens original URL, retains a failed checklist draft, and confirms Task blockers only by explicit action', async () => {
  let saved = structuredClone(detail);
  let fail = true;
  const calls = [];
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/events/[eventId].tsx', import.meta.url),
    { eventId },
    {
      events: { SupabaseEventService },
      supabase: {
        supabase: {
          async rpc(name, args) {
            calls.push({ name, args });
            if (name === 'get_event_detail')
              return { data: saved, error: null };
            if (name === 'save_event_checklist_item') {
              if (fail) return { data: null, error: { code: 'XX000' } };
              saved.items.push({
                ...item,
                id: args.requested_item_id,
                title: args.item_title,
                source: 'user',
                sourceEntityId: null,
              });
              saved.event.revision++;
              return { data: structuredClone(saved), error: null };
            }
            assert.equal(name, 'set_event_task_blocker');
            saved.items.push({
              ...item,
              id: 'task-item',
              title: 'Recorded Task',
              source: 'task',
              sourceEntityId: 'task',
              isBlocker: true,
            });
            return { data: structuredClone(saved), error: null };
          },
        },
      },
    },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /Prepare now/);
  screen.click('Open Event URL');
  await screen.flush();
  assert.equal(screen.navigation[0], event.url);
  screen.click('+ Add checklist item');
  screen.enter('Checklist title', 'Retained checklist draft');
  screen.click('Save checklist item');
  await screen.flush();
  await screen.refresh();
  assert.equal(
    screen
      .nodes(screen.render())
      .find((node) => node.props?.accessibilityLabel === 'Checklist title')
      .props.value,
    'Retained checklist draft',
  );
  assert.equal(
    calls.filter((call) => call.name === 'get_event_detail').length,
    1,
    'refocus preserves the active draft',
  );
  fail = false;
  screen.click('Save checklist item');
  await screen.flush();
  const writes = calls.filter(
    (call) => call.name === 'save_event_checklist_item',
  );
  assert.equal(
    writes[0].args.requested_item_id,
    writes[1].args.requested_item_id,
  );
  assert.equal(
    calls.filter((call) => call.name === 'set_event_task_blocker').length,
    0,
  );
  screen.click('Choose Task blockers');
  screen.click('Confirm blocker Recorded Task');
  await screen.flush();
  assert.match(
    screen.text(screen.render()),
    /User-confirmed Task blockers \(1\)/,
  );
  assert.equal(calls.at(-1).args.confirmed, true);
  assert.ok(
    !calls.some((call) =>
      ['complete_event', 'complete_work_plan', 'create_task'].includes(
        call.name,
      ),
    ),
  );
});

test('Garage and Vehicle Overview use confirmed upcoming Event data and preserve Vehicle context for creation', async () => {
  const eventModule = {
    SupabaseEventService: class {
      async listEvents(id) {
        assert.ok(id === undefined || id === vehicleId);
        return { ok: true, data: [event] };
      }
    },
  };
  const parts = {
    SupabasePartService: class {
      async listVehicleParts() {
        return { ok: true, data: [] };
      }
    },
  };
  const garage = await screenHarness(
    new URL('../apps/mobile/src/app/(tabs)/index.tsx', import.meta.url),
    {},
    { vehicles, parts, events: eventModule, supabase: { supabase: {} } },
  );
  await garage.mount();
  assert.equal(
    garage
      .nodes(garage.render())
      .find((node) => node.type === 'GarageVehicleCard').props
      .upcomingEventCount,
    1,
  );
  const overview = await screenHarness(
    new URL(
      '../apps/mobile/src/app/vehicles/[vehicleId]/index.tsx',
      import.meta.url,
    ),
    { vehicleId },
    {
      vehicles,
      parts,
      events: eventModule,
      supabase: { supabase: {} },
      history: {
        SupabaseHistoryService: class {
          async listTimeline() {
            return { ok: true, data: [] };
          }
        },
      },
    },
  );
  await overview.mount();
  assert.match(overview.text(overview.render()), /Test Track Day/);
  overview.click('+ Create Event');
  assert.equal(overview.navigation[0].params.vehicleId, vehicleId);
});
