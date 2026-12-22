import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Work Plan suggestions show reasons and require an explicit action', async () => {
  const detail = await readFile(
    new URL('apps/mobile/src/app/work-plans/[workPlanId].tsx', root),
    'utf8',
  );

  assert.match(detail, /Related work suggestions/);
  assert.match(detail, /Nothing\s+is added without your action/);
  assert.match(detail, /Add to plan/);
  assert.match(detail, /Later/);
  assert.match(detail, /Not relevant/);
  assert.match(detail, /flags\.debugScoring/);
  assert.match(detail, /Debug score/);
});

test('recommendations use deterministic code without an AI call', async () => {
  const [engine, service] = await Promise.all([
    readFile(
      new URL('packages/recommendation-engine/src/index.ts', root),
      'utf8',
    ),
    readFile(
      new URL('apps/mobile/src/services/recommendations.ts', root),
      'utf8',
    ),
  ]);

  assert.match(engine, /defaultRecommendationWeights/);
  assert.match(engine, /\.slice\(0, Math\.max\(0, limit\)\)/);
  assert.doesNotMatch(`${engine}\n${service}`, /AIService|ai_gateway|fetch\(/i);
});

test('recommendation feedback is controlled and owner scoped', async () => {
  const migration = await readFile(
    new URL('supabase/migrations/20261012233000_add_recommendations.sql', root),
    'utf8',
  );

  assert.match(migration, /create table public\.recommendation_feedback/);
  assert.match(migration, /Owners can read recommendations/);
  assert.match(migration, /private\.assert_recommendation_owner/);
  assert.match(migration, /record_recommendation_feedback/);
  assert.match(migration, /accept_work_plan_recommendation/);
  assert.doesNotMatch(
    migration,
    /grant (insert|update|delete) on table public\.recommendation/i,
  );
});
