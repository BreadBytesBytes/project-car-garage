import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Vehicle Overview confirms archive and permanent delete operations', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
    'utf8',
  );

  assert.match(screen, /Archive vehicle\?/);
  assert.match(screen, /history will be preserved/);
  assert.match(screen, /Permanently delete vehicle\?/);
  assert.match(screen, /This cannot be undone/);
  assert.match(screen, /setConfirmation\('archive'\)/);
  assert.match(screen, /setConfirmation\('delete'\)/);
  assert.match(screen, /Confirm archive/);
  assert.match(screen, /Delete permanently/);
  assert.match(screen, /\.archiveVehicle\(/);
  assert.match(screen, /\.deleteVehicle\(/);
  assert.doesNotMatch(screen, /Alert\.alert/);
  assert.doesNotMatch(screen, /\.from\(['"]vehicles['"]\)\.delete/);
});

test('Garage Home requests active vehicles by default', async () => {
  const garage = await readFile(
    new URL('apps/mobile/src/app/(tabs)/index.tsx', root),
    'utf8',
  );
  const service = await readFile(
    new URL('apps/mobile/src/services/vehicles.ts', root),
    'utf8',
  );

  assert.match(garage, /\.listVehicles\(\)/);
  assert.match(service, /listVehicles\(includeArchived = false\)/);
  assert.match(service, /query\.is\('archived_at', null\)/);
});
