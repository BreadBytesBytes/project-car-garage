import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Work lists Tasks and exposes create and detail routes', async () => {
  const [layout, work] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/_layout.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/(tabs)/work.tsx', root), 'utf8'),
  ]);

  assert.match(layout, /name="tasks\/new"/);
  assert.match(layout, /name="tasks\/\[taskId\]"/);
  assert.match(work, /listTasks\(\)/);
  assert.match(work, /pathname: '\/tasks\/\[taskId\]'/);
  assert.match(work, /\+ Task/);
});

test('Task flows use the required priority, blocker and relation vocabulary', async () => {
  const [form, detail] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/tasks/new.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/tasks/[taskId].tsx', root), 'utf8'),
  ]);

  for (const priority of ['urgent', 'soon', 'before_next_event', 'whenever']) {
    assert.match(form, new RegExp(`'${priority}'`));
  }
  assert.match(form, /toolsSupplies/);
  assert.match(detail, /waiting_for_part/);
  assert.match(detail, /unexpected_issue/);
  assert.match(detail, /same_access_area/);
  assert.match(detail, /resolveBlocker/);
  assert.match(detail, /evaluateTaskReadiness/);
  assert.match(detail, /No known readiness blockers remain/);
  assert.match(detail, /task\.eventId/);
  assert.match(detail, /setEventBlocker/);
});

test('Task database writes are controlled and owner scoped', async () => {
  const migration = await readFile(
    new URL('supabase/migrations/20261012200000_add_task_domain.sql', root),
    'utf8',
  );

  assert.match(
    migration,
    /alter table public\.task_blockers enable row level security/,
  );
  assert.match(migration, /Owners can read task blockers/);
  assert.match(migration, /private\.assert_task_owner/);
  assert.match(migration, /create function public\.add_task_blocker/);
  assert.match(migration, /Resolve active blockers first/);
  assert.match(migration, /create function public\.add_task_relation/);
  assert.doesNotMatch(
    migration,
    /grant (insert|update|delete) on table public\.task_/i,
  );
});
