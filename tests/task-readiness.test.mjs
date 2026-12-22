import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateTaskReadiness } from '../packages/domain/src/index.ts';

test('readiness is deterministic across blockers and Task dependencies', () => {
  assert.deepEqual(
    evaluateTaskReadiness({
      activeBlockers: [{ type: 'tool', details: 'Need a spring compressor' }],
      dependencies: [{ title: 'Inspect strut mount', status: 'completed' }],
      requiredParts: [],
    }),
    { status: 'blocked', reasons: ['Need a spring compressor'] },
  );

  assert.deepEqual(
    evaluateTaskReadiness({
      activeBlockers: [],
      dependencies: [{ title: 'Inspect strut mount', status: 'in_progress' }],
      requiredParts: [],
    }),
    {
      status: 'blocked',
      reasons: ['Waiting for Task: Inspect strut mount.'],
    },
  );
});

test('an Ordered required Part blocks while Owned and Installed Parts are ready', () => {
  const base = { activeBlockers: [], dependencies: [] };

  assert.equal(
    evaluateTaskReadiness({
      ...base,
      requiredParts: [{ name: 'Wheel studs', state: 'ordered' }],
    }).status,
    'blocked',
  );
  assert.deepEqual(
    evaluateTaskReadiness({
      ...base,
      requiredParts: [
        { name: 'Wheel studs', state: 'owned' },
        { name: 'Lug nuts', state: 'installed' },
      ],
    }),
    { status: 'ready', reasons: [] },
  );
});

test('unknown required Part state never invents readiness', () => {
  const result = evaluateTaskReadiness({
    activeBlockers: [],
    dependencies: [],
    requiredParts: [{ name: 'Required Part', state: 'unknown' }],
  });

  assert.equal(result.status, 'blocked');
  assert.match(result.reasons[0], /unknown/);
});
