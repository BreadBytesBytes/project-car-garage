import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEventPreparation } from '../packages/domain/src/index.ts';
import { SupabaseEventPreparationService } from '../apps/mobile/src/services/eventPreparation.ts';
import { SupabaseWorkPlanService } from '../apps/mobile/src/services/workPlans.ts';
import { screenHarness } from './helpers/screen-harness.mjs';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const eventId = 'a2222222-2222-4222-8222-222222222222';
const event = {
  id: eventId,
  vehicleId,
  name: 'Test Track Day',
  eventOn: '2026-11-20',
  status: 'planned',
  revision: 1,
};
const task = {
  id: 'task',
  vehicleId,
  title: 'Chosen work',
  status: 'ready',
  priority: 'soon',
  eventId: null,
  eventBlockerConfirmed: false,
};
const checklist = {
  id: 'checklist',
  source: 'template',
  sourceEntityId: 'template',
  title: 'Review organizer rules',
  phase: 'week_before',
  status: 'pending',
  isBlocker: false,
};
const confirmed = {
  ...checklist,
  id: 'blocker',
  source: 'task',
  sourceEntityId: task.id,
  title: task.title,
  isBlocker: true,
};
const detail = { event, items: [checklist, confirmed], tasks: [task] };
function routine(status, id = status, scopedVehicle = vehicleId) {
  return {
    rule: { id, vehicleId: scopedVehicle, title: `${id} routine` },
    instance: {
      id,
      ruleSnapshot: { source: { label: 'Owner source', version: '1' } },
    },
    assessment: { status, reasons: ['Confirmed maintenance facts.'] },
  };
}
const issue = {
  id: 'issue',
  vehicleId,
  title: 'Recorded observation',
  status: 'monitoring',
  severity: 'high',
};
const part = {
  part: { id: 'part', name: 'Ordered pads' },
  vehiclePart: {
    id: 'vehicle-part',
    vehicleId,
    status: 'ordered',
    fitmentStatus: 'unknown',
  },
  taskRelations: [{ taskId: task.id, type: 'required' }],
};
const prep = () =>
  buildEventPreparation(
    detail,
    [task],
    [routine('due'), routine('unknown')],
    [issue],
    [part],
  );

test('Event preparation counts only explicitly confirmed unfinished Tasks as blockers', () => {
  const tasks = [
    task,
    { ...task, id: 'unconfirmed', eventId, eventBlockerConfirmed: true },
  ];
  assert.deepEqual(
    buildEventPreparation(detail, tasks, [], [], []).blockers.map(
      (b) => b.taskId,
    ),
    [task.id],
  );
  assert.equal(
    buildEventPreparation(
      detail,
      [{ ...task, status: 'completed' }],
      [],
      [],
      [],
    ).blockers.length,
    0,
  );
  assert.equal(
    buildEventPreparation(detail, [{ ...task, status: 'canceled' }], [], [], [])
      .blockers[0].status,
    'canceled',
  );
  assert.equal(
    buildEventPreparation(detail, [], [], [], []).blockers[0].status,
    'unavailable',
  );
  assert.equal(
    buildEventPreparation({ ...detail, items: [checklist] }, tasks, [], [], [])
      .blockers.length,
    0,
  );
});

test('recently completed/current maintenance is not copied into required prep and unknown is not overdue', () => {
  const data = buildEventPreparation(
    detail,
    [task],
    [
      routine('current'),
      routine('completed'),
      routine('unknown'),
      routine('not_applicable'),
      routine('due'),
      routine('overdue'),
      routine('due', 'foreign', 'other'),
    ],
    [],
    [],
  );
  assert.deepEqual(
    data.maintenance.map((item) => item.assessment.status),
    ['due', 'overdue'],
  );
  assert.equal(data.unknownMaintenanceCount, 1);
  assert.equal(data.remainingChecklistCount, 1);
  assert.equal(detail.items.length, 2, 'no checklist generation or mutation');
});

test('preparation is Vehicle-scoped, keeps observations distinct, and includes only owned/ordered Parts', () => {
  const data = buildEventPreparation(
    detail,
    [task, { ...task, id: 'foreign', vehicleId: 'other' }],
    [],
    [
      issue,
      { ...issue, id: 'resolved', status: 'resolved' },
      { ...issue, id: 'foreign', vehicleId: 'other' },
    ],
    [
      part,
      {
        ...part,
        vehiclePart: {
          ...part.vehiclePart,
          id: 'installed',
          status: 'installed',
        },
      },
      {
        ...part,
        vehiclePart: { ...part.vehiclePart, id: 'foreign', vehicleId: 'other' },
      },
    ],
  );
  assert.deepEqual(data.tasks, [task]);
  assert.deepEqual(data.issues, [issue]);
  assert.deepEqual(data.parts, [part]);
  assert.equal(data.issues[0].title, 'Recorded observation');
});

test('planner ordering puts confirmed and Event-linked work first without selecting or inventing work', () => {
  const tasks = [
    { ...task, id: 'unrelated', priority: 'urgent' },
    { ...task, id: 'linked', eventId },
    { ...task, id: 'closed', status: 'completed' },
    task,
  ];
  const data = buildEventPreparation(
    {
      ...detail,
      items: [
        confirmed,
        checklist,
        { ...checklist, id: 'after', phase: 'post_event' },
        { ...checklist, id: 'done', status: 'completed' },
        { ...checklist, id: 'skip', status: 'skipped' },
      ],
    },
    tasks,
    [],
    [],
    [],
  );
  assert.deepEqual(
    data.tasks.map((t) => t.id),
    ['task', 'linked', 'unrelated'],
  );
  assert.equal(data.remainingChecklistCount, 1);
  assert.equal(tasks[0].id, 'unrelated', 'input order is not mutated');
});

test('preparation service scopes existing read operations to the owned Event and fails if any source is unavailable', async () => {
  const calls = [];
  let failedSource = null;
  const service = new SupabaseEventPreparationService({
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === failedSource)
        return { data: null, error: { code: 'XX000' } };
      if (name === 'get_event_detail') return { data: detail, error: null };
      assert.equal(args.requested_vehicle_id, vehicleId);
      return {
        data:
          name === 'get_vehicle_maintenance_status'
            ? { items: [], context: {} }
            : [],
        error: null,
      };
    },
  });
  const result = await service.getPreparation(eventId);
  assert.equal(result.ok, true);
  assert.equal(result.data.detail.event.id, eventId);
  assert.deepEqual(
    calls.map((c) => c.name),
    [
      'get_event_detail',
      'get_tasks',
      'get_vehicle_maintenance_status',
      'get_issues',
      'get_vehicle_parts',
    ],
  );
  failedSource = 'get_vehicle_parts';
  assert.equal(
    (await service.getPreparation(eventId)).ok,
    false,
    'missing source is not an empty/ready result',
  );
  failedSource = 'get_event_detail';
  calls.length = 0;
  assert.equal((await service.getPreparation(eventId)).ok, false);
  assert.equal(calls.length, 1, 'inaccessible Event stops subsequent reads');
});

test('Work Plan service preserves Event context through the controlled creation operation', async () => {
  let request;
  const service = new SupabaseWorkPlanService({
    async rpc(name, args) {
      request = { name, args };
      return {
        data: {
          id: 'plan',
          vehicle_id: vehicleId,
          event_id: eventId,
          title: 'Prep',
        },
        error: null,
      };
    },
  });
  const result = await service.createPlan({
    vehicleId,
    eventId,
    title: 'Prep',
    taskIds: [task.id],
  });
  assert.equal(result.data.eventId, eventId);
  assert.equal(request.name, 'create_event_work_plan');
  assert.equal(request.args.requested_event_id, eventId);
  assert.equal(request.args.requested_vehicle_id, vehicleId);
});

test('preparation view keeps review sections collapsed and opens the planner with Event/Vehicle context', async () => {
  let data = prep();
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/components/EventPreparationSection.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      eventPreparation: {
        SupabaseEventPreparationService: class {
          async getPreparation() {
            return { ok: true, data };
          }
        },
      },
    },
    { eventId, revision: 1 },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /1 confirmed Task blockers/);
  assert.ok(!screen.text(screen.render()).includes(issue.title));
  assert.match(screen.text(screen.render()), /unknown history/);
  screen.click('Open observations (1)');
  assert.match(screen.text(screen.render()), /Recorded observation/);
  screen.click('Owned and ordered Parts (1)');
  assert.match(screen.text(screen.render()), /required: Chosen work/);
  assert.match(screen.text(screen.render()), /Fitment: unknown/);
  screen.click('Plan Remaining Prep');
  assert.equal(screen.navigation[0].pathname, '/work-plans/new');
  assert.equal(screen.navigation[0].params.eventId, eventId);
  assert.equal(screen.navigation[0].params.vehicleId, vehicleId);
  data = buildEventPreparation({ ...detail, items: [] }, [], [], [], []);
  await screen.refresh();
  assert.ok(!screen.text(screen.render()).includes('(0)'));
  assert.ok(!screen.text(screen.render()).includes('0 preparation checklist'));
});

test('preparation load failure stays explicit and retries instead of claiming no blockers', async () => {
  let fail = true;
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/components/EventPreparationSection.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      eventPreparation: {
        SupabaseEventPreparationService: class {
          async getPreparation() {
            return fail
              ? { ok: false, error: { message: 'Parts unavailable' } }
              : { ok: true, data: prep() };
          }
        },
      },
    },
    { eventId, revision: 1 },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /Parts unavailable/);
  assert.ok(!screen.text(screen.render()).includes('No unresolved'));
  fail = false;
  screen.click('Retry preparation');
  await screen.refresh();
  assert.match(screen.text(screen.render()), /Preparation overview/);
});

test('Event planner inherits confirmed Vehicle context, selects nothing automatically and saves only chosen Tasks', async () => {
  const writes = [];
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/work-plans/new.tsx', import.meta.url),
    { eventId, vehicleId },
    {
      supabase: {
        supabase: {
          async rpc(name, args) {
            writes.push({ name, args });
            return {
              data: { id: 'plan', vehicle_id: vehicleId, event_id: eventId },
              error: null,
            };
          },
        },
      },
      vehicles: {
        SupabaseVehicleService: class {
          async listVehicles() {
            return {
              ok: true,
              data: [
                { id: vehicleId, nickname: 'Confirmed Vehicle' },
                { id: 'other', nickname: 'Other Vehicle' },
              ],
            };
          }
        },
      },
      eventPreparation: {
        SupabaseEventPreparationService: class {
          async getPreparation() {
            return { ok: true, data: prep() };
          }
        },
      },
      workPlans: { SupabaseWorkPlanService },
    },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /Preparing for Test Track Day/);
  assert.ok(!screen.text(screen.render()).includes('Other Vehicle'));
  assert.equal(
    screen
      .nodes(screen.render())
      .find(
        (node) =>
          node.type === 'Button' && screen.text(node).includes('Chosen work'),
      ).props.accessibilityState.selected,
    false,
  );
  screen.click('Create Work Plan');
  await screen.flush();
  assert.equal(writes.length, 0);
  screen.click('Chosen work (Ready)');
  screen.click('Create Work Plan');
  await screen.flush();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, 'create_event_work_plan');
  assert.equal(writes[0].args.requested_event_id, eventId);
  assert.deepEqual([...writes[0].args.requested_task_ids], [task.id]);
  assert.equal(screen.navigation[0].pathname, '/work-plans/[workPlanId]');
});

test('planner rejects a closed or mismatched Event context before allowing creation', async () => {
  for (const requestedVehicle of [vehicleId, 'other']) {
    const screen = await screenHarness(
      new URL('../apps/mobile/src/app/work-plans/new.tsx', import.meta.url),
      { eventId, vehicleId: requestedVehicle },
      {
        supabase: { supabase: {} },
        vehicles: {
          SupabaseVehicleService: class {
            async listVehicles() {
              return { ok: true, data: [{ id: vehicleId }] };
            }
          },
        },
        eventPreparation: {
          SupabaseEventPreparationService: class {
            async getPreparation() {
              return {
                ok: true,
                data: {
                  ...prep(),
                  detail: {
                    ...detail,
                    event: {
                      ...event,
                      status:
                        requestedVehicle === vehicleId ? 'canceled' : 'planned',
                    },
                  },
                },
              };
            }
          },
        },
      },
    );
    await screen.mount();
    assert.match(
      screen.text(screen.render()),
      /Choose a planned Event belonging to this Vehicle/,
    );
    assert.ok(
      !screen
        .nodes(screen.render())
        .some(
          (node) =>
            node.type === 'Button' && screen.text(node) === 'Create Work Plan',
        ),
    );
  }
});

test('changing to an inaccessible Event clears the previous planner context', async () => {
  const params = { eventId, vehicleId };
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/work-plans/new.tsx', import.meta.url),
    params,
    {
      supabase: { supabase: {} },
      vehicles: {
        SupabaseVehicleService: class {
          async listVehicles() {
            return { ok: true, data: [{ id: vehicleId }] };
          }
        },
      },
      eventPreparation: {
        SupabaseEventPreparationService: class {
          async getPreparation(id) {
            return id === eventId
              ? { ok: true, data: prep() }
              : { ok: false, error: { message: 'Event not found.' } };
          }
        },
      },
    },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /Preparing for Test Track Day/);
  params.eventId = 'inaccessible-event';
  await screen.mount();
  assert.match(screen.text(screen.render()), /Event not found/);
  assert.ok(
    !screen.text(screen.render()).includes('Preparing for Test Track Day'),
  );
  assert.ok(
    !screen
      .nodes(screen.render())
      .some(
        (node) =>
          node.type === 'Button' && screen.text(node) === 'Create Work Plan',
      ),
  );
});
