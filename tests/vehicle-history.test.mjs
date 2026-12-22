import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseHistoryService } from '../apps/mobile/src/services/history.ts';

const vehicleId = 'aa111111-1111-4111-8111-111111111111';
const recordId = 'ab111111-1111-4111-8111-111111111111';

test('history service passes vehicle scope and optional type filter', async () => {
  const calls = [];
  const entries = [
    {
      id: recordId,
      type: 'work',
      entityId: recordId,
      title: 'Brake session',
      occurredAt: '2026-10-13T12:00:00Z',
      occurredOn: null,
      details: null,
    },
  ];
  const service = new SupabaseHistoryService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: entries, error: null };
    },
  });
  assert.deepEqual((await service.listTimeline(vehicleId)).data, entries);
  await service.listTimeline(vehicleId, 'part');
  assert.deepEqual(calls, [
    {
      name: 'get_vehicle_history',
      input: { requested_vehicle_id: vehicleId, requested_type: null },
    },
    {
      name: 'get_vehicle_history',
      input: { requested_vehicle_id: vehicleId, requested_type: 'part' },
    },
  ]);
});

test('correction validates input before requesting a controlled update', async () => {
  const calls = [];
  const input = {
    workRecordId: recordId,
    title: ' Correct title ',
    notes: ' ',
    actualDurationMinutes: null,
    reason: ' Typo ',
  };
  const service = new SupabaseHistoryService({
    async rpc(name, args) {
      calls.push({ name, args });
      return {
        data: {
          record: { id: recordId, title: args.corrected_title },
          tasks: [],
          parts: [],
          notes: [],
          attachments: [],
        },
        error: null,
      };
    },
  });
  for (const invalid of [
    { title: ' ' },
    { reason: '' },
    { actualDurationMinutes: -1 },
    { actualDurationMinutes: 0.5 },
    { actualDurationMinutes: NaN },
    { notes: 'a'.repeat(10001) },
  ]) {
    assert.equal(
      (await service.correctRecord({ ...input, ...invalid })).ok,
      false,
    );
  }
  assert.equal(calls.length, 0);
  const result = await service.correctRecord(input);
  assert.equal(result.ok, true);
  assert.equal(result.data.record.title, 'Correct title');
  assert.deepEqual(calls[0], {
    name: 'correct_work_record',
    args: {
      requested_work_record_id: recordId,
      corrected_title: 'Correct title',
      corrected_notes: null,
      corrected_duration_minutes: null,
      correction_reason: 'Typo',
    },
  });
});

test('history service surfaces missing, forbidden, and invalid operations', async () => {
  for (const [code, expected] of [
    ['42501', 'FORBIDDEN'],
    ['P0002', 'NOT_FOUND'],
    ['23514', 'VALIDATION'],
    ['XX000', 'UNEXPECTED'],
  ]) {
    const service = new SupabaseHistoryService({
      async rpc() {
        return { data: null, error: { code } };
      },
    });
    assert.equal((await service.listTimeline(vehicleId)).error.code, expected);
    assert.equal(
      (
        await service.correctRecord({
          workRecordId: recordId,
          title: 'Title',
          notes: null,
          actualDurationMinutes: 0,
          reason: 'Correction',
        })
      ).error.code,
      expected,
    );
  }
});
