import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Task detail uses confirmed Part names and lifecycle states', async () => {
  const detail = await readFile(
    new URL('apps/mobile/src/app/tasks/[taskId].tsx', root),
    'utf8',
  );

  assert.match(detail, /name: requirement\.partName/);
  assert.match(detail, /state: requirement\.partState/);
  assert.match(
    detail,
    /\{requirement\.partName\}: \{label\(requirement\.partState\)\}/,
  );
  assert.match(detail, /Manage Task associations from Part detail/);
  assert.doesNotMatch(detail, /Parts catalog is\s+added/);
});

test('Part readiness and recommendations use deterministic confirmed state', async () => {
  const migration = await readFile(
    new URL(
      'supabase/migrations/20261013130000_integrate_parts_readiness.sql',
      root,
    ),
    'utf8',
  );

  assert.match(
    migration,
    /vehicle_parts\.status not in \('owned', 'installed'\)/,
  );
  assert.match(migration, /private\.refresh_vehicle_part_tasks/);
  assert.match(migration, /'part_name', parts\.name/);
  assert.match(migration, /'part_state', vehicle_parts\.status/);
  assert.match(migration, /vehicle_parts\.status = 'owned'/);
  assert.doesNotMatch(migration, /\b(ai|llm|openai)\b/i);
});
