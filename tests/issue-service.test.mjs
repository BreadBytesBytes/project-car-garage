import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabaseIssueService } from '../apps/mobile/src/services/issues.ts';

const issueRow = {
  id: '61111111-1111-4111-8111-111111111111',
  vehicle_id: '6aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  source_inbox_item_id: '6bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  title: 'Passenger rear wheel making noise',
  description: 'Observed while driving.',
  severity: 'unassessed',
  status: 'needs_review',
  observed_date: '2026-10-08',
  observed_mileage: 150000,
  component_area: 'Rear suspension',
  source: 'inbox',
  monitoring_on: null,
  monitoring_mileage: null,
  created_at: '2026-10-08T22:00:00.000Z',
  updated_at: '2026-10-08T22:00:00.000Z',
  resolved_at: null,
};

const taskRow = {
  id: '62222222-2222-4222-8222-222222222222',
  vehicle_id: issueRow.vehicle_id,
  issue_id: issueRow.id,
  title: 'Inspect wheel bearing',
  description: null,
  type: 'other',
  status: 'backlog',
  priority: 'whenever',
  component_area: null,
  estimated_duration_bucket: null,
  target_date: null,
  event_id: null,
  created_at: issueRow.created_at,
  updated_at: issueRow.updated_at,
  completed_at: null,
};

test('IssueService validates and atomically creates from an Inbox capture', async () => {
  const calls = [];
  const service = new SupabaseIssueService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: issueRow, error: null };
    },
  });

  assert.equal(
    (await service.createIssue({ vehicleId: issueRow.vehicle_id, title: ' ' }))
      .ok,
    false,
  );
  assert.equal(
    (
      await service.createIssue({
        vehicleId: issueRow.vehicle_id,
        title: issueRow.title,
        observedMileage: -1,
      })
    ).ok,
    false,
  );
  assert.equal(
    (
      await service.createIssue({
        vehicleId: issueRow.vehicle_id,
        title: issueRow.title,
        observedDate: '2026-02-30',
      })
    ).ok,
    false,
  );
  const result = await service.createIssue({
    vehicleId: issueRow.vehicle_id,
    sourceInboxItemId: issueRow.source_inbox_item_id,
    title: ` ${issueRow.title} `,
    description: issueRow.description,
    observedDate: issueRow.observed_date,
    observedMileage: issueRow.observed_mileage,
    componentArea: issueRow.component_area,
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.status, 'needs_review');
  assert.equal(result.data.source, 'inbox');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'create_issue');
  assert.equal(
    calls[0].input.requested_inbox_item_id,
    issueRow.source_inbox_item_id,
  );
  assert.equal(calls[0].input.issue_title, issueRow.title);
});

test('IssueService maps source capture, notes, Tasks, attachments and history', async () => {
  const service = new SupabaseIssueService({
    async rpc(name) {
      assert.equal(name, 'get_issue_detail');
      return {
        error: null,
        data: {
          issue: issueRow,
          notes: [
            {
              id: '63333333-3333-4333-8333-333333333333',
              issue_id: issueRow.id,
              body: 'Louder during right turns.',
              created_at: issueRow.created_at,
            },
          ],
          history: [
            {
              id: '64444444-4444-4444-8444-444444444444',
              issue_id: issueRow.id,
              event_type: 'observed',
              status: 'needs_review',
              details: 'Issue observed.',
              occurred_at: issueRow.created_at,
            },
          ],
          tasks: [taskRow],
          source_inbox_item: {
            id: issueRow.source_inbox_item_id,
            garage_id: '65555555-5555-4555-8555-555555555555',
            vehicle_id: issueRow.vehicle_id,
            event_id: null,
            work_plan_id: null,
            raw_text: issueRow.title,
            attachment_ids: ['66666666-6666-4666-8666-666666666666'],
            saved_url: null,
            suggested_type: null,
            suggested_component_area: null,
            classification_confidence: null,
            classification_method: 'none',
            status: 'processed',
            processed_destination_type: 'issue',
            created_at: issueRow.created_at,
            updated_at: issueRow.updated_at,
            processed_at: issueRow.updated_at,
          },
          attachment_ids: ['66666666-6666-4666-8666-666666666666'],
        },
      };
    },
  });

  const result = await service.getIssueDetail(issueRow.id);
  assert.equal(result.ok, true);
  assert.equal(result.data.sourceCapture.rawText, issueRow.title);
  assert.equal(result.data.notes.length, 1);
  assert.equal(result.data.tasks[0].issueId, issueRow.id);
  assert.equal(result.data.history[0].eventType, 'observed');
  assert.equal(result.data.attachmentIds.length, 1);
});

test('IssueService exposes monitoring, notes, multiple Tasks and explicit closure', async () => {
  const calls = [];
  const service = new SupabaseIssueService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'add_issue_note') {
        return {
          data: {
            id: '63333333-3333-4333-8333-333333333333',
            issue_id: issueRow.id,
            body: input.note_body,
            created_at: issueRow.created_at,
          },
          error: null,
        };
      }
      if (name === 'create_task_from_issue') {
        return { data: { ...taskRow, title: input.task_title }, error: null };
      }
      return {
        data: {
          ...issueRow,
          status:
            name === 'set_issue_monitoring'
              ? 'monitoring'
              : name === 'resolve_issue'
                ? 'resolved'
                : 'dismissed',
        },
        error: null,
      };
    },
  });

  assert.equal((await service.setMonitoring(issueRow.id, {})).ok, false);
  assert.equal(
    (await service.setMonitoring(issueRow.id, { followUpMileage: 151000 })).ok,
    true,
  );
  assert.equal((await service.addNote(issueRow.id, 'Observed again')).ok, true);
  assert.equal(
    (
      await service.createTaskFromIssue(issueRow.id, {
        title: 'Inspect bearing',
      })
    ).ok,
    true,
  );
  assert.equal(
    (await service.createTaskFromIssue(issueRow.id, { title: 'Inspect tire' }))
      .ok,
    true,
  );
  assert.equal((await service.resolveIssue(issueRow.id)).ok, true);
  assert.equal((await service.dismissIssue(issueRow.id)).ok, true);
  assert.deepEqual(
    calls.map(({ name }) => name),
    [
      'set_issue_monitoring',
      'add_issue_note',
      'create_task_from_issue',
      'create_task_from_issue',
      'resolve_issue',
      'dismiss_issue',
    ],
  );
});
