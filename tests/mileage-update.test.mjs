import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('vehicle overview exposes the controlled mileage update action', async () => {
  const overview = await readFile(
    new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
    'utf8',
  );

  assert.match(overview, /updateMileage/);
  assert.match(overview, /Update mileage/);
  assert.match(overview, /keyboardType="number-pad"/);
  assert.doesNotMatch(overview, /newMileage < vehicle\.currentMileage/);
});
