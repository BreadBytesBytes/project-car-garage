import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, realpath, rm, stat } from 'node:fs/promises';
import {
  delimiter,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';

export const localContainer = 'supabase_db_project-car-garage';
export function within(root, path) {
  const rel = relative(resolve(root), resolve(path));
  return (
    rel === '' ||
    (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
  );
}
export function findBrowser(env = process.env) {
  const candidates = env.GARAGE_TEST_BROWSER
    ? [env.GARAGE_TEST_BROWSER]
    : [
        ...[env['ProgramFiles(x86)'], env.ProgramFiles]
          .filter(Boolean)
          .flatMap((root) => [
            join(root, 'Microsoft/Edge/Application/msedge.exe'),
            join(root, 'Google/Chrome/Application/chrome.exe'),
          ]),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ...(env.PATH ?? '')
          .split(delimiter)
          .flatMap((root) =>
            [
              'google-chrome',
              'google-chrome-stable',
              'chromium',
              'chromium-browser',
              'msedge',
            ].map((name) => join(root, name)),
          ),
      ];
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return resolve(candidate);
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw Error(
    'Chrome or Edge was not found. Install one, or set GARAGE_TEST_BROWSER to its executable path.',
  );
}
export async function serveExport(directory) {
  const root = await realpath(directory);
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
  };
  const server = createServer(async (req, res) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
      const file = resolve(root, '.' + path);
      if (!within(root, file) || path.includes('\\')) {
        res.writeHead(403);
        res.end();
        return;
      }
      let target = file;
      if (!existsSync(target) || !(await stat(target)).isFile()) {
        if (extname(path)) {
          res.writeHead(404);
          res.end();
          return;
        }
        target = join(root, 'index.html');
      }
      if (!within(root, await realpath(target))) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.setHeader(
        'Content-Type',
        mime[extname(target)] ?? 'application/octet-stream',
      );
      res.end(req.method === 'HEAD' ? undefined : await readFile(target));
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
    },
  };
}
export async function removeOwnedProfile(artifactRoot, profile) {
  if (
    !within(artifactRoot, profile) ||
    resolve(artifactRoot) === resolve(profile)
  )
    throw Error(
      'Refusing to remove a profile outside the acceptance artifacts.',
    );
  if (!existsSync(profile)) return;
  if (!within(await realpath(artifactRoot), await realpath(profile)))
    throw Error('Browser profile resolves outside the acceptance artifacts.');
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200,
  });
}
export function command(
  executable,
  args,
  { cwd, env, timeout = 180000, onOutput = () => {} } = {},
) {
  return new Promise((done, fail) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const receive = (chunk) => {
      output += chunk;
      onOutput(chunk);
    };
    child.stdout.on('data', receive);
    child.stderr.on('data', receive);
    const timer = setTimeout(() => {
      child.kill();
      fail(
        Object.assign(Error('Command timed out: ' + args.join(' ')), {
          output,
        }),
      );
    }, timeout);
    child.once('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) done(output);
      else
        fail(
          Object.assign(
            Error('Command failed (' + code + '): ' + args.join(' ')),
            { output },
          ),
        );
    });
  });
}
export function validateLocalDatabaseConfig(config) {
  const project = config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
  const db = config.match(/^\[db\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/m)?.[1];
  const port = db?.match(/^port\s*=\s*(\d+)/m)?.[1];
  if (project !== 'project-car-garage' || port !== '54322')
    throw Error(
      'Acceptance tests require project-car-garage and local database port 54322.',
    );
}
export function inspectDatabase() {
  const result = spawnSync(
    'docker',
    [
      'inspect',
      '--format',
      '{{json .HostConfig.PortBindings}}',
      localContainer,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 },
  );
  if (result.status !== 0) return null;
  const ports = JSON.parse(result.stdout);
  if (!ports['5432/tcp']?.some((binding) => binding.HostPort === '54322'))
    throw Error(
      'The project database is not bound to the expected local port; refusing to test another database.',
    );
  return true;
}
