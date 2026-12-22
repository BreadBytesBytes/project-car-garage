import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateMaintenance,
  describeMaintenanceSchedule,
  groupMaintenanceStatusItems,
  isValidMaintenanceSchedule,
} from '../packages/domain/src/index.ts';

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const componentId = 'b1111111-1111-4111-8111-111111111111';
const now = '2026-10-14T12:00:00Z';
const context = {
  vehicleId,
  currentComponentIds: [componentId],
  now,
  mileage: { amount: 1100, unit: 'mi' },
  completedEvents: [],
};
function item(
  schedule,
  lastService = {
    completedAt: '2026-10-01T12:00:00Z',
    mileage: 1000,
    mileageUnit: 'mi',
  },
) {
  const snapshot = {
    version: 1,
    origin: 'user_custom',
    source: { label: 'Test schedule', url: null, version: '1' },
    sourceSchedule: schedule,
    schedule,
  };
  return {
    rule: {
      ...snapshot,
      id: 'rule',
      vehicleId,
      componentId: null,
      archivedAt: null,
    },
    instance: {
      ruleId: 'rule',
      ruleSnapshot: snapshot,
      lastService,
      status: 'pending',
      manualDue: false,
    },
  };
}
function assess(value, overrides = {}) {
  const result = evaluateMaintenance(value, { ...context, ...overrides });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data;
}
const mileageSchedule = {
  mode: 'interval',
  mileage: { amount: 100, unit: 'mi' },
};

test('mileage boundaries are current/upcoming/due/overdue with explicit warnings', () => {
  for (const [amount, expected] of [
    [1089, 'current'],
    [1090, 'upcoming'],
    [1100, 'due'],
    [1101, 'overdue'],
  ]) {
    assert.equal(
      assess(item(mileageSchedule), {
        mileage: { amount, unit: 'mi' },
        upcoming: { mileage: 10 },
      }).status,
      expected,
    );
  }
  assert.equal(
    assess(item(mileageSchedule), { mileage: { amount: 1099, unit: 'mi' } })
      .status,
    'current',
  );
});

test('unknown service history never becomes overdue from age or mileage', () => {
  const value = item(
    {
      ...mileageSchedule,
      elapsedTime: { amount: 1, unit: 'days' },
      eventCount: 1,
    },
    {
      completedAt: null,
      mileage: null,
      mileageUnit: null,
    },
  );
  assert.equal(
    assess(value, { mileage: { amount: 200000, unit: 'mi' } }).status,
    'unknown',
  );
  assert.deepEqual(
    assess(value).triggers.map(({ status }) => status),
    ['unknown', 'unknown', 'unknown'],
  );
});

test('combined triggers use whichever comes first without concealing unknown evidence', () => {
  const value = item({
    ...mileageSchedule,
    elapsedTime: { amount: 30, unit: 'days' },
  });
  assert.equal(assess(value).status, 'due');
  value.instance.lastService = {
    completedAt: null,
    mileage: 1000,
    mileageUnit: 'mi',
  };
  assert.equal(assess(value).status, 'due');
  assert.equal(
    assess(value, { mileage: { amount: 1010, unit: 'mi' } }).status,
    'unknown',
  );
  value.instance.lastService = {
    completedAt: '2026-09-14T12:00:00Z',
    mileage: null,
    mileageUnit: null,
  };
  assert.equal(assess(value).status, 'due');
});

test('elapsed-day boundaries are exact UTC durations', () => {
  const value = item({
    mode: 'interval',
    elapsedTime: { amount: 13, unit: 'days' },
  });
  for (const [at, expected] of [
    ['2026-10-13T12:00:00Z', 'upcoming'],
    ['2026-10-14T11:59:59Z', 'upcoming'],
    [now, 'due'],
    ['2026-10-14T12:00:01Z', 'overdue'],
  ])
    assert.equal(
      assess(value, { now: at, upcoming: { days: 1 } }).status,
      expected,
    );
  assert.equal(assess(value).triggers[0].dueAt, '2026-10-14T12:00:00.000Z');
});

test('calendar months clamp month end and retain leap day and UTC time', () => {
  for (const [start, months, expected] of [
    ['2024-01-31T23:45:00Z', 1, '2024-02-29T23:45:00.000Z'],
    ['2025-01-31T23:45:00Z', 1, '2025-02-28T23:45:00.000Z'],
    ['2024-02-29T23:45:00Z', 12, '2025-02-28T23:45:00.000Z'],
    ['2025-12-31T23:45:00Z', 2, '2026-02-28T23:45:00.000Z'],
  ]) {
    const value = item(
      { mode: 'interval', elapsedTime: { amount: months, unit: 'months' } },
      { completedAt: start, mileage: null, mileageUnit: null },
    );
    assert.equal(assess(value).triggers[0].dueAt, expected);
  }
});

test('mileage units convert in both directions without rounding away a due boundary', () => {
  const value = item(mileageSchedule);
  assert.equal(
    assess(value, { mileage: { amount: 1770, unit: 'km' } }).status,
    'current',
  );
  assert.equal(
    assess(value, { mileage: { amount: 1771, unit: 'km' } }).status,
    'overdue',
  );
  value.instance.lastService = {
    completedAt: null,
    mileage: 1609344,
    mileageUnit: 'km',
  };
  assert.equal(
    assess(value, { mileage: { amount: 1000100, unit: 'mi' } }).status,
    'due',
  );
  const km = item(
    { mode: 'interval', mileage: { amount: 100, unit: 'km' } },
    { completedAt: null, mileage: 1000, mileageUnit: 'km' },
  );
  assert.equal(assess(km).status, 'overdue');
});

test('missing and regressing current mileage remain unknown', () => {
  assert.equal(
    assess(item(mileageSchedule), { mileage: null }).status,
    'unknown',
  );
  assert.equal(
    assess(item(mileageSchedule), { mileage: { amount: 999, unit: 'mi' } })
      .status,
    'unknown',
  );
});

test('event counts use distinct actual completed records after service for this Vehicle', () => {
  const value = item({ mode: 'interval', eventCount: 2 });
  const event = (id, completedAt, idOfVehicle = vehicleId) => ({
    id,
    vehicleId: idOfVehicle,
    completedAt,
  });
  const ignored = [
    event('old', '2026-09-30T12:00:00Z'),
    event('same-time', '2026-10-01T12:00:00Z'),
    event('other', '2026-10-02T12:00:00Z', 'other-vehicle'),
    event('future', '2026-10-15T12:00:00Z'),
  ];
  const first = event('one', '2026-10-02T12:00:00Z');
  assert.equal(assess(value, { completedEvents: ignored }).status, 'current');
  assert.equal(
    assess(value, {
      completedEvents: [...ignored, first, first],
      upcoming: { events: 1 },
    }).status,
    'upcoming',
  );
  assert.equal(
    assess(value, { completedEvents: [first, event('two', now)] }).status,
    'due',
  );
  assert.equal(
    assess(value, {
      completedEvents: [first, event('two', now), event('three', now)],
    }).status,
    'overdue',
  );
  assert.equal(assess(value, { completedEvents: null }).status, 'unknown');
});

test('manual rules require explicit attention and have no inferred overdue date', () => {
  const value = item({ mode: 'manual' });
  assert.equal(assess(value).status, 'current');
  value.instance.lastService.completedAt = null;
  assert.equal(assess(value).status, 'current');
  value.instance.lastService.mileage = null;
  value.instance.lastService.mileageUnit = null;
  assert.equal(assess(value).status, 'unknown');
  value.instance.manualDue = true;
  assert.equal(assess(value).status, 'due');
});

test('explicit attention survives unknown or not-yet-due interval history', () => {
  const value = item({
    mode: 'interval',
    elapsedTime: { amount: 30, unit: 'days' },
  });
  value.instance.manualDue = true;
  assert.equal(assess(value).status, 'due');
  value.instance.lastService.completedAt = null;
  assert.equal(assess(value).status, 'due');
  value.instance.manualDue = false;
  assert.equal(assess(value).status, 'unknown');
});

test('inspection observations add attention without completing or resetting maintenance', () => {
  const value = item(
    { mode: 'manual' },
    { completedAt: null, mileage: null, mileageUnit: null },
  );
  value.latestInspection = { outcome: 'needs_attention' };
  assert.equal(assess(value).status, 'due');
  value.latestInspection.outcome = 'good';
  assert.equal(assess(value).status, 'unknown');
  value.latestInspection.outcome = 'monitor';
  assert.equal(assess(value).status, 'unknown');
  value.instance.manualDue = true;
  assert.equal(assess(value).status, 'due');
});

test('maintenance presentation separates unknown and overdue and puts confirmed due work first', () => {
  const statuses = ['current', 'unknown', 'upcoming', 'due', 'overdue'];
  const groups = groupMaintenanceStatusItems(
    statuses.map((status) => ({ assessment: { status } })),
  );
  assert.deepEqual(
    groups.map((group) => group.label),
    ['Overdue', 'Due', 'Upcoming', 'Current', 'Unknown history'],
  );
});

test('schedule labels expose confirmed intervals and combined timing in plain language', () => {
  assert.equal(
    describeMaintenanceSchedule({ mode: 'manual' }),
    'Manual service or inspection',
  );
  assert.equal(
    describeMaintenanceSchedule({
      mode: 'interval',
      mileage: { amount: 100, unit: 'km' },
      elapsedTime: { amount: 3, unit: 'months' },
      eventCount: 2,
    }),
    'Every 100 km or Every 3 months or Every 2 completed motorsport Events',
  );
});

test('component replacement and archived rules stop applicability without losing history', () => {
  const value = item(mileageSchedule);
  value.rule.componentId = componentId;
  assert.equal(assess(value).status, 'due');
  assert.equal(
    assess(value, { currentComponentIds: [] }).status,
    'not_applicable',
  );
  value.rule.archivedAt = now;
  assert.equal(assess(value).status, 'not_applicable');
});

test('historical instances calculate their retained schedule, independent of current rule changes', () => {
  const value = item(mileageSchedule);
  value.rule.schedule = {
    mode: 'interval',
    mileage: { amount: 500, unit: 'mi' },
  };
  value.rule.version = 2;
  assert.equal(assess(value).status, 'due');
  for (const status of ['completed', 'canceled']) {
    value.instance.status = status;
    assert.deepEqual(assess(value), {
      status,
      triggers: [],
      reasons: [status === 'completed' ? 'Completed.' : 'Canceled.'],
    });
  }
});

test('calculation validates dates, counts, units, and identity rather than guessing', () => {
  for (const overrides of [
    { now: '2026-02-30T12:00:00Z' },
    { now: '2026-10-14T12:00:00-04:00' },
    { vehicleId: 'other' },
    { mileage: { amount: NaN, unit: 'mi' } },
    { upcoming: { days: -1 } },
    { completedEvents: [{ id: 'bad', completedAt: 'bad' }] },
  ])
    assert.equal(
      evaluateMaintenance(item(mileageSchedule), { ...context, ...overrides })
        .error.code,
      'VALIDATION',
    );
  const value = item(mileageSchedule);
  value.instance.lastService.completedAt = '2026-10-15T12:00:00Z';
  assert.equal(evaluateMaintenance(value, context).error.code, 'VALIDATION');
});

test('schedules reject empty, mixed manual, nonpositive, fractional and unsupported triggers', () => {
  for (const schedule of [
    null,
    [],
    {},
    { mode: 'interval' },
    { mode: 'manual', eventCount: 1 },
    { mode: 'interval', eventCount: 0 },
    { mode: 'interval', eventCount: 1.5 },
    { mode: 'interval', eventCount: NaN },
    { mode: 'interval', eventCount: 2147483648 },
    { mode: 'interval', mileage: { amount: 100, unit: 'hours' } },
    {
      mode: 'interval',
      mileage: { amount: 100, unit: { toString: () => 'mi' } },
    },
    { mode: 'interval', mileage: { amount: 100, unit: 'mi', wear: 2 } },
    { mode: 'interval', elapsedTime: { amount: 120001, unit: 'months' } },
    { mode: 'interval', wearPoints: 10 },
  ])
    assert.equal(
      isValidMaintenanceSchedule(schedule),
      false,
      JSON.stringify(schedule),
    );
  for (const schedule of [
    mileageSchedule,
    { mode: 'manual' },
    { mode: 'interval', eventCount: 1 },
    {
      ...mileageSchedule,
      elapsedTime: { amount: 12, unit: 'months' },
      eventCount: 3,
    },
  ])
    assert.equal(isValidMaintenanceSchedule(schedule), true);
});
