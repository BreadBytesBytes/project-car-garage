import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as domain from '../packages/domain/src/index.ts';
import { SupabaseMaintenanceBaselineService } from '../apps/mobile/src/services/maintenance.ts';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';

const require = createRequire(import.meta.url);
const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const timestamp = '2026-10-14T12:00:00Z';
const source = await readFile(
  new URL(
    '../apps/mobile/src/app/vehicles/[vehicleId]/maintenance-baseline.tsx',
    import.meta.url,
  ),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

function harness(rpc) {
  let cursor = 0;
  let focus;
  const state = [];
  const module = { exports: {} };
  const tokens = { colors: {}, spacing: { md: 16 }, radius: 12 };
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    require(name) {
      if (name === 'react')
        return {
          useCallback: (fn) => fn,
          useState(initial) {
            const index = cursor++;
            if (!(index in state)) state[index] = initial;
            return [
              state[index],
              (value) => {
                state[index] =
                  typeof value === 'function' ? value(state[index]) : value;
              },
            ];
          },
        };
      if (name === 'react-native')
        return {
          Text: 'Text',
          TextInput: 'TextInput',
          View: 'View',
          ActivityIndicator: 'ActivityIndicator',
          StyleSheet: { create: (value) => value },
        };
      if (name === 'expo-router')
        return {
          useLocalSearchParams: () => ({ vehicleId }),
          useFocusEffect: (fn) => {
            focus = fn;
          },
        };
      if (name === 'expo-crypto')
        return { randomUUID: () => 'stable-new-entry-key' };
      if (name === '@project-car-garage/ui')
        return {
          Button: 'Button',
          ButtonText: 'ButtonText',
          FormScrollView: 'FormScrollView',
          tokens,
        };
      if (name === '@project-car-garage/domain') return domain;
      if (name.endsWith('/lib/supabase')) return { supabase: { rpc } };
      if (name.endsWith('/services/maintenance'))
        return { SupabaseMaintenanceBaselineService };
      if (name.endsWith('/services/maintenanceRules'))
        return { SupabaseMaintenanceService };
      if (name.endsWith('/services/vehicles'))
        return {
          SupabaseVehicleService: class {
            async getVehicle() {
              return domain.serviceSuccess({ mileageUnit: 'km' });
            }
          },
        };
      return require(name);
    },
  });
  function render() {
    cursor = 0;
    return module.exports.default();
  }
  function nodes(tree) {
    if (Array.isArray(tree)) return tree.flatMap(nodes);
    if (!tree || typeof tree !== 'object') return [];
    return [tree, ...nodes(tree.props?.children)];
  }
  function text(tree) {
    if (Array.isArray(tree)) return tree.map(text).join('');
    return tree && typeof tree === 'object'
      ? text(tree.props?.children)
      : String(tree ?? '');
  }
  async function flush() {
    await new Promise(setImmediate);
  }
  return {
    render,
    nodes,
    text,
    flush,
    async mount() {
      render();
      focus();
      await flush();
    },
    click(label) {
      const button = nodes(render()).find(
        (node) => node.type === 'Button' && text(node) === label,
      );
      assert.ok(button, `missing button: ${label}`);
      assert.equal(button.props.disabled, false, `${label} is disabled`);
      button.props.onPress();
    },
    enter(label, value) {
      const input = nodes(render()).find(
        (node) =>
          node.type === 'TextInput' && node.props.accessibilityLabel === label,
      );
      assert.ok(input, `missing field: ${label}`);
      input.props.onChangeText(value);
    },
  };
}

function emptyState() {
  return {
    items: [],
    context: {
      vehicleId,
      now: timestamp,
      currentComponentIds: [],
      mileage: { amount: 1000, unit: 'km' },
      completedEvents: null,
    },
  };
}

test('failed baseline save retains the draft and reuses its key on retry', async () => {
  const saves = [];
  let retry = false;
  const screen = harness(async (name, args) => {
    if (name === 'get_vehicle_maintenance_baseline')
      return { data: [], error: null };
    if (name === 'get_vehicle_maintenance_status')
      return { data: emptyState(), error: null };
    saves.push(args);
    return retry
      ? {
          data: {
            id: 'entry',
            vehicle_id: vehicleId,
            item_key: args.baseline_item_key,
            label: args.baseline_label,
            status: args.baseline_status,
            notes: args.baseline_notes,
            created_at: timestamp,
            updated_at: timestamp,
          },
          error: null,
        }
      : { data: null, error: { code: 'XX000' } };
  });
  await screen.mount();
  screen.click('+ Add baseline item');
  screen.enter('Baseline item name', 'Owner service');
  screen.enter('Maintenance notes', 'No receipts');
  const actions = screen
    .nodes(screen.render())
    .filter((node) => node.type === 'Button');
  assert.equal(
    actions.find((node) => screen.text(node) === 'Save').props.tone,
    'primary',
  );
  assert.equal(
    actions.find((node) => screen.text(node) === 'Cancel').props.tone,
    'secondary',
  );
  screen.click('Save');
  await screen.flush();
  assert.match(screen.text(screen.render()), /baseline operation failed/);
  assert.equal(
    screen
      .nodes(screen.render())
      .find((node) => node.props?.accessibilityLabel === 'Baseline item name')
      .props.value,
    'Owner service',
  );
  retry = true;
  screen.click('Save');
  await screen.flush();
  assert.equal(saves.length, 2);
  assert.equal(saves[0].baseline_item_key, saves[1].baseline_item_key);
  assert.equal(saves[1].baseline_status, 'unknown');
  assert.match(screen.text(screen.render()), /Saved\./);
});

test('previous-service form sends blank mileage as unknown and uses the pending instance', async () => {
  let mutation;
  const snapshot = {
    version: 1,
    origin: 'user_custom',
    source: { label: 'Owner baseline', version: '1', url: null },
    sourceSchedule: { mode: 'manual' },
    schedule: { mode: 'manual' },
  };
  const row = {
    rule: {
      id: 'rule',
      vehicle_id: vehicleId,
      component_id: null,
      title: 'Owner service',
      kind: 'service',
      origin: 'user_custom',
      source_label: 'Owner baseline',
      source_version: '1',
      source_url: null,
      source_schedule: snapshot.sourceSchedule,
      schedule: snapshot.schedule,
      version: 1,
      archived_at: null,
      created_at: timestamp,
      updated_at: timestamp,
    },
    instance: {
      id: 'pending-instance',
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
  const screen = harness(async (name, args) => {
    if (name === 'get_vehicle_maintenance_baseline')
      return { data: [], error: null };
    if (name === 'get_vehicle_maintenance_status')
      return { data: { ...emptyState(), items: [row] }, error: null };
    mutation = args;
    return { data: null, error: { code: 'P0001' } };
  });
  await screen.mount();
  screen.click('Record previous service');
  screen.enter('Previous service date', '2026-10-01');
  screen.click('Save');
  await screen.flush();
  assert.equal(mutation.requested_instance_id, 'pending-instance');
  assert.equal(mutation.service_on, '2026-10-01');
  assert.equal(mutation.service_mileage, null);
  assert.equal(mutation.service_mileage_unit, null);
  assert.match(screen.text(screen.render()), /Cancel this edit and reload/);
  assert.equal(
    screen
      .nodes(screen.render())
      .find(
        (node) => node.props?.accessibilityLabel === 'Previous service date',
      ).props.value,
    '2026-10-01',
  );
});
