import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Work exposes Work Plan create, list and detail routes', async () => {
  const [layout, work] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/_layout.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/(tabs)/work.tsx', root), 'utf8'),
  ]);

  assert.match(layout, /name="work-plans\/new"/);
  assert.match(layout, /name="work-plans\/\[workPlanId\]"/);
  assert.match(layout, /name="work-plans\/\[workPlanId\]\/work-mode"/);
  assert.match(work, /listPlans\(\)/);
  assert.match(work, /pathname: '\/work-plans\/\[workPlanId\]'/);
  assert.match(work, /\+ Plan/);
});

test('Work Mode keeps controls large and unfinished work open', async () => {
  const [detail, workMode, quickAdd] = await Promise.all([
    readFile(
      new URL('apps/mobile/src/app/work-plans/[workPlanId].tsx', root),
      'utf8',
    ),
    readFile(
      new URL(
        'apps/mobile/src/app/work-plans/[workPlanId]/work-mode.tsx',
        root,
      ),
      'utf8',
    ),
    readFile(new URL('apps/mobile/src/app/quick-add.tsx', root), 'utf8'),
  ]);

  assert.match(detail, /Start Work Mode/);
  assert.match(workMode, /startSession/);
  assert.match(workMode, /Current Task/);
  assert.match(workMode, /minHeight: 64/);
  assert.match(workMode, /toggleChecklistItem/);
  assert.match(workMode, /Add note, photo or voice/);
  assert.match(workMode, /Found Something/);
  assert.match(workMode, /workPlanId: detail!\.plan\.id/);
  assert.match(workMode, /eventId: detail!\.plan\.eventId/);
  assert.match(workMode, /source: 'found_something'/);
  assert.match(quickAdd, /source === 'found_something'/);
  assert.match(workMode, /finish\('partial'\)/);
  assert.match(workMode, /finish\('blocked'\)/);
  assert.match(workMode, /completePlan/);
  assert.match(workMode, /Complete selected work/);
  assert.match(workMode, /Unselected Tasks stay open/);
  assert.doesNotMatch(workMode, /setTaskStatus/);
});

test('Work list exposes the last unfinished garage-session outcome', async () => {
  const work = await readFile(
    new URL('apps/mobile/src/app/(tabs)/work.tsx', root),
    'utf8',
  );

  assert.match(work, /workPlanStatus\(plan\)/);
  assert.match(work, /lastSessionOutcome === 'partial'/);
  assert.match(work, /Partially Complete/);
  assert.match(work, /lastSessionOutcome === 'blocked'/);
});

test('Work Plans can start manually, from a Vehicle or from a Task', async () => {
  const [form, vehicle, task] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/work-plans/new.tsx', root), 'utf8'),
    readFile(
      new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
      'utf8',
    ),
    readFile(new URL('apps/mobile/src/app/tasks/[taskId].tsx', root), 'utf8'),
  ]);

  assert.match(form, /taskId\?: string;\s+vehicleId\?: string/);
  assert.match(form, /Tasks \(tap in intended order\)/);
  assert.match(form, /Available time \(optional\)/);
  assert.match(form, /Planned date \(optional\)/);
  assert.match(vehicle, /Plan My Next Work Session/);
  assert.match(vehicle, /pathname: '\/work-plans\/new'/);
  assert.match(task, /Plan this Task/);
  assert.match(task, /taskId: task\.id, vehicleId: task\.vehicleId/);
});

test('Work Plan detail keeps Tasks, readiness and checklist steps distinct', async () => {
  const detail = await readFile(
    new URL('apps/mobile/src/app/work-plans/[workPlanId].tsx', root),
    'utf8',
  );

  assert.match(detail, /setTaskOrder/);
  assert.match(detail, /Move up/);
  assert.match(detail, /Move down/);
  assert.match(detail, /Readiness/);
  assert.match(detail, /All included Tasks have no known blockers/);
  assert.match(
    detail,
    /Checklist steps are session details, not separate Tasks/,
  );
  assert.match(detail, /toggleChecklistItem/);
  assert.doesNotMatch(detail, /readiness.*percentage/is);
});

test('Work Plan database writes are controlled and owner scoped', async () => {
  const migration = await readFile(
    new URL('supabase/migrations/20261012230000_add_work_plans.sql', root),
    'utf8',
  );

  assert.match(
    migration,
    /alter table public\.work_plans enable row level security/,
  );
  assert.match(migration, /Owners can read work plans/);
  assert.match(migration, /private\.assert_work_plan_owner/);
  assert.match(migration, /private\.assert_work_plan_order/);
  assert.match(migration, /Task dependencies must appear before/);
  assert.match(migration, /create function public\.create_work_plan/);
  assert.doesNotMatch(
    migration,
    /grant (insert|update|delete) on table public\.work_plan/i,
  );
});
