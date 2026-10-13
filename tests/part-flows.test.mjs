import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { groupVehicleParts } from '../packages/domain/src/index.ts';

const root = new URL('../', import.meta.url);

function detail(id, status) {
  return {
    part: { id: `part-${id}`, name: id },
    vehiclePart: { id, status },
    taskRelations: [],
  };
}

test('Parts groups put Ready to Install first and retain status counts', () => {
  const groups = groupVehicleParts([
    detail('wanted-one', 'wanted'),
    detail('owned-one', 'owned'),
    detail('owned-two', 'owned'),
    detail('installed-one', 'installed'),
  ]);

  assert.deepEqual(
    groups.map(({ status, label, items }) => [status, label, items.length]),
    [
      ['owned', 'Ready to Install', 2],
      ['wanted', 'Wanted', 1],
      ['installed', 'Installed', 1],
    ],
  );
});

test('Parts screens expose global, vehicle, search and fast-add context', async () => {
  const [layout, list, form, detailScreen, overview] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/_layout.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/(tabs)/parts.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/parts/new.tsx', root), 'utf8'),
    readFile(
      new URL('apps/mobile/src/app/parts/[vehiclePartId].tsx', root),
      'utf8',
    ),
    readFile(
      new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
      'utf8',
    ),
  ]);

  assert.match(layout, /name="parts\/new"/);
  assert.match(layout, /name="parts\/\[vehiclePartId\]"/);
  assert.match(list, /groupVehicleParts/);
  assert.match(list, /Search name, manufacturer, or part number/);
  assert.match(list, /includeTerminal: true/);
  assert.match(list, /PART_LIFECYCLE_GROUPS/);
  assert.match(list, /vehicleId/);
  assert.match(form, /getVehicleConfiguration/);
  for (const scope of [
    'vehicle',
    'chassis',
    'engine',
    'transmission',
    'modification',
    'custom',
  ]) {
    assert.match(form, new RegExp(`'${scope}'`));
  }
  assert.match(detailScreen, /associateTask/);
  assert.match(detailScreen, /markReceived/);
  assert.match(overview, /Parts Ready \(\$\{readyParts\.length\}\)/);
  assert.match(overview, /pathname: '\/parts'/);
  assert.match(overview, /pathname: '\/parts\/new'/);
});

test('Garage counts owned Parts as ready without treating ordered as ready', async () => {
  const garage = await readFile(
    new URL('apps/mobile/src/app/(tabs)/index.tsx', root),
    'utf8',
  );

  assert.match(garage, /vehiclePart\.status === 'owned'/);
  assert.match(garage, /SupabasePartService/);
  assert.doesNotMatch(
    garage,
    /vehiclePart\.status === 'ordered'.*readyPartCount/s,
  );
});
