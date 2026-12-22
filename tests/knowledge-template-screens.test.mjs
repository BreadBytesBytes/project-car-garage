import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
import { SupabaseMaintenanceService } from '../apps/mobile/src/services/maintenanceRules.ts';
const id = 'e1000000-0000-4000-8000-000000000001';
const template = {
  id,
  title: 'Reviewed source template',
  kind: 'service',
  componentId: id,
  match: { level: 'exact' },
  claim: {
    id,
    title: 'Fictional source claim',
    version: 1,
    evidence: 'limited',
    sources: [
      {
        title: 'Original fixture source',
        url: 'https://example.invalid/template',
        version: 'Fixture 1',
        type: 'oem',
        stance: 'supports',
      },
    ],
  },
};
const source = new URL(
  '../apps/mobile/src/app/vehicles/[vehicleId]/maintenance.tsx',
  import.meta.url,
);
test('a changed payload after a lost creation response reports a reload conflict', async () => {
  const calls = [];
  const service = new SupabaseMaintenanceService({
    rpc: async (name, input) => {
      calls.push({ name, input });
      return { data: null, error: { code: '23505' } };
    },
  });
  const result = await service.createRule(id, {
    requestId: id,
    title: 'Edited review',
    kind: 'service',
    origin: 'user_custom',
    source: { label: 'Owner custom routine', url: null, version: '1' },
    schedule: { mode: 'manual' },
  });
  assert.equal(result.error.code, 'CONFLICT');
  assert.match(result.error.message, /Reload/);
  assert.equal(calls[0].name, 'create_maintenance_rule_once');
  assert.equal(calls[0].input.requested_creation_id, id);
});
async function setup({ unavailable = false, stale = false } = {}) {
  const saves = [];
  let reads = 0;
  const app = await screenHarness(
    source,
    { vehicleId: id },
    {
      supabase: { supabase: {} },
      vehicles: {
        SupabaseVehicleService: class {
          async getVehicle() {
            return {
              ok: true,
              data: {
                id,
                nickname: 'Fixture',
                currentMileage: 1000,
                mileageUnit: 'mi',
              },
            };
          }
          async getVehicleConfiguration() {
            return { ok: true, data: { components: [] } };
          }
        },
      },
      knowledge: {
        SupabaseKnowledgeService: class {
          async getMaintenanceTemplates() {
            reads++;
            if (unavailable) throw Error('Unavailable fixture');
            return { ok: true, data: stale && reads > 1 ? [] : [template] };
          }
        },
      },
      maintenanceRules: {
        SupabaseMaintenanceService: class {
          async getMaintenanceStatus() {
            return { ok: true, data: [] };
          }
          async createRule(vehicleId, input) {
            saves.push({ vehicleId, input: structuredClone(input) });
            return saves.length === 1
              ? {
                  ok: false,
                  error: { message: 'Fixture lost response; retry' },
                }
              : { ok: true, data: {} };
          }
        },
      },
    },
  );
  await app.mount();
  return { app, saves };
}
test('manual template selection inherits source/component, never assumes history, and retries with the same creation ID', async () => {
  const { app, saves } = await setup();
  app.click('+ Add manual routine');
  await app.flush();
  assert.equal(saves.length, 0);
  app.click('Use a reviewed source template (optional)');
  app.click(template.title);
  assert.ok(app.text(app.render()).includes('No service history'));
  app.click('Save routine');
  await app.flush();
  assert.ok(app.text(app.render()).includes('lost response'));
  app.click('Save routine');
  await app.flush();
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[0], saves[1]);
  assert.ok(saves[0].input.requestId);
  assert.deepEqual(
    { ...saves[0].input, requestId: null },
    {
      requestId: null,
      title: template.title,
      kind: 'service',
      componentId: id,
      origin: 'manufacturer',
      source: {
        label: 'Original fixture source',
        version: 'Fixture 1 · claim v1',
        url: 'https://example.invalid/template',
      },
      schedule: { mode: 'manual' },
    },
  );
});
test('a template that no longer matches cannot create a routine; the failed form remains editable', async () => {
  const { app, saves } = await setup({ stale: true });
  app.click('+ Add manual routine');
  await app.flush();
  app.click('Use a reviewed source template (optional)');
  app.click(template.title);
  app.click('Save routine');
  await app.flush();
  assert.equal(saves.length, 0);
  assert.ok(
    app
      .text(app.render())
      .includes('Template or Vehicle configuration changed'),
  );
  const input = app
    .nodes(app.render())
    .find((n) => n.props.accessibilityLabel === 'Routine name');
  assert.equal(input.props.value, template.title);
});
test('unavailable optional templates leave owner-custom manual capture usable', async () => {
  const { app, saves } = await setup({ unavailable: true });
  app.click('+ Add manual routine');
  await app.flush();
  app.enter('Routine name', 'My own review');
  app.click('Save routine');
  await app.flush();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].input.origin, 'user_custom');
  assert.deepEqual(saves[0].input.schedule, { mode: 'manual' });
});
