import { createRequire } from 'node:module';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  command,
  findBrowser,
  inspectDatabase,
  localContainer,
  serveExport,
  validateLocalDatabaseConfig,
} from './acceptance/support.mjs';
import { runBrowserChecks } from './acceptance/browser.mjs';
import { testApiUrl, testPublicKey } from './acceptance/fixture.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = join(root, '.expo', 'acceptance');
const temporaryBuildDirectory = join(artifacts, 'build-temp');
const require = createRequire(import.meta.url);
const expo = join(dirname(require.resolve('expo/package.json')), 'bin', 'cli');
const supabase = join(
  dirname(require.resolve('supabase/package.json')),
  'dist',
  'supabase.js',
);
const report = {
  startedAt: new Date().toISOString(),
  status: 'running',
  database: 'local project-car-garage only',
  browserBackend: testApiUrl,
  steps: [
    'preflight',
    'local-database',
    'web-build',
    'fixture-configuration',
    'quality',
    'database-tests',
    'completion-concurrency',
    'knowledge-concurrency',
    'ai-concurrency',
    'ios-bundle',
    'browser-workflow',
  ].map((name) => ({ name, status: 'not-run' })),
  manualChecks: [
    'Physical iPhone keyboard visibility, media capture/playback and VoiceOver/larger text.',
    'Real iPhone notification delivery/taps and native calendar permission/create/update behavior.',
  ],
};
await mkdir(artifacts, { recursive: true });
await mkdir(temporaryBuildDirectory, { recursive: true });
await Promise.all(
  [
    ...report.steps.map(({ name }) => name + '.log'),
    'reference-success.png',
    'knowledge-success.png',
    'knowledge-work-success.png',
    'ai-settings-success.png',
    'ai-inbox-success.png',
    'owner-validation-success.png',
    'source-assistance-success.png',
    'voice-transcript-success.png',
    'knowledge-source-success.png',
    'maintenance-template-success.png',
    'browser-failure.png',
    'browser-failure.json',
  ].map((name) => rm(join(artifacts, name), { force: true })),
);
let server;
let currentLog;
async function writeReport() {
  await writeFile(
    join(artifacts, 'report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await writeFile(
    join(artifacts, 'report.md'),
    `# Acceptance: ${report.status}\n\n${report.steps.map((item) => `- ${item.name}: ${item.status}`).join('\n')}\n\n## Device checks still pending\n\n${report.manualChecks.map((item) => '- ' + item).join('\n')}\n`,
  );
}
await writeReport();
async function step(name, work) {
  const item = report.steps.find((item) => item.name === name);
  Object.assign(item, {
    status: 'running',
    startedAt: new Date().toISOString(),
  });
  currentLog = join(artifacts, name + '.log');
  await writeFile(currentLog, '');
  await writeReport();
  process.stdout.write(`\n[acceptance] ${name}\n`);
  const start = Date.now();
  const heartbeat = setInterval(
    () =>
      process.stdout.write(
        `[acceptance] ${name} still running (${Math.round((Date.now() - start) / 1000)}s)\n`,
      ),
    10000,
  );
  try {
    const output = await work();
    item.status = 'passed';
    if (typeof output === 'string') {
      process.stdout.write(
        output.trim().split(/\r?\n/).slice(-6).join('\n') + '\n',
      );
    }
  } catch (error) {
    item.status = 'failed';
    item.error = error.message;
    if (error.output) {
      process.stderr.write(
        error.output.split(/\r?\n/).slice(-35).join('\n') + '\n',
      );
    }
    throw error;
  } finally {
    clearInterval(heartbeat);
    item.durationMs = Date.now() - start;
    await writeReport();
  }
}
const execute = (file, args, options = {}) =>
  command(file, args, {
    ...options,
    onOutput: (chunk) => appendFileSync(currentLog, chunk),
  });
const node = (file, args = [], options = {}) =>
  execute(process.execPath, [file, ...args], { cwd: root, ...options });
const cli = (args, options = {}) => node(supabase, args, options);
try {
  if (process.argv.length > 2)
    throw Error('This local-only command takes no flags.');
  let browser;
  await step('preflight', async () => {
    if (!process.env.npm_execpath)
      throw Error('Run this through npm run test:acceptance.');
    validateLocalDatabaseConfig(
      await readFile(join(root, 'supabase', 'config.toml'), 'utf8'),
    );
    browser = findBrowser();
    await execute('docker', ['info', '--format', '{{.ServerVersion}}'], {
      timeout: 15000,
    }).catch(() => {
      throw Error(
        'Docker is not running. Start Docker Desktop and rerun npm run test:acceptance.',
      );
    });
  });
  await step('local-database', async () => {
    if (inspectDatabase()) await execute('docker', ['start', localContainer]);
    else await cli(['db', 'start'], { timeout: 600000 });
    if (!inspectDatabase())
      throw Error('The project database was not created.');
    return cli(['migration', 'up', '--local']);
  });
  const buildEnv = {
    ...process.env,
    // Expo/Metro put transform caches under os.tmpdir(); isolate them per test build.
    TMPDIR: temporaryBuildDirectory,
    TMP: temporaryBuildDirectory,
    TEMP: temporaryBuildDirectory,
    EXPO_NO_DOTENV: '1',
    EXPO_OFFLINE: '1',
    EXPO_PUBLIC_SUPABASE_URL: testApiUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: testPublicKey,
  };
  await step('web-build', () =>
    node(
      expo,
      [
        'export',
        '--platform',
        'web',
        '--clear',
        '--max-workers',
        '2',
        '--output-dir',
        join(artifacts, 'web'),
      ],
      { cwd: join(root, 'apps', 'mobile'), env: buildEnv, timeout: 300000 },
    ),
  );
  await step('fixture-configuration', async () => {
    const directory = join(artifacts, 'web', '_expo', 'static', 'js', 'web');
    const entries = (await readdir(directory)).filter((name) =>
      /^entry-.*\.js$/.test(name),
    );
    if (!entries.length) throw Error('Web entry bundle was not exported.');
    for (const entry of entries) {
      const source = await readFile(join(directory, entry), 'utf8');
      if (!source.includes(testApiUrl) || !source.includes(testPublicKey))
        throw Error(
          'The web build does not contain the isolated test backend configuration.',
        );
    }
  });
  await step('quality', () =>
    node(process.env.npm_execpath, ['run', 'check'], { timeout: 300000 }),
  );
  await step('database-tests', () => cli(['test', 'db']));
  await step('completion-concurrency', () =>
    node(join(root, 'scripts', 'check-completion-concurrency.mjs')),
  );
  await step('knowledge-concurrency', () =>
    node(join(root, 'scripts', 'check-knowledge-concurrency.mjs')),
  );
  await step('ai-concurrency', () =>
    node(join(root, 'scripts', 'check-ai-concurrency.mjs')),
  );
  await step('ios-bundle', () =>
    node(
      expo,
      [
        'export',
        '--platform',
        'ios',
        '--clear',
        '--max-workers',
        '2',
        '--output-dir',
        join(artifacts, 'ios'),
      ],
      { cwd: join(root, 'apps', 'mobile'), env: buildEnv, timeout: 300000 },
    ),
  );
  await step('browser-workflow', async () => {
    server = await serveExport(join(artifacts, 'web'));
    report.browser = await runBrowserChecks({
      browser,
      url: server.url,
      artifacts,
    });
  });
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  for (const item of report.steps)
    if (item.status === 'not-run') item.status = 'skipped';
  process.stderr.write('[acceptance] ' + error.message + '\n');
  process.exitCode = 1;
} finally {
  if (server)
    await server.close().catch((error) => {
      report.status = 'failed';
      report.cleanupError = error.message;
      process.exitCode = 1;
    });
  report.completedAt = new Date().toISOString();
  await writeReport();
  process.stdout.write(
    `\n[acceptance] ${report.status.toUpperCase()} — .expo/acceptance/report.md\n`,
  );
}
