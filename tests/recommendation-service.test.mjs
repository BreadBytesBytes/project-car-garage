import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabaseRecommendationService } from '../apps/mobile/src/services/recommendations.ts';

const timestamp = '2026-10-12T12:00:00.000Z';
const taskRow = {
  id: '91111111-1111-4111-8111-111111111111',
  vehicle_id: '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  issue_id: null,
  title: 'Inspect brakes',
  description: null,
  type: 'inspection',
  status: 'backlog',
  priority: 'soon',
  component_area: 'Front wheel',
  estimated_duration_bucket: null,
  target_date: null,
  event_id: null,
  event_blocker_confirmed: false,
  tools_supplies: [],
  created_at: timestamp,
  updated_at: timestamp,
  completed_at: null,
};
const planRow = {
  id: '92222222-2222-4222-8222-222222222222',
  vehicle_id: taskRow.vehicle_id,
  title: 'Wheel work',
  status: 'draft',
  planned_date: null,
  available_time_bucket: null,
  created_at: timestamp,
  updated_at: timestamp,
};

test('RecommendationService ranks candidates and records explicit actions', async () => {
  const calls = [];
  const service = new SupabaseRecommendationService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'get_work_plan_knowledge_candidates') {
        return {
          data: {
            vehicle_id: taskRow.vehicle_id,
            candidates: [
              {
                recommendation_id: taskRow.id,
                candidate_task: taskRow,
                same_access_area: true,
                maintenance_due: false,
                owned_related_part: true,
                known_task_relation: false,
                high_severity_issue: false,
                upcoming_event: false,
                feedback_action: null,
              },
            ],
          },
          error: null,
        };
      }
      if (name === 'accept_work_plan_recommendation') {
        return {
          data: {
            plan: planRow,
            tasks: [{ task: taskRow, sequence: 1 }],
            checklist: [],
          },
          error: null,
        };
      }
      return { data: {}, error: null };
    },
  });

  const suggestions = await service.suggestRelatedWork(planRow.id);
  assert.equal(suggestions.ok, true);
  assert.equal(suggestions.data[0].score, 55);
  assert.deepEqual(suggestions.data[0].reasons, [
    'Uses the same access area as planned work.',
    'A related Part is already owned.',
  ]);

  await service.recordFeedback(taskRow.id, 'deferred');
  const accepted = await service.acceptRecommendation(taskRow.id);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.data.tasks[0].task.title, 'Inspect brakes');
  assert.deepEqual(
    calls.map(({ name }) => name),
    [
      'get_work_plan_knowledge_candidates',
      'record_recommendation_feedback',
      'accept_work_plan_recommendation',
    ],
  );
});
