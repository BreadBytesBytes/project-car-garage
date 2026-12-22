import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Vehicle Overview loads vehicle context and all required sections', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
    'utf8',
  );

  assert.match(screen, /useFocusEffect/);
  assert.match(screen, /getVehicleConfiguration/);
  assert.match(screen, /Confirmed facts/);
  assert.match(screen, /Current configuration/);
  assert.match(screen, /Needs Attention/);
  assert.match(screen, /Current Work/);
  assert.match(screen, /Parts Ready/);
  assert.match(screen, /Upcoming Event/);
  assert.match(screen, /Maintenance/);
  assert.match(screen, /Recent History/);
  assert.match(screen, /Plan My Next Work Session/);
  assert.match(screen, /pathname: '\/work-plans\/new'/);
});

test('Vehicle Overview empty states avoid inventing status', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
    'utf8',
  );

  assert.match(screen, /Unknown history is not overdue/);
  assert.match(screen, /Review recorded Issues and Tasks in Work/);
  assert.doesNotMatch(screen, /No safety, blocker, or priority items recorded/);
  assert.doesNotMatch(screen, /health percentage|health score/i);
});
