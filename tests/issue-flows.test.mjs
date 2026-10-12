import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Inbox Issue classification opens observation review instead of asserting a diagnosis', async () => {
  const [inbox, form] = await Promise.all([
    readFile(new URL('apps/mobile/src/app/inbox.tsx', root), 'utf8'),
    readFile(new URL('apps/mobile/src/app/issues/new.tsx', root), 'utf8'),
  ]);

  assert.match(inbox, /pathname: '\/issues\/new'/);
  assert.match(inbox, /inboxItemId: item\.id/);
  assert.match(form, /Do not assume a diagnosis or cause/);
  assert.match(form, /sourceInboxItemId/);
  assert.match(
    form,
    /The original capture and attachments will remain preserved/,
  );
});

test('Issue detail offers monitoring, notes, multiple Tasks and explicit closure', async () => {
  const detail = await readFile(
    new URL('apps/mobile/src/app/issues/[issueId].tsx', root),
    'utf8',
  );
  const work = await readFile(
    new URL('apps/mobile/src/app/(tabs)/work.tsx', root),
    'utf8',
  );

  assert.match(work, /listIssues\(\)/);
  assert.match(work, /pathname: '\/issues\/\[issueId\]'/);
  assert.match(detail, /setMonitoring/);
  assert.match(detail, /addNote/);
  assert.match(detail, /createTaskFromIssue/);
  assert.match(
    detail,
    /Completing a linked Task never resolves this Issue automatically/,
  );
  assert.match(detail, /Lifecycle history/);
  assert.match(detail, /resolveIssue/);
  assert.match(detail, /dismissIssue/);
});

test('Issue database writes are controlled and owner scoped', async () => {
  const migration = await readFile(
    new URL('supabase/migrations/20261008240000_add_issue_domain.sql', root),
    'utf8',
  );

  assert.match(
    migration,
    /alter table public\.issues enable row level security/,
  );
  assert.match(migration, /Owners can read issues/);
  assert.match(migration, /private\.assert_issue_owner/);
  assert.match(migration, /create function public\.create_issue/);
  assert.match(migration, /processed_destination_type = 'issue'/);
  assert.match(migration, /create function public\.create_task_from_issue/);
  assert.doesNotMatch(
    migration,
    /grant (insert|update|delete) on table public\.issues/i,
  );
});
