import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/load-module.mjs';
import { screenHarness } from './helpers/screen-harness.mjs';
import { SupabaseAIService } from '../apps/mobile/src/services/ai.ts';

const owner = 'a1111111-1111-4111-8111-111111111111';
const value = {
  mode: 'on_demand',
  configured: false,
  monthlyBudgetUsd: 5,
  projectRemainingUsd: 5,
  ownReservedOrEstimatedUsd: 0,
  model: null,
};
test('AI service bypasses provider for rules and uses explicit gateway-only requests for ambiguous text', async () => {
  const calls = [];
  const service = new SupabaseAIService({
    functions: {
      async invoke(name, body) {
        calls.push([name, body]);
        return { data: { status: 'budget' }, error: null };
      },
    },
    async rpc(name, body) {
      calls.push([name, body]);
      return { data: value, error: null };
    },
  });
  assert.equal(
    (await service.classify('Inspect brakes', 'synthetic-request'))
      .classification.method,
    'rules',
  );
  assert.deepEqual(calls, []);
  assert.match(
    (await service.classify('Corner after weekend', 'synthetic-request'))
      .message,
    /monthly AI budget/,
  );
  assert.equal(calls[0][0], 'ai-gateway');
  assert.equal(calls[0][1].body.operation, 'inbox_classification');
  assert.equal((await service.getSettings()).mode, 'on_demand');
  await service.saveMode('off');
  assert.deepEqual(calls.at(-1), ['save_ai_mode', { requested_mode: 'off' }]);
});
test('settings cannot save after a failed load; failed save retains selected mode and exposes retry', async () => {
  let loadFailure = true,
    saveFailure = true;
  const saves = [];
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/ai-settings.tsx', import.meta.url),
    {},
    {
      AuthProvider: { useAuth: () => ({ session: { user: { id: owner } } }) },
      supabase: { supabase: {} },
      ai: {
        SupabaseAIService: class {
          async getSettings() {
            if (loadFailure) throw Error('offline');
            return value;
          }
          async saveMode(mode) {
            saves.push(mode);
            if (saveFailure) throw Error('offline');
            return { ...value, mode };
          }
        },
      },
    },
  );
  await app.mount();
  assert.match(app.text(app.render()), /could not be loaded/);
  assert.ok(
    !app
      .nodes(app.render())
      .some((n) => n.type === 'Button' && app.text(n) === 'Save AI mode'),
  );
  loadFailure = false;
  app.click('Reload AI settings');
  await app.mount();
  assert.equal(
    app
      .nodes(app.render())
      .find((n) => n.type === 'Button' && app.text(n) === 'Save AI mode').props
      .tone,
    'primary',
  );
  app.click('Off');
  app.click('Save AI mode');
  await app.flush();
  assert.match(app.text(app.render()), /selection is retained/);
  assert.match(app.text(app.render()), /Off \(selected\)/);
  saveFailure = false;
  app.click('Save AI mode');
  await app.flush();
  assert.match(app.text(app.render()), /AI mode saved/);
  assert.deepEqual(saves, ['off', 'off']);
});
test('owner validation scopes storage by owner and rejects corrupt statuses rather than silently discarding results', async () => {
  const writes = [];
  const module = await loadModule(
    new URL('../apps/mobile/src/services/ownerValidation.ts', import.meta.url),
    {
      './devicePreferences': {
        devicePreferences: {
          async get(id, key) {
            writes.push(['get', id, key]);
            return null;
          },
          async set(...args) {
            writes.push(['set', ...args]);
          },
        },
      },
    },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(await module.ownerValidation.load(owner))),
    {},
  );
  const record = {
    'ai-off': { status: 'passed', updatedAt: '2026-12-22T12:00:00Z' },
  };
  await module.ownerValidation.save(owner, record);
  assert.equal(writes[1][1], owner);
  assert.deepEqual(JSON.parse(writes[1][3]), record);
  assert.throws(() => module.parseOwnerValidation('{bad'));
  assert.throws(() =>
    module.parseOwnerValidation(
      '{"ai-off":{"status":"automatic","updatedAt":"2026-12-22"}}',
    ),
  );
  assert.equal(module.ownerChecks.filter((c) => c.deviceOnly).length, 5);
});
test('validation records no automatic acceptance, saves directly, retains results on failure and supports correction', async () => {
  let fail = true;
  let saved = {};
  const writes = [];
  const checks = [
    {
      id: 'ai-off',
      group: 'Knowledge and AI',
      title: 'AI off',
      route: '/ai-settings',
      steps: 'Test it explicitly.',
      deviceOnly: false,
    },
  ];
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/validation.tsx', import.meta.url),
    {},
    {
      AuthProvider: { useAuth: () => ({ session: { user: { id: owner } } }) },
      ownerValidation: {
        ownerChecks: checks,
        ownerValidation: {
          async load() {
            return saved;
          },
          async save(id, value) {
            writes.push([id, structuredClone(value)]);
            if (fail) throw Error('disk');
            saved = value;
          },
        },
      },
    },
  );
  await app.mount();
  assert.match(app.text(app.render()), /0 of 1 owner checks passed/);
  assert.equal(writes.length, 0);
  app.click('AI off: mark Passed');
  await app.flush();
  assert.match(app.text(app.render()), /previous results are unchanged/);
  assert.match(app.text(app.render()), /0 of 1/);
  fail = false;
  app.click('AI off: mark Passed');
  await app.flush();
  assert.match(app.text(app.render()), /1 of 1/);
  app.click('AI off: mark Needs work');
  await app.flush();
  assert.match(app.text(app.render()), /0 of 1/);
  assert.equal(writes.at(-1)[0], owner);
  assert.equal(writes.at(-1)[1]['ai-off'].status, 'needs_work');
  app.click('Open AI off');
  assert.deepEqual(app.navigation, ['/ai-settings']);
});
test('failed validation load cannot be overwritten by a new checklist', async () => {
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/validation.tsx', import.meta.url),
    {},
    {
      AuthProvider: { useAuth: () => ({ session: { user: { id: owner } } }) },
      ownerValidation: {
        ownerChecks: [],
        ownerValidation: {
          async load() {
            throw Error('disk');
          },
          async save() {
            assert.fail('must not save');
          },
        },
      },
    },
  );
  await app.mount();
  assert.match(app.text(app.render()), /Reload before saving/);
  assert.ok(
    !app
      .nodes(app.render())
      .some((n) => String(n.props?.accessibilityLabel).includes('mark')),
  );
});
