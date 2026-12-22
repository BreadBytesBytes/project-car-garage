import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('vehicle overview opens the current configuration editor', async () => {
  const [layout, overview, editor] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/_layout.tsx', root), 'utf8'),
    readFile(
      new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
      'utf8',
    ),
    readFile(
      new URL(
        'apps/mobile/src/app/vehicles/[vehicleId]/configuration.tsx',
        root,
      ),
      'utf8',
    ),
  ]);

  assert.match(layout, /vehicles\/\[vehicleId\]\/configuration/);
  assert.match(overview, /Edit configuration/);
  assert.match(
    overview,
    /pathname: '\/vehicles\/\[vehicleId\]\/configuration'/,
  );
  assert.match(editor, /getVehicleConfiguration/);
  assert.match(editor, /saveVehicleConfiguration/);
  assert.match(editor, /'chassis'/);
  assert.match(editor, /'engine'/);
  assert.match(editor, /'transmission'/);
  assert.match(editor, /VIN identity remains unchanged/);
});
