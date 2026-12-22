import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateWorkPlanReadiness } from '../packages/domain/src/index.ts';
import { SupabaseWorkPlanService } from '../apps/mobile/src/services/workPlans.ts';

const planRow = {
  id: '91111111-1111-4111-8111-111111111111',
  vehicle_id: '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: 'Saturday brake work',
  status: 'draft',
  planned_date: '2026-10-17',
  available_time_bucket: 'half_day',
  session_started_at: null,
  session_ended_at: null,
  last_session_outcome: null,
  created_at: '2026-10-12T12:00:00.000Z',
  updated_at: '2026-10-12T12:00:00.000Z',
};
const taskRow = {
  id: '92222222-2222-4222-8222-222222222222',
  vehicle_id: planRow.vehicle_id,
  issue_id: null,
  title: 'Replace front brake pads',
  description: null,
  type: 'repair',
  status: 'blocked',
  priority: 'soon',
  component_area: 'Front brakes',
  estimated_duration_bucket: '1_to_2_hours',
  target_date: null,
  event_id: null,
  event_blocker_confirmed: false,
  tools_supplies: [],
  created_at: planRow.created_at,
  updated_at: planRow.updated_at,
  completed_at: null,
};
const checklistRow = {
  id: '93333333-3333-4333-8333-333333333333',
  work_plan_id: planRow.id,
  body: 'Lay out tools',
  sequence: 1,
  completed_at: null,
  created_at: planRow.created_at,
};

test('WorkPlanService creates a sequenced session from selected Tasks', async () => {
  const calls = [];
  const service = new SupabaseWorkPlanService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: planRow, error: null };
    },
  });

  assert.equal(
    (
      await service.createPlan({
        vehicleId: planRow.vehicle_id,
        title: planRow.title,
        taskIds: [],
      })
    ).ok,
    false,
  );
  const result = await service.createPlan({
    vehicleId: planRow.vehicle_id,
    title: ` ${planRow.title} `,
    taskIds: [taskRow.id],
    plannedDate: planRow.planned_date,
    availableTimeBucket: 'half_day',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.title, planRow.title);
  assert.deepEqual(calls[0].input.requested_task_ids, [taskRow.id]);
});

test('WorkPlan detail uses descriptive readiness without a percentage', async () => {
  const service = new SupabaseWorkPlanService({
    async rpc() {
      return {
        data: {
          plan: planRow,
          tasks: [{ task: taskRow, sequence: 1 }],
          checklist: [checklistRow],
        },
        error: null,
      };
    },
  });
  const result = await service.getPlanDetail(planRow.id);

  assert.equal(result.ok, true);
  assert.deepEqual(result.data.readiness, {
    status: 'blocked',
    reasons: ['Replace front brake pads is Blocked.'],
  });
  assert.equal(result.data.checklist[0].body, 'Lay out tools');
  assert.equal('percentage' in result.data.readiness, false);
  assert.equal(evaluateWorkPlanReadiness([]).status, 'blocked');
});

test('WorkPlanService keeps ordering and checklist mutations explicit', async () => {
  const calls = [];
  const service = new SupabaseWorkPlanService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name.includes('checklist'))
        return { data: checklistRow, error: null };
      return {
        data: { plan: planRow, tasks: [], checklist: [] },
        error: null,
      };
    },
  });

  await service.setTaskOrder(planRow.id, [taskRow.id]);
  await service.addChecklistItem(planRow.id, ' Lay out tools ');
  await service.toggleChecklistItem(planRow.id, checklistRow.id, true);

  assert.deepEqual(
    calls.map(({ name }) => name),
    [
      'set_work_plan_task_order',
      'add_work_plan_checklist_item',
      'toggle_work_plan_checklist_item',
    ],
  );
  assert.equal(calls[1].input.item_body, 'Lay out tools');
});

test('WorkPlanService starts and safely ends a partial session', async () => {
  const calls = [];
  const service = new SupabaseWorkPlanService({
    async rpc(name, input) {
      calls.push({ name, input });
      return {
        data: {
          ...planRow,
          status:
            name === 'start_work_plan_session' ? 'in_progress' : 'planned',
          last_session_outcome:
            name === 'finish_work_plan_session' ? input.session_outcome : null,
        },
        error: null,
      };
    },
  });

  const started = await service.startSession(planRow.id);
  const finished = await service.finishSession(planRow.id, 'partial');

  assert.equal(started.data.status, 'in_progress');
  assert.equal(finished.data.lastSessionOutcome, 'partial');
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['start_work_plan_session', 'finish_work_plan_session'],
  );
  assert.equal(calls[1].input.session_outcome, 'partial');
});

test('WorkPlanService sends an idempotent completion request', async () => {
  const calls = [];
  const service = new SupabaseWorkPlanService({
    async rpc(name, input) {
      calls.push({ name, input });
      return {
        data: {
          record: {
            id: '94444444-4444-4444-8444-444444444444',
            vehicle_id: planRow.vehicle_id,
            work_plan_id: planRow.id,
            title: planRow.title,
            completed_at: planRow.created_at,
            mileage: 80100,
            notes: null,
            actual_duration_minutes: 90,
            created_at: planRow.created_at,
          },
          tasks: [],
          parts: [],
          notes: [],
          attachments: [],
        },
        error: null,
      };
    },
  });

  const result = await service.completePlan(planRow.id, {
    completionId: '95555555-5555-4555-8555-555555555555',
    completedTaskIds: [taskRow.id],
    mileage: 80100,
    actualDurationMinutes: 90,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.record.mileage, 80100);
  assert.equal(calls[0].name, 'complete_work_plan');
  assert.equal(
    calls[0].input.requested_completion_id,
    '95555555-5555-4555-8555-555555555555',
  );
});
