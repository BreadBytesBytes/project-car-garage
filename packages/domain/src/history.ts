import type {
  EntityTimestamps,
  MileageUnit,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';
import type { Attachment } from './attachment';
import type { TaskKnowledgeSource } from './task';
import type {
  MaintenanceInspectionOutcome,
  MaintenanceRuleSnapshot,
} from './maintenance';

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
  knowledgeSources?: readonly TaskKnowledgeSource[];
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
  maintenance: Readonly<{
    instanceId: Uuid;
    ruleTitle: string;
    kind: 'service' | 'inspection';
    ruleSnapshot: MaintenanceRuleSnapshot;
    inspectionOutcome: MaintenanceInspectionOutcome | null;
    mileageUnit: MileageUnit;
  }> | null;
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

export type VehicleHistoryType =
  'work' | 'issue' | 'part' | 'configuration' | 'event';

export type VehicleHistoryEntry = Readonly<{
  id: Uuid;
  type: VehicleHistoryType;
  entityId: Uuid;
  title: string;
  occurredAt: UtcTimestamp;
  occurredOn: string | null;
  details: string | null;
}>;

export type CorrectWorkRecordInput = Readonly<{
  workRecordId: Uuid;
  title: string;
  notes: string | null;
  actualDurationMinutes: number | null;
  reason: string;
}>;

export interface HistoryService {
  listTimeline(
    vehicleId: Uuid,
    type?: VehicleHistoryType,
  ): Promise<ServiceResult<readonly VehicleHistoryEntry[]>>;
  correctRecord(
    input: CorrectWorkRecordInput,
  ): Promise<ServiceResult<WorkRecordDetail>>;
  listRecords(vehicleId?: Uuid): Promise<ServiceResult<readonly WorkRecord[]>>;
  getRecord(workRecordId: Uuid): Promise<ServiceResult<WorkRecordDetail>>;
  listNotes(
    entityType: HistoryEntityType,
    entityId: Uuid,
  ): Promise<ServiceResult<readonly EntityNote[]>>;
  createNote(input: CreateEntityNoteInput): Promise<ServiceResult<EntityNote>>;
}
