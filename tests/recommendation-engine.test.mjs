import assert from 'node:assert/strict';
import test from 'node:test';

import {
  defaultRecommendationWeights,
  rankRelatedWork,
} from '../packages/recommendation-engine/src/index.ts';

const timestamp = '2026-10-12T12:00:00.000Z';

function task(id, title, priority = 'whenever') {
  return {
    id,
    vehicleId: '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    issueId: null,
    title,
    description: null,
    type: 'repair',
    status: 'backlog',
    priority,
    componentArea: null,
    estimatedDurationBucket: null,
    targetDate: null,
    eventId: null,
    eventBlockerConfirmed: false,
    toolsSupplies: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  };
}

function candidate(id, title, signals = {}) {
  return {
    id,
    task: task(id, title, signals.priority),
    sameAccessArea: false,
    maintenanceDue: false,
    ownedRelatedPart: false,
    knownTaskRelation: false,
    highSeverityIssue: false,
    upcomingEvent: false,
    feedbackAction: null,
    ...signals,
  };
}

test('related work scoring is deterministic, explainable and capped at three', () => {
  const result = rankRelatedWork([
    candidate('91111111-1111-4111-8111-111111111111', 'Same area', {
      sameAccessArea: true,
    }),
    candidate('92222222-2222-4222-8222-222222222222', 'Known urgent work', {
      knownTaskRelation: true,
      highSeverityIssue: true,
    }),
    candidate('93333333-3333-4333-8333-333333333333', 'Event work', {
      upcomingEvent: true,
      feedbackAction: 'deferred',
    }),
    candidate('94444444-4444-4444-8444-444444444444', 'Prepared maintenance', {
      maintenanceDue: true,
      ownedRelatedPart: true,
    }),
  ]);

  assert.deepEqual(
    result.map(({ task: value, score }) => [value.title, score]),
    [
      ['Prepared maintenance', 50],
      ['Known urgent work', 40],
      ['Same area', 30],
    ],
  );
  assert.deepEqual(result[0].reasons, [
    'Related maintenance is currently due.',
    'A related Part is already owned.',
  ]);
  assert.equal(result.length, 3);
});

test('rejected feedback suppresses the same context while deferred feedback remains ranked', () => {
  const result = rankRelatedWork([
    candidate('91111111-1111-4111-8111-111111111111', 'Rejected', {
      sameAccessArea: true,
      feedbackAction: 'rejected',
    }),
    candidate('92222222-2222-4222-8222-222222222222', 'Deferred', {
      sameAccessArea: true,
      feedbackAction: 'deferred',
    }),
  ]);

  assert.deepEqual(
    result.map(({ task: value }) => value.title),
    ['Deferred'],
  );
  assert.equal(result[0].score, 35);
  assert.match(result[0].reasons.at(-1), /previously deferred/);
});

test('weights are configurable and ties use priority then stable Task identity', () => {
  const weights = {
    ...defaultRecommendationWeights,
    sameAccessArea: 1,
    knownTaskRelation: 100,
  };
  const result = rankRelatedWork(
    [
      candidate('93333333-3333-4333-8333-333333333333', 'Whenever', {
        sameAccessArea: true,
      }),
      candidate('92222222-2222-4222-8222-222222222222', 'Urgent', {
        sameAccessArea: true,
        priority: 'urgent',
      }),
      candidate('91111111-1111-4111-8111-111111111111', 'Related', {
        knownTaskRelation: true,
      }),
    ],
    weights,
  );

  assert.deepEqual(
    result.map(({ task: value }) => value.title),
    ['Related', 'Urgent', 'Whenever'],
  );
});
