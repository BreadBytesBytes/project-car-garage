import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
const id = 'd1000000-0000-4000-8000-000000000001';
const task = {
  id,
  title: 'Inspect recorded brake work',
  vehicleId: id,
  status: 'backlog',
  priority: 'whenever',
  type: 'inspection',
};
const claim = {
  id,
  title: 'Fictional source-backed planning',
  version: 1,
  evidence: 'limited',
  kind: 'known_issue',
};
const recommendation = {
  id,
  task,
  score: 10,
  reasons: ['Curated relationship with the planned work.'],
  knowledge: [
    {
      claim,
      match: { level: 'related', reasons: [] },
      reason: 'Fictional relation',
    },
  ],
  feedbackAction: null,
};
const detail = {
  plan: { id, vehicleId: id, title: 'Fictional plan', status: 'draft' },
  tasks: [],
  checklist: [],
  readiness: { status: 'ready', reasons: [] },
};
const screen = new URL(
  '../apps/mobile/src/app/work-plans/[workPlanId].tsx',
  import.meta.url,
);
async function setup(initial = [recommendation]) {
  let suggestions = initial;
  const calls = [];
  const app = await screenHarness(
    screen,
    { workPlanId: id },
    {
      supabase: { supabase: {} },
      FeatureFlagProvider: {
        useFeatureFlags: () => ({ flags: { debugScoring: false } }),
      },
      workPlans: {
        SupabaseWorkPlanService: class {
          async getPlanDetail() {
            return { ok: true, data: detail };
          }
        },
      },
      tasks: {
        SupabaseTaskService: class {
          async listTasks() {
            return { ok: true, data: [task] };
          }
        },
      },
      recommendations: {
        SupabaseRecommendationService: class {
          async suggestRelatedWork() {
            return { ok: true, data: suggestions };
          }
          async recordFeedback(recommendationId, action) {
            calls.push({ recommendationId, action });
            suggestions =
              action === 'rejected'
                ? []
                : [{ ...recommendation, feedbackAction: action }];
            return { ok: true };
          }
          async acceptRecommendation(recommendationId, knowledge, vehicleId) {
            calls.push({ recommendationId, knowledge, vehicleId });
            suggestions = [];
            return { ok: true, data: detail };
          }
        },
      },
    },
  );
  await app.mount();
  return { app, calls };
}
test('sourced Work Plan suggestions expose sources and disclaimer and wait for explicit add action', async () => {
  const { app, calls } = await setup();
  const text = app.text(app.render());
  assert.ok(text.includes('Curated relationship'));
  assert.ok(text.includes('not a diagnosis'));
  assert.equal(text.includes('Debug score'), false);
  assert.equal(calls.length, 0);
  app.click('Source: Fictional source-backed planning');
  assert.equal(app.navigation.at(-1).params.claimId, id);
  app.click('Add to plan');
  await app.flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].vehicleId, id);
  assert.equal(calls[0].knowledge[0].claim.version, 1);
  assert.equal(
    app.text(app.render()).includes('Related work suggestions'),
    false,
  );
});
test('Later and Not relevant are direct feedback actions without creating work or acknowledgement dialogs', async () => {
  const { app, calls } = await setup();
  app.click('Later');
  await app.flush();
  assert.equal(calls[0].action, 'deferred');
  assert.ok(app.text(app.render()).includes('Deferred'));
  app.click('Not relevant');
  await app.flush();
  assert.equal(calls[1].action, 'rejected');
  assert.equal(
    calls.some((call) => call.knowledge),
    false,
  );
  assert.equal(
    app.text(app.render()).includes('Related work suggestions'),
    false,
  );
});
test('an empty recommendation result adds no empty panel to the Work Plan', async () => {
  const { app } = await setup([]);
  assert.equal(
    app.text(app.render()).includes('Related work suggestions'),
    false,
  );
});
