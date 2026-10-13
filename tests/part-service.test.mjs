import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabasePartService } from '../apps/mobile/src/services/parts.ts';

const vehicleId = '91111111-1111-4111-8111-111111111111';
const vehiclePartId = '92222222-2222-4222-8222-222222222222';
const partId = '93333333-3333-4333-8333-333333333333';
const taskId = '94444444-4444-4444-8444-444444444444';
const timestamp = '2026-10-13T00:00:00.000Z';

const detailRow = {
  part: {
    id: partId,
    owner_id: '95555555-5555-4555-8555-555555555555',
    manufacturer: 'ARP',
    name: 'Extended wheel studs',
    part_number: '100-7716',
    category: 'Wheel hardware',
    notes: null,
    created_at: timestamp,
    updated_at: timestamp,
  },
  vehicle_part: {
    id: vehiclePartId,
    vehicle_id: vehicleId,
    part_id: partId,
    status: 'ordered',
    quantity: 10,
    fitment_scope: 'vehicle',
    fitment_entity_id: null,
    fitment_status: 'claimed',
    fitment_context: null,
    order_date: null,
    received_date: null,
    installed_date: null,
    installed_mileage: null,
    removed_date: null,
    created_at: timestamp,
    updated_at: timestamp,
  },
  task_relations: [],
};

test('PartService creates separate identity and vehicle lifecycle state', async () => {
  const calls = [];
  const service = new SupabasePartService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: detailRow, error: null };
    },
  });

  assert.equal(
    (await service.createPart({ vehicleId, name: '   ' })).ok,
    false,
  );
  assert.equal(
    (
      await service.createPart({
        vehicleId,
        name: 'Custom bracket',
        fitmentScope: 'custom',
      })
    ).ok,
    false,
  );

  const created = await service.createPart({
    vehicleId,
    name: ' Extended wheel studs ',
    manufacturer: ' ARP ',
    partNumber: ' 100-7716 ',
    category: ' Wheel hardware ',
    status: 'ordered',
    quantity: 10,
    fitmentStatus: 'claimed',
  });

  assert.equal(created.ok, true);
  assert.equal(created.data.part.name, 'Extended wheel studs');
  assert.equal(created.data.vehiclePart.status, 'ordered');
  assert.equal(calls[0].name, 'create_vehicle_part');
  assert.equal(calls[0].input.part_manufacturer, 'ARP');
  assert.equal(calls[0].input.part_quantity, 10);
});

test('PartService lists, searches, and maps Task relationships', async () => {
  const calls = [];
  const relationRow = {
    task_id: taskId,
    part_id: vehiclePartId,
    requirement_type: 'related',
    created_at: timestamp,
  };
  const service = new SupabasePartService({
    async rpc(name, input) {
      calls.push({ name, input });
      return name === 'associate_vehicle_part_task'
        ? { data: relationRow, error: null }
        : {
            data: [{ ...detailRow, task_relations: [relationRow] }],
            error: null,
          };
    },
  });

  const listed = await service.listVehicleParts({
    vehicleId,
    search: ' 100-7716 ',
  });
  const associated = await service.associateTask(
    vehiclePartId,
    taskId,
    'related',
  );

  assert.equal(listed.ok, true);
  assert.equal(listed.data[0].taskRelations[0].vehiclePartId, vehiclePartId);
  assert.equal(associated.ok, true);
  assert.equal(associated.data.type, 'related');
  assert.equal(calls[0].input.search_text, '100-7716');
});

test('PartService controls lifecycle and received-date operations', async () => {
  const calls = [];
  const service = new SupabasePartService({
    async rpc(name, input) {
      calls.push({ name, input });
      return {
        data: {
          ...detailRow,
          vehicle_part: {
            ...detailRow.vehicle_part,
            status:
              name === 'mark_vehicle_part_received' ? 'owned' : 'installed',
            received_date:
              name === 'mark_vehicle_part_received' ? input.received_on : null,
          },
        },
        error: null,
      };
    },
  });

  assert.equal(
    (await service.markReceived(vehiclePartId, '2026-02-30')).ok,
    false,
  );
  assert.equal(
    (await service.setLifecycleStatus(vehiclePartId, 'installed')).ok,
    true,
  );
  const received = await service.markReceived(vehiclePartId, '2026-10-12');
  assert.equal(received.ok, true);
  assert.equal(received.data.vehiclePart.receivedDate, '2026-10-12');
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['set_vehicle_part_lifecycle_status', 'mark_vehicle_part_received'],
  );
});
