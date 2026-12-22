import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import { calendarDates, calendarFile } from '../packages/domain/src/index.ts';
import { DeviceCalendarService } from '../apps/mobile/src/services/calendar.ts';
const owner = 'a1111111-1111-4111-8111-111111111111',
  id = 'a2222222-2222-4222-8222-222222222222';
const source = {
  kind: 'event',
  id,
  title: 'Track, day; prep',
  on: '2028-02-29',
  url: 'https://example.test/register',
  notes: 'Observation\nsecond line',
  venue: 'é'.repeat(65),
};
test('calendar export preserves all-day dates, stable identity, URL, escaped text and UTF-8 line folding', () => {
  assert.deepEqual(calendarDates(source).data, {
    start: '2028-02-29',
    end: '2028-03-01',
  });
  const result = calendarFile(source, '2026-12-21T12:34:56Z');
  assert.equal(result.ok, true);
  const unfolded = result.data.replace(/\r\n /g, '');
  assert.match(
    unfolded,
    /DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301/,
  );
  assert.match(unfolded, /DTSTAMP:20261221T123456Z/);
  assert.ok(unfolded.includes('SUMMARY:Track\\, day\\; prep'));
  assert.ok(unfolded.includes('Observation\\nsecond line'));
  assert.ok(unfolded.includes('URL:' + source.url));
  assert.ok(unfolded.includes('project-car-garage://events/' + id));
  for (const line of result.data.split('\r\n'))
    assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(
    unfolded.match(/UID:.*/)[0],
    calendarFile(
      { ...source, title: 'Changed date', on: '2028-03-03' },
      '2026-12-22T12:00:00Z',
    ).data.match(/UID:.*/)[0],
  );
  for (const bad of [
    { on: '2026-02-30' },
    { on: '2026-2-03' },
    { id: 'x\r\nBEGIN:VEVENT' },
    { kind: 'malicious' },
    { title: ' ' },
    { on: '9999-12-31' },
  ])
    assert.equal(
      calendarFile({ ...source, ...bad }, '2026-12-21T12:00:00Z').error.code,
      'VALIDATION',
    );
});
test('explicit calendar save stores an owner-specific link then updates the same entry', async () => {
  const links = new Map(),
    calls = [];
  const store = {
    get: async (owner, key) => links.get(owner + key) ?? null,
    set: async (owner, key, value) => {
      links.set(owner + key, value);
    },
    remove: async (owner, key) => {
      links.delete(owner + key);
    },
  };
  const service = new DeviceCalendarService(
    {
      save: async (value, existing) => {
        calls.push({ value, existing });
        return {
          status: existing ? 'updated' : 'saved',
          id: existing ?? 'calendar-native-id',
        };
      },
    },
    store,
  );
  assert.equal(calls.length, 0);
  assert.equal((await service.save(owner, source)).data.status, 'saved');
  assert.equal(
    (await service.save(owner, { ...source, on: '2028-03-02' })).data.status,
    'updated',
  );
  assert.equal(calls[1].existing, 'calendar-native-id');
  assert.equal(await service.link(id, source), null);
  await service.forget(owner, source);
  assert.equal(await service.link(owner, source), null);
});
test('denied, canceled, unconfirmed and missing calendar actions do not invent saved links', async () => {
  const writes = [],
    store = {
      get: async () => null,
      set: async (...args) => writes.push(args),
      remove: async () => {},
    };
  for (const [code, expected] of [
    ['DENIED', 'FORBIDDEN'],
    ['NOT_FOUND', 'NOT_FOUND'],
    ['missing-native-module', 'UNAVAILABLE'],
  ]) {
    const service = new DeviceCalendarService(
      {
        save: async () => {
          throw Object.assign(Error('native'), { code });
        },
      },
      store,
    );
    assert.equal((await service.save(owner, source)).error.code, expected);
  }
  for (const status of ['opened', 'canceled'])
    assert.equal(
      (
        await new DeviceCalendarService(
          { save: async () => ({ status }) },
          store,
        ).save(owner, source)
      ).data.status,
      status,
    );
  assert.equal(writes.length, 0);
  const service = new DeviceCalendarService(
    { save: async () => ({ status: 'saved', id: 'native-id' }) },
    {
      ...store,
      set: async () => {
        throw Error('storage');
      },
    },
  );
  assert.match(
    (await service.save(owner, source)).error.message,
    /may have saved/,
  );
});
