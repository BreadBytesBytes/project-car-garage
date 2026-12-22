import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  findBrowser,
  command,
  removeOwnedProfile,
  serveExport,
  validateLocalDatabaseConfig,
  within,
} from '../scripts/acceptance/support.mjs';

test('Metro ignores generated acceptance/cache/export directories and keeps application/dependency sources', async () => {
  const { default: config } = await import('../apps/mobile/metro.config.js');
  assert.equal(
    new Set(config.resolver.blockList.map((pattern) => pattern.flags)).size,
    1,
  );
  const blocked = (path) =>
    config.resolver.blockList.some((pattern) => pattern.test(resolve(path)));
  for (const path of [
    '.expo/acceptance/web/index.html',
    'apps/mobile/.expo/dev-cache-restore/index.html',
    'apps/mobile/dist/index.html',
  ])
    assert.equal(blocked(path), true, path);
  for (const path of [
    'apps/mobile/src/app/references/new.tsx',
    'packages/domain/src/knowledge.ts',
    'node_modules/example/dist/index.js',
  ])
    assert.equal(blocked(path), false, path);
});

test('acceptance database config rejects other projects and ports', async () => {
  const config = await readFile(
    new URL('../supabase/config.toml', import.meta.url),
    'utf8',
  );
  assert.doesNotThrow(() => validateLocalDatabaseConfig(config));
  assert.throws(() =>
    validateLocalDatabaseConfig(
      config.replace(
        'project_id = "project-car-garage"',
        'project_id = "other-project"',
      ),
    ),
  );
  assert.throws(() =>
    validateLocalDatabaseConfig(config.replace('port = 54322', 'port = 65432')),
  );
  assert.throws(
    () => findBrowser({ GARAGE_TEST_BROWSER: 'missing-acceptance-browser' }),
    /Chrome or Edge/,
  );
});
test('acceptance web server serves routes/assets with SQLite headers and rejects path escapes', async () => {
  const artifactRoot = resolve('.expo', 'acceptance-unit');
  await mkdir(artifactRoot, { recursive: true });
  const directory = await mkdtemp(join(artifactRoot, 'server-'));
  let server;
  try {
    await writeFile(
      join(directory, 'index.html'),
      '<title>Acceptance fixture</title>',
    );
    await writeFile(join(directory, 'worker.wasm'), 'fixture-wasm');
    server = await serveExport(directory);
    const page = await fetch(server.url + '/references/new');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Acceptance fixture/);
    assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(
      page.headers.get('cross-origin-embedder-policy'),
      'credentialless',
    );
    const asset = await fetch(server.url + '/worker.wasm');
    assert.equal(asset.headers.get('content-type'), 'application/wasm');
    assert.equal(await asset.text(), 'fixture-wasm');
    assert.equal(
      (await fetch(server.url + '/%2e%2e%2foutside.txt')).status,
      403,
    );
    assert.equal((await fetch(server.url + '/missing.js')).status, 404);
    assert.equal(
      (await fetch(server.url + '/references', { method: 'POST' })).status,
      405,
    );
  } finally {
    await server?.close();
    await removeOwnedProfile(artifactRoot, directory);
  }
});
test('acceptance cleanup only removes its own generated directories', async () => {
  const root = resolve('.expo', 'acceptance-unit');
  await mkdir(root, { recursive: true });
  const profile = await mkdtemp(join(root, 'profile-'));
  await writeFile(join(profile, 'synthetic.txt'), 'test');
  assert.equal(within(root, profile), true);
  assert.equal(within(root, resolve(root, '..', 'elsewhere')), false);
  await assert.rejects(removeOwnedProfile(root, root), /Refusing/);
  await assert.rejects(
    removeOwnedProfile(root, resolve(root, '..', 'elsewhere')),
    /Refusing/,
  );
  await removeOwnedProfile(root, profile);
  await assert.rejects(readFile(join(profile, 'synthetic.txt')), {
    code: 'ENOENT',
  });
});

test('acceptance subprocess failures preserve diagnostics and reject the run', async () => {
  await assert.rejects(
    command(process.execPath, [
      '-e',
      "console.log('synthetic failure');process.exit(3)",
    ]),
    (error) =>
      error.message.includes('(3)') &&
      error.output.includes('synthetic failure'),
  );
  await assert.rejects(
    command(
      process.execPath,
      ['-e', "console.log('synthetic timeout');setTimeout(()=>{},10000)"],
      { timeout: 1000 },
    ),
    (error) =>
      error.message.includes('timed out') && typeof error.output === 'string',
  );
});
