import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';
import { evaluateMaintenance } from '../packages/domain/src/index.ts';
import { SupabaseHistoryService } from '../apps/mobile/src/services/history.ts';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const instanceId = 'a2222222-2222-4222-8222-222222222222';
const snapshot = {
  version: 2,
  origin: 'user_custom',
  source: { label: 'Owner routine', version: '1', url: null },
  sourceSchedule: { mode: 'manual' },
  schedule: { mode: 'interval', mileage: { amount: 100, unit: 'mi' } },
};
const context = {
  vehicleId,
  now: '2026-10-15T12:00:00Z',
  mileage: { amount: 1100, unit: 'mi' },
  currentComponentIds: [],
  completedEvents: null,
};
const row = {
  rule: {
    id: 'rule',
    vehicle_id: vehicleId,
    component_id: null,
    title: 'Test routine',
    kind: 'inspection',
    origin: snapshot.origin,
    source_label: snapshot.source.label,
    source_version: '1',
    source_url: null,
    source_schedule: snapshot.sourceSchedule,
    schedule: snapshot.schedule,
    version: 2,
    archived_at: null,
  },
  instance: {
    id: instanceId,
    rule_id: 'rule',
    rule_snapshot: snapshot,
    status: 'pending',
    last_service_at: null,
    last_service_mileage: null,
    last_service_mileage_unit: null,
    manual_due: false,
  },
};
const record = {
  id: 'record',
  vehicle_id: vehicleId,
  title: 'Test routine',
  mileage: 1100,
  notes: 'Used test supplies',
  work_plan_id: null,
  completed_at: context.now,
};
const detail = {
  record,
  tasks: [],
  parts: [],
  notes: [],
  attachments: [],
  maintenance: {
    instanceId,
    ruleTitle: 'Test routine',
    kind: 'inspection',
    ruleSnapshot: snapshot,
    inspectionOutcome: 'good',
    mileageUnit: 'mi',
  },
};
const vehicle = { id: vehicleId, currentMileage: 1100, mileageUnit: 'mi' };
const part = {
  part: { name: 'Test filter' },
  vehiclePart: { id: 'part', status: 'owned' },
};
const input = {
  completionId: 'a3333333-3333-4333-8333-333333333333',
  mileage: 1100,
  mileageUnit: 'mi',
  inspectionOutcome: 'good',
  installedVehiclePartIds: ['part'],
  notes: ' Used test supplies ',
};

test('completion validates inputs before mutation and maps the retained Work Record provenance', async () => {
  const calls = [];
  const service = new SupabaseMaintenanceService({
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: detail, error: null };
    },
  });
  for (const invalid of [
    { mileage: -1 },
    { mileage: NaN },
    { mileage: 1.5 },
    { mileage: 2147483648 },
    { mileageUnit: 'hours' },
    { inspectionOutcome: 'diagnosed' },
    { installedVehiclePartIds: ['part', 'part'] },
    { notes: 'x'.repeat(10001) },
    { completionId: null },
  ]) {
    assert.equal(
      (await service.completeMaintenance(instanceId, { ...input, ...invalid }))
        .error.code,
      'VALIDATION',
    );
  }
  assert.equal(calls.length, 0);
  const result = await service.completeMaintenance(instanceId, input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.maintenance, detail.maintenance);
  assert.deepEqual(calls[0], {
    name: 'complete_maintenance',
    args: {
      requested_instance_id: instanceId,
      requested_completion_id: input.completionId,
      completion_mileage: 1100,
      completion_mileage_unit: 'mi',
      completion_inspection_outcome: 'good',
      installed_vehicle_part_ids: ['part'],
      completion_notes: 'Used test supplies',
    },
  });
});

test('completion screen waits for explicit save and preserves notes, selections and request ID on a failed save', async () => {
  const calls = [];
  let succeed = false;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'get_vehicle_maintenance_status')
      return { data: { items: [row], context }, error: null };
    assert.equal(name, 'complete_maintenance');
    return succeed
      ? { data: detail, error: null }
      : { data: null, error: { code: 'XX000' } };
  };
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/app/vehicles/[vehicleId]/maintenance-complete.tsx',
      import.meta.url,
    ),
    { vehicleId, instanceId },
    {
      supabase: { supabase: { rpc } },
      maintenanceRules: { SupabaseMaintenanceService },
      vehicles: {
        SupabaseVehicleService: class {
          async getVehicle() {
            return { ok: true, data: vehicle };
          }
        },
      },
      parts: {
        SupabasePartService: class {
          async listVehicleParts() {
            return { ok: true, data: [part] };
          }
        },
      },
    },
  );
  await screen.mount();
  assert.deepEqual(
    calls.map((call) => call.name),
    ['get_vehicle_maintenance_status'],
  );
  const save = screen
    .nodes(screen.render())
    .find(
      (node) =>
        node.props?.accessibilityLabel === 'Save maintenance completion',
    );
  assert.equal(
    save.props.disabled,
    true,
    'inspection requires a newly chosen outcome',
  );
  screen.click('Good');
  screen.enter('Completion notes and consumables', 'Used test supplies');
  screen.click('Installed Parts (optional)');
  screen.click('Install Test filter');
  screen.click('Save maintenance completion');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Check your connection and retry/);
  await screen.refresh();
  assert.equal(
    screen
      .nodes(screen.render())
      .find(
        (node) =>
          node.props?.accessibilityLabel === 'Completion notes and consumables',
      ).props.value,
    'Used test supplies',
  );
  succeed = true;
  screen.click('Save maintenance completion');
  await screen.flush();
  const mutations = calls.filter(
    (call) => call.name === 'complete_maintenance',
  );
  assert.equal(mutations.length, 2);
  assert.deepEqual(mutations[0].args, mutations[1].args);
  assert.deepEqual([...mutations[1].args.installed_vehicle_part_ids], ['part']);
  assert.equal(screen.navigation[0].pathname, '/work-records/[workRecordId]');
  assert.equal(screen.navigation[0].params.workRecordId, 'record');
  assert.ok(!calls.some((call) => call.name === 'create_issue'));
});

test('new completion anchors calculate the next mileage/time interval while explicit inspection attention stays due', async () => {
  const service = new SupabaseMaintenanceService({
    async rpc() {
      return {
        data: {
          items: [
            {
              ...row,
              instance: {
                ...row.instance,
                id: 'next',
                last_service_at: context.now,
                last_service_mileage: 1100,
                last_service_mileage_unit: 'mi',
              },
              latest_inspection: { outcome: 'good' },
            },
          ],
          context,
        },
        error: null,
      };
    },
  });
  const {
    data: [next],
  } = await service.getMaintenanceStatus(vehicleId);
  assert.equal(next.assessment.status, 'current');
  assert.equal(next.assessment.triggers[0].dueMileage.amount, 1200);
  assert.equal(
    evaluateMaintenance(next, {
      ...context,
      mileage: { amount: 1200, unit: 'mi' },
    }).data.status,
    'due',
  );
  assert.equal(
    evaluateMaintenance(
      { ...next, latestInspection: { outcome: 'needs_attention' } },
      context,
    ).data.status,
    'due',
  );
  const timeOnly = {
    ...next,
    instance: {
      ...next.instance,
      ruleSnapshot: {
        ...snapshot,
        schedule: {
          mode: 'interval',
          elapsedTime: { amount: 1, unit: 'months' },
        },
      },
    },
  };
  assert.equal(
    evaluateMaintenance(timeOnly, context).data.triggers[0].dueAt,
    '2026-11-15T12:00:00.000Z',
  );
});

test('maintenance Work Record displays retained source and outcome without unrelated empty sections', async () => {
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/app/work-records/[workRecordId].tsx',
      import.meta.url,
    ),
    { workRecordId: 'record' },
    {
      supabase: {
        supabase: {
          async rpc(name) {
            assert.equal(name, 'get_work_record_detail');
            return { data: detail, error: null };
          },
        },
      },
      history: { SupabaseHistoryService },
      SavedAttachmentPreview: {
        SavedAttachmentPreview: 'SavedAttachmentPreview',
      },
    },
  );
  await screen.mount();
  const text = screen.text(screen.render());
  assert.match(text, /Outcome: Good/);
  assert.match(text, /Schedule at completion: Every 100 mi/);
  assert.match(text, /Original recommendation: Manual service or inspection/);
  assert.match(text, /Source: Owner routine.*Rule version 2/);
  assert.match(text, /Used test supplies/);
  assert.ok(
    !screen
      .nodes(screen.render())
      .some((node) =>
        ['Completed Tasks', 'Parts', 'Notes and attachments'].includes(
          node.props?.title,
        ),
      ),
  );
});
