import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const input = {
  title: ' Owner inspection ',
  kind: 'inspection',
  origin: 'user_custom',
  source: { label: ' Owner recommendation ', url: null, version: ' 1 ' },
  schedule: { mode: 'manual' },
};
const snapshot = {
  version: 1,
  origin: 'user_custom',
  source: { label: 'Owner recommendation', url: null, version: '1' },
  sourceSchedule: input.schedule,
  schedule: input.schedule,
};
const timestamp = '2026-10-14T12:00:00+00:00';
const row = {
  rule: {
    id: 'rule',
    vehicle_id: vehicleId,
    component_id: null,
    title: 'Owner inspection',
    kind: 'inspection',
    origin: 'user_custom',
    source_label: snapshot.source.label,
    source_url: null,
    source_version: '1',
    source_schedule: input.schedule,
    schedule: input.schedule,
    version: 1,
    archived_at: null,
    created_at: timestamp,
    updated_at: timestamp,
  },
  instance: {
    id: 'instance',
    rule_id: 'rule',
    rule_snapshot: snapshot,
    status: 'pending',
    last_service_at: null,
    last_service_mileage: null,
    last_service_mileage_unit: null,
    manual_due: false,
    completed_at: null,
    work_record_id: null,
    inspection_outcome: null,
    created_at: timestamp,
    updated_at: timestamp,
  },
};

test('create passes explicit owner action and maps source/schedule/unknown instance', async () => {
  let call;
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      call = { name, args };
      return { data: row, error: null };
    },
  });
  const result = await service.createRule(vehicleId, input);
  assert.equal(result.ok, true);
  assert.deepEqual(call, {
    name: 'create_maintenance_rule',
    args: {
      requested_vehicle_id: vehicleId,
      rule_title: 'Owner inspection',
      rule_kind: 'inspection',
      rule_origin: 'user_custom',
      rule_source_label: 'Owner recommendation',
      rule_source_url: null,
      rule_source_version: '1',
      rule_schedule: input.schedule,
      rule_component_id: null,
    },
  });
  assert.deepEqual(result.data.rule.source, snapshot.source);
  assert.deepEqual(result.data.instance.ruleSnapshot, snapshot);
  assert.deepEqual(result.data.instance.lastService, {
    completedAt: null,
    completedOn: null,
    mileage: null,
    mileageUnit: null,
    notes: null,
  });
});

test('list retains historical snapshots and explicit Vehicle scope', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      assert.equal(name, 'get_vehicle_maintenance_instances');
      assert.deepEqual(args, { requested_vehicle_id: vehicleId });
      return { data: [row], error: null };
    },
  });
  const result = await service.listInstances(vehicleId);
  assert.equal(result.data[0].rule.vehicleId, vehicleId);
  assert.equal(result.data[0].instance.status, 'pending');
});

test('invalid schedules and missing provenance do not send a mutation', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc() {
      assert.fail('invalid mutation');
    },
  });
  for (const override of [
    { title: '' },
    { title: 'x'.repeat(201) },
    { schedule: { mode: 'interval', eventCount: -1 } },
    { source: { label: '', version: '1', url: null } },
    { source: { label: 'Owner', version: '', url: null } },
  ])
    assert.equal(
      (await service.createRule(vehicleId, { ...input, ...override })).error
        .code,
      'VALIDATION',
    );
});

test('maintenance services surface isolation, validation and unavailable failures', async () => {
  for (const [code, expected] of [
    ['P0002', 'NOT_FOUND'],
    ['42501', 'FORBIDDEN'],
    ['23514', 'VALIDATION'],
    ['22000', 'VALIDATION'],
    ['XX000', 'UNAVAILABLE'],
  ]) {
    const service = new SupabaseMaintenanceService({
      async rpc() {
        return { data: null, error: { code } };
      },
    });
    assert.equal(
      (await service.createRule(vehicleId, input)).error.code,
      expected,
    );
    assert.equal((await service.listInstances(vehicleId)).error.code, expected);
  }
});

test('baseline recalculates from unknown to current to due using persisted history and overrides', async () => {
  let saved = structuredClone(row);
  const calls = [];
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'get_vehicle_maintenance_status')
        return {
          data: {
            items: [saved],
            context: {
              vehicleId,
              now: '2026-10-14T12:00:00Z',
              currentComponentIds: [],
              mileage: { amount: 1100, unit: 'mi' },
              completedEvents: null,
            },
          },
          error: null,
        };
      if (name === 'record_previous_maintenance_service')
        saved = {
          ...saved,
          instance: {
            ...saved.instance,
            id: 'new-instance',
            last_service_on: args.service_on,
            last_service_at: '2026-10-01T04:00:00Z',
            last_service_mileage: args.service_mileage,
            last_service_mileage_unit: args.service_mileage_unit,
            last_service_notes: args.service_notes,
          },
        };
      if (name === 'override_maintenance_schedule')
        saved = {
          rule: { ...saved.rule, version: 2, schedule: args.new_schedule },
          instance: {
            ...saved.instance,
            id: 'override-instance',
            rule_snapshot: {
              ...snapshot,
              version: 2,
              schedule: args.new_schedule,
            },
          },
        };
      return { data: saved, error: null };
    },
  });
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'unknown',
  );
  const history = await service.recordPreviousService('instance', {
    completedOn: '2026-10-01',
    mileage: 1000,
    mileageUnit: 'mi',
    notes: ' Receipt ',
  });
  assert.equal(history.data.instance.lastService.completedOn, '2026-10-01');
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'current',
  );
  const overridden = await service.overrideSchedule('new-instance', {
    mode: 'interval',
    mileage: { amount: 100, unit: 'mi' },
  });
  assert.deepEqual(overridden.data.rule.sourceSchedule, { mode: 'manual' });
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'due',
  );
  assert.deepEqual(calls[1], {
    name: 'record_previous_maintenance_service',
    args: {
      requested_instance_id: 'instance',
      service_on: '2026-10-01',
      service_mileage: 1000,
      service_mileage_unit: 'mi',
      service_notes: 'Receipt',
    },
  });
});

test('previous-service entry rejects impossible dates, blank facts and invalid mileage before mutation', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc() {
      assert.fail('invalid mutation');
    },
  });
  const valid = { completedOn: '2026-10-01', mileage: 1000, mileageUnit: 'mi' };
  for (const override of [
    { completedOn: '2026-02-30' },
    { completedOn: 'bad' },
    { mileage: -1 },
    { mileage: 1.5 },
    { mileage: 2147483648 },
    { mileageUnit: null },
    { mileageUnit: 'hours' },
    { completedOn: null, mileage: null, mileageUnit: null },
    { notes: 'x'.repeat(10001) },
  ])
    assert.equal(
      (
        await service.recordPreviousService('instance', {
          ...valid,
          ...override,
        })
      ).error.code,
      'VALIDATION',
    );
  assert.equal(
    (
      await service.overrideSchedule('instance', {
        mode: 'interval',
        eventCount: 0,
      })
    ).error.code,
    'VALIDATION',
  );
});

test('partial service entry preserves missing evidence and refreshes current component/mileage inputs', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      if (name === 'record_previous_maintenance_service') {
        assert.equal(args.service_on, null);
        return {
          data: {
            ...row,
            instance: {
              ...row.instance,
              last_service_mileage: 0,
              last_service_mileage_unit: 'km',
            },
          },
          error: null,
        };
      }
      return {
        data: {
          items: [
            { ...row, rule: { ...row.rule, component_id: 'old-engine' } },
          ],
          context: {
            vehicleId,
            now: '2026-10-14T12:00:00Z',
            currentComponentIds: [],
            mileage: { amount: 5000, unit: 'km' },
            completedEvents: null,
          },
        },
        error: null,
      };
    },
  });
  const result = await service.recordPreviousService('instance', {
    completedOn: null,
    mileage: 0,
    mileageUnit: 'km',
  });
  assert.equal(result.data.instance.lastService.completedAt, null);
  assert.equal(result.data.instance.lastService.mileage, 0);
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'not_applicable',
  );
});

test('stale service and interval edits surface conflict for user reload', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc() {
      return { data: null, error: { code: 'P0001' } };
    },
  });
  assert.equal(
    (
      await service.recordPreviousService('stale', {
        completedOn: '2026-10-01',
        mileage: null,
        mileageUnit: null,
      })
    ).error.code,
    'CONFLICT',
  );
  assert.equal(
    (await service.overrideSchedule('stale', { mode: 'manual' })).error.code,
    'CONFLICT',
  );
});

test('inspection service retains retry IDs, validates outcomes and returns owner-only observations', async () => {
  const calls = [];
  const observation = {
    id: 'observation',
    outcome: 'needs_attention',
    notes: 'Observed mark',
  };
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: observation, error: null };
    },
  });
  await service.recordInspectionObservation(
    'instance',
    'observation',
    'needs_attention',
    ' Observed mark ',
  );
  assert.deepEqual(calls[0], {
    name: 'record_maintenance_inspection_observation',
    args: {
      requested_instance_id: 'instance',
      requested_observation_id: 'observation',
      inspection_outcome: 'needs_attention',
      inspection_notes: 'Observed mark',
    },
  });
  assert.deepEqual(
    (await service.getInspectionObservation('observation')).data,
    observation,
  );
  assert.equal(
    (await service.recordInspectionObservation('instance', 'id', 'diagnosis'))
      .error.code,
    'VALIDATION',
  );
  assert.equal(calls.length, 2);
});

test('upcoming is an explicit view window and does not change the stored interval', async () => {
  const scheduled = {
    ...row,
    instance: {
      ...row.instance,
      last_service_mileage: 1000,
      last_service_mileage_unit: 'mi',
      rule_snapshot: {
        ...snapshot,
        schedule: { mode: 'interval', mileage: { amount: 200, unit: 'mi' } },
      },
    },
  };
  const service = new SupabaseMaintenanceService({
    async rpc() {
      return {
        data: {
          items: [scheduled],
          context: {
            vehicleId,
            now: '2026-10-15T12:00:00Z',
            mileage: { amount: 1100, unit: 'mi' },
            currentComponentIds: [],
            completedEvents: null,
          },
        },
        error: null,
      };
    },
  });
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId)).data[0].assessment.status,
    'current',
  );
  assert.equal(
    (await service.getMaintenanceStatus(vehicleId, { mileage: 100 })).data[0]
      .assessment.status,
    'upcoming',
  );
  assert.equal(scheduled.instance.rule_snapshot.schedule.mileage.amount, 200);
});
