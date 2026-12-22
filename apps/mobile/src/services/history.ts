import {
  serviceFailure,
  serviceSuccess,
  type CreateEntityNoteInput,
  type CorrectWorkRecordInput,
  type EntityNote,
  type HistoryEntityType,
  type HistoryService,
  type ServiceResult,
  type UtcTimestamp,
  type Uuid,
  type WorkRecord,
  type WorkRecordDetail,
  type WorkRecordPart,
  type WorkRecordTask,
  type VehicleHistoryEntry,
  type VehicleHistoryType,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

import { mapAttachment, type AttachmentRow } from './attachments.ts';

type WorkRecordRow = {
  id: string;
  vehicle_id: string;
  work_plan_id: string | null;
  title: string;
  completed_at: string;
  mileage: number | null;
  notes: string | null;
  actual_duration_minutes: number | null;
  created_at: string;
};

type WorkRecordTaskRow = {
  knowledge_sources?: WorkRecordTask['knowledgeSources'];
  work_record_id: string;
  task_id: string;
  task_title: string;
};

type WorkRecordPartRow = {
  work_record_id: string;
  vehicle_part_id: string;
  part_name: string;
  action: WorkRecordPart['action'];
  occurred_on: string;
  mileage: number | null;
};

type EntityNoteRow = {
  id: string;
  owner_id: string;
  vehicle_id: string | null;
  entity_type: HistoryEntityType;
  entity_id: string;
  body: string | null;
  audio_attachment_id: string | null;
  transcript: string | null;
  transcription_status: EntityNote['transcriptionStatus'];
  created_at: string;
  updated_at: string;
};

export type WorkRecordDetailRow = {
  maintenance?: WorkRecordDetail['maintenance'];
  record: WorkRecordRow;
  tasks: WorkRecordTaskRow[];
  parts: WorkRecordPartRow[];
  notes: EntityNoteRow[];
  attachments: AttachmentRow[];
};

export function mapRecord(row: WorkRecordRow): WorkRecord {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    workPlanId: row.work_plan_id as Uuid | null,
    title: row.title,
    completedAt: row.completed_at as UtcTimestamp,
    mileage: row.mileage,
    notes: row.notes,
    actualDurationMinutes: row.actual_duration_minutes,
    createdAt: row.created_at as UtcTimestamp,
  };
}

function mapTask(row: WorkRecordTaskRow): WorkRecordTask {
  return {
    workRecordId: row.work_record_id as Uuid,
    taskId: row.task_id as Uuid,
    taskTitle: row.task_title,
    knowledgeSources: row.knowledge_sources ?? [],
  };
}

function mapPart(row: WorkRecordPartRow): WorkRecordPart {
  return {
    workRecordId: row.work_record_id as Uuid,
    vehiclePartId: row.vehicle_part_id as Uuid,
    partName: row.part_name,
    action: row.action,
    occurredOn: row.occurred_on,
    mileage: row.mileage,
  };
}

function mapNote(row: EntityNoteRow): EntityNote {
  return {
    id: row.id as Uuid,
    ownerId: row.owner_id as Uuid,
    vehicleId: row.vehicle_id as Uuid | null,
    entityType: row.entity_type,
    entityId: row.entity_id as Uuid,
    body: row.body,
    audioAttachmentId: row.audio_attachment_id as Uuid | null,
    transcript: row.transcript,
    transcriptionStatus: row.transcription_status,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

export function mapWorkRecordDetail(row: WorkRecordDetailRow) {
  return {
    maintenance: row.maintenance ?? null,
    record: mapRecord(row.record),
    tasks: row.tasks.map(mapTask),
    parts: row.parts.map(mapPart),
    notes: row.notes.map(mapNote),
    attachments: row.attachments.map(mapAttachment),
  };
}

function failure(error: { code?: string } | null): ServiceResult<never> {
  if (error?.code === '42501') {
    return serviceFailure('FORBIDDEN', 'You cannot access this history item.');
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'History item not found.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the history details.');
  }
  return serviceFailure('UNEXPECTED', 'The history operation failed.');
}

export class SupabaseHistoryService implements HistoryService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async listTimeline(vehicleId: Uuid, type?: VehicleHistoryType) {
    const { data, error } = await this.client.rpc('get_vehicle_history', {
      requested_vehicle_id: vehicleId,
      requested_type: type ?? null,
    });
    return error
      ? failure(error)
      : serviceSuccess(data as VehicleHistoryEntry[]);
  }

  async correctRecord(input: CorrectWorkRecordInput) {
    if (
      !input.title.trim() ||
      input.title.trim().length > 200 ||
      !input.reason.trim() ||
      input.reason.trim().length > 1000 ||
      (input.notes !== null && input.notes.trim().length > 10000) ||
      (input.actualDurationMinutes !== null &&
        (!Number.isSafeInteger(input.actualDurationMinutes) ||
          input.actualDurationMinutes < 0))
    ) {
      return serviceFailure(
        'VALIDATION',
        'Enter a title, correction reason, and valid duration.',
      );
    }
    const { data, error } = await this.client.rpc('correct_work_record', {
      requested_work_record_id: input.workRecordId,
      corrected_title: input.title.trim(),
      corrected_notes: input.notes?.trim() || null,
      corrected_duration_minutes: input.actualDurationMinutes,
      correction_reason: input.reason.trim(),
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapWorkRecordDetail(data as WorkRecordDetailRow));
  }

  async listRecords(vehicleId?: Uuid) {
    const { data, error } = await this.client.rpc('get_work_records', {
      requested_vehicle_id: vehicleId ?? null,
    });
    return error
      ? failure(error)
      : serviceSuccess((data as WorkRecordRow[]).map(mapRecord));
  }

  async getRecord(workRecordId: Uuid) {
    const { data, error } = await this.client.rpc('get_work_record_detail', {
      requested_work_record_id: workRecordId,
    });
    if (error || !data) return failure(error);
    return serviceSuccess(mapWorkRecordDetail(data as WorkRecordDetailRow));
  }

  async listNotes(entityType: HistoryEntityType, entityId: Uuid) {
    const { data, error } = await this.client.rpc('get_entity_notes', {
      requested_entity_type: entityType,
      requested_entity_id: entityId,
    });
    return error
      ? failure(error)
      : serviceSuccess((data as EntityNoteRow[]).map(mapNote));
  }

  async createNote(input: CreateEntityNoteInput) {
    if (!input.body?.trim() && !input.audioAttachmentId) {
      return serviceFailure(
        'VALIDATION',
        'Add note text or an audio attachment.',
        'body',
      );
    }
    const { data, error } = await this.client.rpc('create_entity_note', {
      requested_entity_type: input.entityType,
      requested_entity_id: input.entityId,
      note_body: input.body?.trim() || null,
      requested_audio_attachment_id: input.audioAttachmentId ?? null,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapNote(data as EntityNoteRow));
  }
}
