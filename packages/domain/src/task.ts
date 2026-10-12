import type { EntityTimestamps, UtcTimestamp, Uuid } from './index';

export type TaskStatus =
  | 'backlog'
  | 'planned'
  | 'blocked'
  | 'ready'
  | 'in_progress'
  | 'completed'
  | 'canceled';
export type TaskPriority = 'urgent' | 'soon' | 'before_next_event' | 'whenever';
export type TaskType = 'inspection' | 'repair' | 'research' | 'other';

export type Task = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehicleId: Uuid;
    issueId: Uuid | null;
    title: string;
    description: string | null;
    type: TaskType;
    status: TaskStatus;
    priority: TaskPriority;
    componentArea: string | null;
    estimatedDurationBucket: string | null;
    targetDate: string | null;
    eventId: Uuid | null;
    completedAt: UtcTimestamp | null;
  }
>;

export type CreateIssueTaskInput = Readonly<{
  title: string;
  description?: string;
}>;
