import type {
  EntityTimestamps,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';
import type { Attachment } from './attachment';

export type HistoryEntityType =
  | 'inbox_item'
  | 'issue'
  | 'task'
  | 'work_plan'
  | 'work_record'
  | 'vehicle'
  | 'vehicle_part';

export type WorkRecord = Readonly<{
  id: Uuid;
  vehicleId: Uuid;
  workPlanId: Uuid | null;
  title: string;
  completedAt: UtcTimestamp;
  mileage: number | null;
  notes: string | null;
  actualDurationMinutes: number | null;
  createdAt: UtcTimestamp;
}>;

export type WorkRecordTask = Readonly<{
  workRecordId: Uuid;
  taskId: Uuid;
  taskTitle: string;
}>;

export type WorkRecordPart = Readonly<{
  workRecordId: Uuid;
  vehiclePartId: Uuid;
  partName: string;
  action: 'installed' | 'removed';
  occurredOn: string;
  mileage: number | null;
}>;

export type EntityNote = Readonly<
  EntityTimestamps & {
    id: Uuid;
    ownerId: Uuid;
    vehicleId: Uuid | null;
    entityType: HistoryEntityType;
    entityId: Uuid;
    body: string | null;
    audioAttachmentId: Uuid | null;
    transcript: string | null;
    transcriptionStatus: 'not_requested' | 'pending' | 'completed' | 'failed';
  }
>;

export type WorkRecordDetail = Readonly<{
  record: WorkRecord;
  tasks: readonly WorkRecordTask[];
  parts: readonly WorkRecordPart[];
  notes: readonly EntityNote[];
  attachments: readonly Attachment[];
}>;

export type CreateEntityNoteInput = Readonly<{
  entityType: HistoryEntityType;
  entityId: Uuid;
  body?: string;
  audioAttachmentId?: Uuid;
}>;

export interface HistoryService {
  listRecords(vehicleId?: Uuid): Promise<ServiceResult<readonly WorkRecord[]>>;
  getRecord(workRecordId: Uuid): Promise<ServiceResult<WorkRecordDetail>>;
  listNotes(
    entityType: HistoryEntityType,
    entityId: Uuid,
  ): Promise<ServiceResult<readonly EntityNote[]>>;
  createNote(input: CreateEntityNoteInput): Promise<ServiceResult<EntityNote>>;
}
