import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabaseMaintenanceBaselineService } from '../apps/mobile/src/services/maintenance.ts';

const vehicleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const baselineRow = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  vehicle_id: vehicleId,
  item_key: 'engine_oil',
  label: 'Engine oil',
  status: 'unknown',
  notes: null,
  created_at: '2026-10-08T20:00:00.000Z',
  updated_at: '2026-10-08T20:00:00.000Z',
};

test('maintenance baseline preserves unknown without inventing due state', async () => {
  const calls = [];
  const service = new SupabaseMaintenanceBaselineService({
    rpc: async (name, input) => {
      calls.push({ name, input });
      return {
        data:
          name === 'get_vehicle_maintenance_baseline'
            ? [baselineRow]
            : baselineRow,
        error: null,
      };
    },
  });

  const loaded = await service.listBaseline(vehicleId);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data[0].status, 'unknown');
  assert.equal('dueStatus' in loaded.data[0], false);

  const saved = await service.saveBaselineEntry(vehicleId, {
    itemKey: 'engine_oil',
    label: 'Engine oil',
    status: 'unknown',
  });
  assert.equal(saved.ok, true);
  assert.equal(calls[1].name, 'save_vehicle_maintenance_baseline');
  assert.equal(calls[1].input.baseline_status, 'unknown');
});

test('baseline validates classifications and field lengths before saving', async () => {
  const service = new SupabaseMaintenanceBaselineService({
    async rpc() {
      assert.fail('invalid baseline mutation');
    },
  });
  const valid = { itemKey: 'service', label: 'Service', status: 'unknown' };
  for (const override of [
    { itemKey: '' },
    { itemKey: 'x'.repeat(101) },
    { label: 'x'.repeat(201) },
    { status: 'overdue' },
    { notes: 'x'.repeat(10001) },
  ])
    assert.equal(
      (await service.saveBaselineEntry(vehicleId, { ...valid, ...override }))
        .error.code,
      'VALIDATION',
    );
});
