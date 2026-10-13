import assert from 'node:assert/strict';
import test from 'node:test';

import { SupabaseAttachmentService } from '../apps/mobile/src/services/attachments.ts';
import { SupabaseHistoryService } from '../apps/mobile/src/services/history.ts';

const ownerId = 'a1111111-1111-4111-8111-111111111111';
const vehicleId = 'aa111111-1111-4111-8111-111111111111';
const recordId = 'ab111111-1111-4111-8111-111111111111';
const taskId = 'ac111111-1111-4111-8111-111111111111';
const partId = 'ad111111-1111-4111-8111-111111111111';
const noteId = 'ae111111-1111-4111-8111-111111111111';
const attachmentId = 'af111111-1111-4111-8111-111111111111';
const timestamp = '2026-10-13T12:00:00.000Z';

const recordRow = {
  id: recordId,
  vehicle_id: vehicleId,
  work_plan_id: null,
  title: 'Wheel session',
  completed_at: timestamp,
  mileage: 80000,
  notes: 'Completed safely.',
  actual_duration_minutes: 90,
  created_at: timestamp,
};

const noteRow = {
  id: noteId,
  owner_id: ownerId,
  vehicle_id: vehicleId,
  entity_type: 'work_record',
  entity_id: recordId,
  body: 'Recheck after 50 miles.',
  audio_attachment_id: attachmentId,
  transcript: null,
  transcription_status: 'not_requested',
  created_at: timestamp,
  updated_at: timestamp,
};

const attachmentRow = {
  id: attachmentId,
  owner_id: ownerId,
  inbox_item_id: null,
  issue_id: null,
  vehicle_id: vehicleId,
  entity_type: 'work_record',
  entity_id: recordId,
  attachment_type: 'audio',
  storage_path: `${ownerId}/${attachmentId}/note.m4a`,
  mime_type: 'audio/mp4',
  size_bytes: 512,
  created_at: timestamp,
};

test('HistoryService maps Work Record details and generic notes', async () => {
  const calls = [];
  const service = new SupabaseHistoryService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'get_work_records')
        return { data: [recordRow], error: null };
      if (name === 'get_work_record_detail') {
        return {
          data: {
            record: recordRow,
            tasks: [
              {
                work_record_id: recordId,
                task_id: taskId,
                task_title: 'Replace wheel studs',
              },
            ],
            parts: [
              {
                work_record_id: recordId,
                vehicle_part_id: partId,
                part_name: 'Extended wheel studs',
                action: 'installed',
                occurred_on: '2026-10-13',
                mileage: 80000,
              },
            ],
            notes: [noteRow],
            attachments: [attachmentRow],
          },
          error: null,
        };
      }
      if (name === 'get_entity_notes') return { data: [noteRow], error: null };
      return { data: noteRow, error: null };
    },
  });

  const records = await service.listRecords(vehicleId);
  const detail = await service.getRecord(recordId);
  const notes = await service.listNotes('work_record', recordId);
  const invalid = await service.createNote({
    entityType: 'work_record',
    entityId: recordId,
  });
  const created = await service.createNote({
    entityType: 'work_record',
    entityId: recordId,
    body: ' Recheck after 50 miles. ',
    audioAttachmentId: attachmentId,
  });

  assert.equal(records.ok, true);
  assert.equal(records.data[0].actualDurationMinutes, 90);
  assert.equal(detail.ok, true);
  assert.equal(detail.data.tasks[0].taskTitle, 'Replace wheel studs');
  assert.equal(detail.data.parts[0].partName, 'Extended wheel studs');
  assert.equal(detail.data.attachments[0].entityType, 'work_record');
  assert.equal(notes.ok, true);
  assert.equal(notes.data[0].audioAttachmentId, attachmentId);
  assert.equal(invalid.ok, false);
  assert.equal(created.ok, true);
  assert.equal(calls.at(-1).input.note_body, 'Recheck after 50 miles.');
});

test('AttachmentService relinks owned media through the controlled operation', async () => {
  const calls = [];
  const service = new SupabaseAttachmentService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: attachmentRow, error: null };
    },
  });

  const result = await service.linkToEntity(
    attachmentId,
    'work_record',
    recordId,
  );

  assert.equal(result.ok, true);
  assert.equal(result.data.entityId, recordId);
  assert.deepEqual(calls[0], {
    name: 'link_attachment_to_entity',
    input: {
      requested_attachment_id: attachmentId,
      requested_entity_type: 'work_record',
      requested_entity_id: recordId,
    },
  });
});
