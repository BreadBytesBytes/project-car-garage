import type {
  EntityTimestamps,
  ServiceResult,
  Uuid,
  UtcTimestamp,
} from './index';
import type { Task } from './task';
import type { Issue } from './issue';
import type { MaintenanceStatusItem } from './maintenance';
import type { VehiclePartDetail } from './part';

export type EventType =
  | 'autocross'
  | 'track_day'
  | 'drift'
  | 'drag'
  | 'road_racing'
  | 'show_meet'
  | 'other';
export type EventPhase =
  'prepare_now' | 'week_before' | 'day_before' | 'event_day' | 'post_event';
export type EventTemplate = Readonly<{
  id: Uuid;
  name: string;
  eventType: EventType | null;
  version: number;
  items: readonly Readonly<{ title: string; phase: EventPhase }>[];
}>;
export type GarageEvent = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehicleId: Uuid;
    type: EventType;
    name: string;
    eventOn: string;
    venue: string | null;
    url: string | null;
    notes: string | null;
    status: 'planned' | 'completed' | 'canceled';
    isUpcoming: boolean;
    revision: number;
    templateSnapshot: EventTemplate | null;
  }
>;
export type EventChecklistItem = Readonly<{
  id: Uuid;
  eventId: Uuid;
  title: string;
  source: 'template' | 'user' | 'task';
  sourceEntityId: Uuid | null;
  phase: EventPhase;
  targetPhase: EventPhase;
  targetOn: string;
  status: 'pending' | 'completed' | 'skipped';
  isBlocker: boolean;
}>;
export type EventDetail = Readonly<{
  event: GarageEvent;
  usage?: VehicleUsageRecord | null;
  items: readonly EventChecklistItem[];
  tasks: readonly Pick<Task, 'id' | 'title' | 'status' | 'eventId'>[];
}>;
export type VehicleUsageRecord = Readonly<{
  id: Uuid;
  eventId: Uuid;
  vehicleId: Uuid;
  occurredOn: string;
  motorsport: boolean;
  notes: string | null;
  recordedAt: UtcTimestamp;
  eventSnapshot: GarageEvent;
}>;
export type CompleteEventInput = Readonly<{
  completionId: Uuid;
  revision: number;
  occurredOn: string;
  motorsport: boolean;
  notes?: string;
}>;
export type EventPreparation = Readonly<{
  detail: EventDetail;
  tasks: readonly Task[];
  blockers: readonly Readonly<{
    taskId: Uuid;
    title: string;
    status: Task['status'] | 'unavailable';
  }>[];
  maintenance: readonly MaintenanceStatusItem[];
  unknownMaintenanceCount: number;
  issues: readonly Issue[];
  parts: readonly VehiclePartDetail[];
  remainingChecklistCount: number;
}>;
export interface EventPreparationService {
  getPreparation(eventId: Uuid): Promise<ServiceResult<EventPreparation>>;
}
export type EventFields = Readonly<{
  name: string;
  type: EventType;
  eventOn: string;
  venue?: string;
  url?: string;
  notes?: string;
}>;
export type CreateEventInput = Readonly<
  EventFields & { id: Uuid; vehicleId: Uuid; templateId: Uuid | null }
>;
export type SaveEventChecklistInput = Readonly<{
  id: Uuid;
  title: string;
  phase: EventPhase;
  status: EventChecklistItem['status'];
}>;
export interface EventService {
  completeEvent(
    eventId: Uuid,
    input: CompleteEventInput,
  ): Promise<ServiceResult<EventDetail>>;
  setChecklistStatus(
    eventId: Uuid,
    itemId: Uuid,
    revision: number,
    status: EventChecklistItem['status'],
  ): Promise<ServiceResult<EventDetail>>;
  listTemplates(): Promise<ServiceResult<readonly EventTemplate[]>>;
  listEvents(vehicleId?: Uuid): Promise<ServiceResult<readonly GarageEvent[]>>;
  getEvent(eventId: Uuid): Promise<ServiceResult<EventDetail>>;
  createEvent(input: CreateEventInput): Promise<ServiceResult<EventDetail>>;
  updateEvent(
    eventId: Uuid,
    revision: number,
    input: EventFields,
  ): Promise<ServiceResult<EventDetail>>;
  saveChecklistItem(
    eventId: Uuid,
    revision: number,
    input: SaveEventChecklistInput,
  ): Promise<ServiceResult<EventDetail>>;
  setBlocker(
    eventId: Uuid,
    taskId: Uuid,
    confirmed: boolean,
  ): Promise<ServiceResult<EventDetail>>;
  setCanceled(
    eventId: Uuid,
    canceled: boolean,
  ): Promise<ServiceResult<EventDetail>>;
}
