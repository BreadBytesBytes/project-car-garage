import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';
import { SupabaseIssueService } from '../apps/mobile/src/services/issues.ts';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const observationId = 'a3333333-3333-4333-8333-333333333333';
const snapshot = {
  version: 1,
  origin: 'user_custom',
  source: {
    label: 'Owner inspection reference',
    version: 'edition-1',
    url: 'https://example.test/inspection',
  },
  sourceSchedule: { mode: 'manual' },
  schedule: { mode: 'manual' },
};
const row = {
  rule: {
    id: 'rule',
    vehicle_id: vehicleId,
    component_id: null,
    title: 'Tire inspection',
    kind: 'inspection',
    origin: 'user_custom',
    source_label: snapshot.source.label,
    source_version: snapshot.source.version,
    source_url: snapshot.source.url,
    source_schedule: snapshot.sourceSchedule,
    schedule: snapshot.schedule,
    version: 1,
    archived_at: null,
  },
  instance: {
    id: 'pending',
    rule_id: 'rule',
    rule_snapshot: snapshot,
    status: 'pending',
    last_service_at: null,
    last_service_on: null,
    last_service_mileage: null,
    last_service_mileage_unit: null,
    manual_due: false,
  },
  latest_inspection: null,
};
const vehicle = {
  id: vehicleId,
  year: 1992,
  make: 'Nissan',
  model: '240SX',
  mileageUnit: 'mi',
};
const observation = {
  id: observationId,
  instanceId: 'pending',
  ruleId: 'rule',
  vehicleId,
  ruleTitle: 'Tire inspection',
  ruleSnapshot: snapshot,
  outcome: 'needs_attention',
  observedOn: '2026-10-01',
  observedAt: '2026-10-01T12:00:00Z',
  mileage: 1100,
  mileageUnit: 'mi',
  notes: 'Visible sidewall mark',
};
const vehicleModule = {
  SupabaseVehicleService: class {
    async getVehicle() {
      return { ok: true, data: vehicle };
    }
    async listVehicles() {
      return { ok: true, data: [vehicle] };
    }
    async getVehicleConfiguration() {
      return { ok: true, data: { components: [] } };
    }
  },
};

test('Maintenance Why shows source/history and inspection save offers review without creating an Issue', async () => {
  let saved = structuredClone(row);
  const calls = [];
  let retry = false;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'get_vehicle_maintenance_status')
      return {
        data: {
          items: [saved],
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
    assert.equal(name, 'record_maintenance_inspection_observation');
    if (!retry) return { data: null, error: { code: 'XX000' } };
    saved.latest_inspection = { ...observation, notes: args.inspection_notes };
    return { data: saved.latest_inspection, error: null };
  };
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/app/vehicles/[vehicleId]/maintenance.tsx',
      import.meta.url,
    ),
    { vehicleId },
    {
      supabase: { supabase: { rpc } },
      maintenanceRules: { SupabaseMaintenanceService },
      vehicles: vehicleModule,
    },
  );
  await screen.mount();
  assert.match(screen.text(screen.render()), /Unknown history \(1\)/);
  screen.click('Why Tire inspection');
  assert.match(
    screen.text(screen.render()),
    /Owner inspection reference.*edition-1/,
  );
  assert.match(
    screen.text(screen.render()),
    /Last recorded service: date unknown.*mileage unknown/,
  );
  screen.click('Open source');
  await screen.flush();
  assert.equal(screen.navigation[0], 'https://example.test/inspection');
  screen.click('Record inspection observation');
  screen.click('Needs Attention');
  screen.enter('Inspection observation notes', 'Visible sidewall mark');
  screen.click('Save inspection observation');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Check your connection and retry/);
  assert.equal(
    screen
      .nodes(screen.render())
      .find(
        (node) =>
          node.props?.accessibilityLabel === 'Inspection observation notes',
      ).props.value,
    'Visible sidewall mark',
  );
  retry = true;
  screen.click('Save inspection observation');
  await screen.flush();
  assert.match(screen.text(screen.render()), /Due \(1\)/);
  assert.equal(
    calls.filter(
      (call) => call.name === 'record_maintenance_inspection_observation',
    ).length,
    2,
  );
  const savedCalls = calls.filter(
    (call) => call.name === 'record_maintenance_inspection_observation',
  );
  assert.equal(
    savedCalls[0].args.requested_observation_id,
    savedCalls[1].args.requested_observation_id,
  );
  assert.ok(!calls.some((call) => call.name === 'create_issue'));
  screen.click('Review observation as an Issue');
  assert.equal(screen.navigation[1].pathname, '/issues/new');
  assert.deepEqual(Object.keys(screen.navigation[1].params).sort(), [
    'inspectionObservationId',
    'vehicleId',
  ]);
  assert.equal(
    screen.navigation[1].params.inspectionObservationId,
    observationId,
  );
});

test('Issue prefill retrieves private observation by ID and waits for explicit Save', async () => {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'get_maintenance_inspection_observation')
      return { data: observation, error: null };
    assert.equal(name, 'create_issue');
    return {
      data: { id: 'issue', vehicle_id: args.requested_vehicle_id },
      error: null,
    };
  };
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/issues/new.tsx', import.meta.url),
    { vehicleId, inspectionObservationId: observationId },
    {
      supabase: { supabase: { rpc } },
      maintenanceRules: { SupabaseMaintenanceService },
      issues: { SupabaseIssueService },
      inbox: { SupabaseInboxService: class {} },
      vehicles: vehicleModule,
    },
  );
  await screen.mount();
  assert.deepEqual(
    calls.map((call) => call.name),
    ['get_maintenance_inspection_observation'],
  );
  const inputs = screen
    .nodes(screen.render())
    .filter((node) => node.type === 'TextInput');
  assert.equal(
    inputs.find((node) => node.props.accessibilityLabel === 'Issue title').props
      .value,
    'Tire inspection: needs attention',
  );
  assert.equal(
    inputs.find((node) => node.props.accessibilityLabel === 'Issue details')
      .props.value,
    'Visible sidewall mark',
  );
  screen.enter('Issue title', 'Sidewall mark observed');
  screen.click('Create Issue');
  await screen.flush();
  assert.equal(calls.at(-1).name, 'create_issue');
  assert.equal(calls.at(-1).args.issue_title, 'Sidewall mark observed');
  assert.equal(calls.at(-1).args.issue_severity, 'unassessed');
});
