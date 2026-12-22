import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
const id = 'a1111111-1111-4111-8111-111111111111',
  vehicleId = 'a2222222-2222-4222-8222-222222222222';
const reference = {
  id,
  title: 'Saved research',
  url: 'https://example.test/original',
  notes: 'User observation',
  kind: 'forum',
  vehicleId,
  taskId: null,
  sourceInboxItemId: null,
  revision: 1,
  archivedAt: null,
  createdAt: '2026-12-22T12:00:00Z',
};
const vehicles = {
  SupabaseVehicleService: class {
    async listVehicles() {
      return { ok: true, data: [{ id: vehicleId, nickname: 'Test Vehicle' }] };
    }
  },
};
test('private reference form saves once, keeps failed input and identity, and inherits Inbox context', async () => {
  let fail = true;
  const calls = [];
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/references/new.tsx', import.meta.url),
    { inboxItemId: id, vehicleId },
    {
      supabase: { supabase: {} },
      vehicles,
      references: {
        SupabaseReferenceService: class {
          async get() {
            return {
              ok: false,
              error: { code: 'NOT_FOUND', message: 'Not yet saved' },
            };
          }
          async save(input) {
            calls.push(input);
            return fail
              ? { ok: false, error: { message: 'Connection unavailable' } }
              : { ok: true, data: reference };
          }
        },
      },
      inbox: {
        SupabaseInboxService: class {
          async get() {
            return {
              ok: true,
              data: {
                id,
                vehicleId,
                rawText: 'Original research text',
                savedUrl: reference.url,
              },
            };
          }
        },
      },
    },
  );
  await app.mount();
  assert.equal(
    app
      .nodes(app.render())
      .find((node) => node.props.accessibilityLabel === 'Reference URL').props
      .value,
    reference.url,
  );
  app.enter('Reference title', 'Keep this research');
  app.click('Notes and context (optional)');
  app.enter('Reference notes', 'Edited observation');
  app.click('Notes and context (optional)');
  app.click('Save reference');
  await app.flush();
  assert.match(app.text(app.render()), /Connection unavailable/);
  fail = false;
  app.click('Save reference');
  await app.flush();
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].id, id);
  assert.equal(calls[0].sourceInboxItemId, id);
  assert.equal(calls[0].vehicleId, vehicleId);
  assert.equal(calls[0].notes, 'Edited observation');
  assert.equal(app.navigation.at(-1).pathname, '/references/[referenceId]');
  assert.ok(!app.text(app.render()).includes('Publish'));
});
test('an old save response cannot navigate away from a different reference draft', async () => {
  let complete;
  const params = {};
  const otherId = 'b1111111-1111-4111-8111-111111111111';
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/references/new.tsx', import.meta.url),
    params,
    {
      supabase: { supabase: {} },
      vehicles,
      references: {
        SupabaseReferenceService: class {
          async get() {
            return {
              ok: true,
              data: { ...reference, id: otherId, title: 'Second reference' },
            };
          }
          async save() {
            return new Promise((resolve) => {
              complete = resolve;
            });
          }
        },
      },
    },
  );
  await app.mount();
  app.enter('Reference title', 'First draft');
  app.click('Save reference');
  await app.flush();
  params.referenceId = otherId;
  await app.mount();
  complete({ ok: true, data: reference });
  await app.flush();
  assert.equal(app.navigation.length, 0);
  assert.equal(
    app
      .nodes(app.render())
      .find((node) => node.props.accessibilityLabel === 'Reference title').props
      .value,
    'Second reference',
  );
});

test('reference detail opens original URL and supports reversible archive without deleting content', async () => {
  const calls = [];
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/app/references/[referenceId].tsx',
      import.meta.url,
    ),
    { referenceId: id },
    {
      supabase: { supabase: {} },
      references: {
        SupabaseReferenceService: class {
          async get() {
            return { ok: true, data: reference };
          }
          async archive(_id, archived) {
            calls.push(archived);
            return {
              ok: true,
              data: {
                ...reference,
                archivedAt: archived ? '2026-12-22T12:00:00Z' : null,
              },
            };
          }
        },
      },
    },
  );
  await app.mount();
  app.click('Open original URL');
  await app.flush();
  assert.equal(app.navigation.at(-1), reference.url);
  app.click('Archive reference');
  await app.flush();
  assert.match(app.text(app.render()), /Archived/);
  app.click('Restore reference');
  await app.flush();
  assert.deepEqual(calls, [true, false]);
  assert.match(app.text(app.render()), /User observation/);
});
test('failed private reference reads show an error and retry rather than a false empty list', async () => {
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/references/index.tsx', import.meta.url),
    { vehicleId },
    {
      supabase: { supabase: {} },
      references: {
        SupabaseReferenceService: class {
          async list() {
            return { ok: false, error: { message: 'Offline references' } };
          }
        },
      },
    },
  );
  await app.mount();
  assert.match(app.text(app.render()), /Offline references/);
  assert.ok(!app.text(app.render()).includes('No matching'));
  app.click('Save a reference');
  assert.equal(app.navigation.at(-1).params.vehicleId, vehicleId);
});
test('AC-009 claim detail separates evidence/applicability and preserves contradictions, sources and Known Issue disclaimer', async () => {
  const claim = {
    id,
    title: 'Fictional Known Issue',
    body: 'Test-only context, not a diagnosis.',
    version: 1,
    status: 'published',
    kind: 'known_issue',
    evidence: 'limited',
    safetyCritical: false,
    reviewNotes: 'Unresolved conflicting reports',
    reviewedAt: '2026-12-22T12:00:00Z',
    sources: [
      {
        id: 's1',
        title: 'Original report',
        url: reference.url,
        type: 'community',
        publisher: 'Test publisher',
        version: '1',
        stance: 'supports',
        citation: 'First report',
      },
      {
        id: 's2',
        title: 'Contrary report',
        url: 'https://example.test/contrary',
        type: 'professional_technical',
        publisher: 'Other publisher',
        version: '2',
        stance: 'contradicts',
        citation: 'Contrary observation',
      },
    ],
    applicability: [
      {
        id: 'a1',
        group: 'engine',
        dimension: 'engine',
        value: 'M50',
        manufacturer: 'BMW',
        yearFrom: null,
        yearTo: null,
        level: 'exact',
      },
    ],
  };
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/knowledge/[claimId].tsx', import.meta.url),
    { claimId: id, vehicleId },
    {
      supabase: { supabase: {} },
      knowledge: {
        SupabaseKnowledgeService: class {
          async getClaim() {
            return { ok: true, data: claim };
          }
        },
      },
      vehicles: {
        SupabaseVehicleService: class {
          async getVehicle() {
            return {
              ok: true,
              data: {
                id: vehicleId,
                year: 1992,
                make: 'Nissan',
                model: '240SX',
              },
            };
          }
          async getVehicleConfiguration() {
            return {
              ok: true,
              data: {
                components: [
                  {
                    componentType: 'engine',
                    family: 'M50',
                    manufacturer: 'BMW',
                    model: null,
                    variant: null,
                    isCurrent: true,
                  },
                ],
                modifications: [],
                usageProfiles: [],
              },
            };
          }
        },
      },
    },
  );
  await app.mount();
  const tree = app.render();
  assert.match(app.text(tree), /not proof that your vehicle has this fault/);
  assert.match(app.text(tree), /Conflicting evidence is preserved/);
  const evidence = app
    .nodes(tree)
    .find((node) => node.type === 'EvidenceSummary');
  assert.equal(evidence.props.evidence, 'limited');
  assert.equal(evidence.props.applicability, 'exact');
  app.click('Contrary report');
  await app.flush();
  assert.equal(app.navigation.at(-1), 'https://example.test/contrary');
  app.click('Review and applicability details');
  assert.match(app.text(app.render()), /AI contributes zero evidence/);
  assert.match(app.text(app.render()), /Unresolved conflicting reports/);
});
test('Knowledge list fails explicitly when current configuration cannot be checked', async () => {
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/knowledge/index.tsx', import.meta.url),
    { vehicleId },
    {
      supabase: { supabase: {} },
      knowledge: {
        SupabaseKnowledgeService: class {
          async getRelevantKnowledge() {
            return {
              ok: false,
              error: { message: 'Current configuration unavailable' },
            };
          }
        },
      },
    },
  );
  await app.mount();
  assert.match(app.text(app.render()), /Current configuration unavailable/);
  assert.ok(!app.text(app.render()).includes('No published claims match'));
});
