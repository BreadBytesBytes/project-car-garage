import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Quick Add captures Garage text through the local-first queue', async () => {
  const screen = await readFile(
    new URL('apps/mobile/src/app/quick-add.tsx', root),
    'utf8',
  );
  const tabs = await readFile(
    new URL('apps/mobile/src/app/(tabs)/_layout.tsx', root),
    'utf8',
  );

  assert.match(tabs, /router\.push\('\/quick-add'\)/);
  assert.match(screen, /Garage-wide capture/);
  assert.match(screen, /saveInboxCapture/);
  assert.match(screen, /pendingInboxCaptureStore/);
  assert.match(screen, /router\.back\(\)/);
  assert.match(screen, /Saved to Inbox\./);
  assert.match(screen, /Saved on this device\. Sync pending\./);
  assert.match(screen, /accessibilityLiveRegion="polite"/);
  assert.match(screen, /setTimeout\(resolve, 1000\)/);
});

test('Vehicle Overview passes Vehicle context into Quick Add', async () => {
  const overview = await readFile(
    new URL('apps/mobile/src/app/vehicles/[vehicleId]/index.tsx', root),
    'utf8',
  );
  const screen = await readFile(
    new URL('apps/mobile/src/app/quick-add.tsx', root),
    'utf8',
  );

  assert.match(overview, /Quick Add for this vehicle/);
  assert.match(overview, /pathname: '\/quick-add'/);
  assert.match(overview, /params: \{ vehicleId \}/);
  assert.match(screen, /vehicleId: vehicleId as Uuid/);
  assert.match(screen, /Current vehicle/);
  assert.match(screen, /eventId: eventId as Uuid/);
  assert.match(screen, /workPlanId: workPlanId as Uuid/);
});

test('Quick Add validates and saves private reference URLs that Inbox reopens', async () => {
  const [screen, inbox] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/quick-add.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/inbox.tsx', root), 'utf8'),
  ]);

  assert.match(screen, /Quick Add reference URL/);
  assert.match(screen, /if \(url && !isHttpUrl\(url\)\)/);
  assert.match(screen, /savedUrl: url \|\| undefined/);
  assert.match(screen, /Saved links stay private/);
  assert.match(inbox, /Linking\.openURL\(url\)/);
  assert.match(inbox, /Open Inbox saved link/);
});

test('web config supports the SQLite queue', async () => {
  const metroConfig = await readFile(
    new URL('apps/mobile/metro.config.js', root),
    'utf8',
  );
  const appConfig = JSON.parse(
    await readFile(new URL('apps/mobile/app.json', root), 'utf8'),
  );

  assert.match(metroConfig, /assetExts\.push\('wasm'\)/);
  assert.match(metroConfig, /Cross-Origin-Embedder-Policy/);
  assert.match(metroConfig, /Cross-Origin-Opener-Policy/);
  assert.deepEqual(appConfig.expo.plugins[0][1].headers, {
    'Cross-Origin-Embedder-Policy': 'credentialless',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
});
