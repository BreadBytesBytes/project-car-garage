import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabaseTaskService } from '../apps/mobile/src/services/tasks.ts';

const taskRow = {
  id: '81111111-1111-4111-8111-111111111111',
  vehicle_id: '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  issue_id: null,
  title: 'Replace front brake pads',
  description: null,
  type: 'repair',
  status: 'backlog',
  priority: 'urgent',
  component_area: 'Front brakes',
  estimated_duration_bucket: '1_to_2_hours',
  target_date: null,
  event_id: null,
  event_blocker_confirmed: false,
  tools_supplies: ['Jack stands', 'Brake cleaner'],
  created_at: '2026-10-12T12:00:00.000Z',
  updated_at: '2026-10-12T12:00:00.000Z',
  completed_at: null,
};
const vehiclePartId = '84444444-4444-4444-8444-444444444444';

test('TaskService creates structured Tasks with the required priority vocabulary', async () => {
  const calls = [];
  const service = new SupabaseTaskService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: taskRow, error: null };
    },
  });

  assert.equal(
    (await service.createTask({ vehicleId: taskRow.vehicle_id, title: ' ' }))
      .ok,
    false,
  );
  const result = await service.createTask({
    vehicleId: taskRow.vehicle_id,
    title: taskRow.title,
    type: 'repair',
    priority: 'urgent',
    componentArea: 'Front brakes',
    estimatedDurationBucket: '1_to_2_hours',
    toolsSupplies: [' Jack stands ', '', 'Brake cleaner'],
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.priority, 'urgent');
  assert.deepEqual(result.data.toolsSupplies, taskRow.tools_supplies);
  assert.deepEqual(calls[0].input.task_tools_supplies, taskRow.tools_supplies);
});

test('TaskService blocker and dependency operations are explicit', async () => {
  const calls = [];
  const relatedId = '82222222-2222-4222-8222-222222222222';
  const blockerId = '83333333-3333-4333-8333-333333333333';
  const service = new SupabaseTaskService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'add_task_blocker') {
        return {
          data: {
            id: blockerId,
            task_id: taskRow.id,
            blocker_type: input.requested_blocker_type,
            details: input.blocker_details,
            related_task_id: input.requested_related_task_id,
            resolved_at: null,
            created_at: taskRow.created_at,
          },
          error: null,
        };
      }
      if (name === 'add_task_relation') {
        return {
          data: {
            task_id: taskRow.id,
            related_task_id: relatedId,
            relation_type: input.requested_relation_type,
            created_at: taskRow.created_at,
          },
          error: null,
        };
      }
      return { data: { ...taskRow, status: 'backlog' }, error: null };
    },
  });

  assert.equal((await service.addBlocker(taskRow.id, 'task')).ok, false);
  assert.equal(
    (await service.addBlocker(taskRow.id, 'task', undefined, relatedId)).ok,
    true,
  );
  assert.equal((await service.resolveBlocker(taskRow.id, blockerId)).ok, true);
  assert.equal(
    (await service.addRelation(taskRow.id, relatedId, 'same_access_area')).ok,
    true,
  );
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['add_task_blocker', 'resolve_task_blocker', 'add_task_relation'],
  );
});

test('TaskService maps full detail and requires explicit Event blocker confirmation', async () => {
  const calls = [];
  const service = new SupabaseTaskService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'get_task_detail') {
        return {
          data: {
            task: taskRow,
            blockers: [],
            relations: [],
            part_requirements: [
              {
                task_id: taskRow.id,
                part_id: vehiclePartId,
                requirement_type: 'required',
                part_name: 'Extended wheel studs',
                part_state: 'owned',
                created_at: taskRow.created_at,
              },
            ],
            related_tasks: [],
            blocking_tasks: [],
          },
          error: null,
        };
      }
      return {
        data: { ...taskRow, event_blocker_confirmed: input.confirmed },
        error: null,
      };
    },
  });
  const detail = await service.getTaskDetail(taskRow.id);
  const confirmed = await service.setEventBlocker(taskRow.id, true);
  assert.equal(detail.ok, true);
  assert.equal(detail.data.task.estimatedDurationBucket, '1_to_2_hours');
  assert.deepEqual(detail.data.blockingTasks, []);
  assert.deepEqual(detail.data.partRequirements[0], {
    taskId: taskRow.id,
    partId: vehiclePartId,
    type: 'required',
    partName: 'Extended wheel studs',
    partState: 'owned',
    createdAt: taskRow.created_at,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.eventBlockerConfirmed, true);
});
