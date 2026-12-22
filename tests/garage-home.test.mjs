import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sortGarageVehicleSummaries } from '../packages/domain/src/index.ts';

const root = new URL('../', import.meta.url);

function summary(id, createdAt, attention = {}) {
  return {
    vehicle: { id, createdAt },
    safetyAttentionCount: 0,
    eventBlockerCount: 0,
    dueMaintenanceCount: 0,
    highPriorityWorkCount: 0,
    readyPartCount: 0,
    upcomingEventCount: 0,
    ...attention,
  };
}

test('Garage Home sorts attention priorities before stable vehicle order', () => {
  const ordinaryOlder = summary('a', '2026-10-01T00:00:00Z');
  const ordinaryNewer = summary('b', '2026-10-02T00:00:00Z');
  const partsReady = summary('c', '2026-10-03T00:00:00Z', {
    readyPartCount: 1,
  });
  const dueMaintenance = summary('d', '2026-10-04T00:00:00Z', {
    dueMaintenanceCount: 1,
  });
  const safety = summary('e', '2026-10-05T00:00:00Z', {
    safetyAttentionCount: 1,
  });

  const sorted = sortGarageVehicleSummaries([
    ordinaryNewer,
    partsReady,
    safety,
    ordinaryOlder,
    dueMaintenance,
  ]);

  assert.deepEqual(
    sorted.map(({ vehicle }) => vehicle.id),
    ['e', 'd', 'c', 'a', 'b'],
  );
});

test('Garage Home reloads owned vehicles on focus without a health score', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/(tabs)/index.tsx', root),
    'utf8',
  );

  assert.match(screen, /useFocusEffect/);
  assert.match(screen, /listVehicles/);
  assert.match(screen, /GarageVehicleCard/);
  assert.match(screen, /pathname: '\/vehicles\/\[vehicleId\]'/);
  assert.doesNotMatch(screen, /health percentage|health score/i);
});
