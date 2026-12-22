import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Work Record persistence stays separate from transactional completion', async () => {
  const [migration, orderingFix, securityFix] = await Promise.all([
    readFile(
      new URL(
        'supabase/migrations/20261013140000_add_work_record_persistence.sql',
        root,
      ),
      'utf8',
    ),
    readFile(
      new URL(
        'supabase/migrations/20261013141000_fix_part_lifecycle_event_ordering.sql',
        root,
      ),
      'utf8',
    ),
    readFile(
      new URL(
        'supabase/migrations/20261013142000_secure_history_ownership_and_delete.sql',
        root,
      ),
      'utf8',
    ),
  ]);

  for (const table of [
    'work_records',
    'work_record_tasks',
    'work_record_parts',
    'notes',
    'vehicle_part_lifecycle_events',
  ]) {
    assert.match(migration, new RegExp(`create table public\\.${table}`));
    assert.match(
      migration,
      new RegExp(`alter table public\\.${table} enable row level security`),
    );
  }
  assert.match(migration, /create function public\.link_attachment_to_entity/);
  assert.match(migration, /create function public\.create_entity_note/);
  assert.match(migration, /create trigger vehicle_parts_record_lifecycle/);
  assert.doesNotMatch(migration, /complete_work_plan/i);
  assert.match(orderingFix, /clock_timestamp\(\)/);
  assert.match(securityFix, /not coalesce\(entity_found, false\)/);
  assert.match(securityFix, /delete from public\.work_records/);
});

test('generic history contracts preserve private media and optional transcripts', async () => {
  const [attachment, history] = await Promise.all([
    readFile(new URL('packages/domain/src/attachment.ts', root), 'utf8'),
    readFile(new URL('packages/domain/src/history.ts', root), 'utf8'),
  ]);

  assert.match(attachment, /'document'/);
  assert.match(attachment, /'receipt'/);
  assert.match(attachment, /entityType: HistoryEntityType/);
  assert.match(history, /transcript: string \| null/);
  assert.match(history, /transcriptionStatus/);
  assert.match(history, /WorkRecordDetail/);
});
