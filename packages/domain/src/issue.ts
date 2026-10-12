import type { InboxItem } from './inbox';
import type { ServiceResult, UtcTimestamp, Uuid } from './index';
import type { CreateIssueTaskInput, Task } from './task';

export type IssueStatus =
  'needs_review' | 'monitoring' | 'action_planned' | 'resolved' | 'dismissed';
export type IssueSeverity =
  'unassessed' | 'low' | 'medium' | 'high' | 'safety_critical';
export type IssueSource = 'manual' | 'inbox';
export type IssueHistoryEventType =
  | 'observed'
  | 'monitoring_started'
  | 'action_planned'
  | 'resolved'
  | 'dismissed'
  | 'note_added';

export type Issue = Readonly<{
  id: Uuid;
  vehicleId: Uuid;
  sourceInboxItemId: Uuid | null;
  title: string;
  description: string | null;
  severity: IssueSeverity;
  status: IssueStatus;
  observedDate: string;
  observedMileage: number | null;
  componentArea: string | null;
  source: IssueSource;
  monitoringOn: string | null;
  monitoringMileage: number | null;
  createdAt: UtcTimestamp;
  updatedAt: UtcTimestamp;
  resolvedAt: UtcTimestamp | null;
}>;

export type IssueNote = Readonly<{
  id: Uuid;
  issueId: Uuid;
  body: string;
  createdAt: UtcTimestamp;
}>;

export type IssueHistoryEntry = Readonly<{
  id: Uuid;
  issueId: Uuid;
  eventType: IssueHistoryEventType;
  status: IssueStatus;
  details: string | null;
  occurredAt: UtcTimestamp;
}>;

export type IssueDetail = Readonly<{
  issue: Issue;
  notes: readonly IssueNote[];
  history: readonly IssueHistoryEntry[];
  tasks: readonly Task[];
  sourceCapture: InboxItem | null;
  attachmentIds: readonly Uuid[];
}>;

export type CreateIssueInput = Readonly<{
  vehicleId: Uuid;
  title: string;
  description?: string;
  severity?: IssueSeverity;
  observedDate?: string;
  observedMileage?: number;
  componentArea?: string;
  sourceInboxItemId?: Uuid;
}>;

export type MonitorIssueInput = Readonly<{
  followUpDate?: string;
  followUpMileage?: number;
}>;

export interface IssueService {
  createIssue(input: CreateIssueInput): Promise<ServiceResult<Issue>>;
  listIssues(
    vehicleId?: Uuid,
    includeClosed?: boolean,
  ): Promise<ServiceResult<readonly Issue[]>>;
  getIssueDetail(issueId: Uuid): Promise<ServiceResult<IssueDetail>>;
  setMonitoring(
    issueId: Uuid,
    followUp: MonitorIssueInput,
  ): Promise<ServiceResult<Issue>>;
  addNote(issueId: Uuid, body: string): Promise<ServiceResult<IssueNote>>;
  createTaskFromIssue(
    issueId: Uuid,
    input: CreateIssueTaskInput,
  ): Promise<ServiceResult<Task>>;
  resolveIssue(issueId: Uuid): Promise<ServiceResult<Issue>>;
  dismissIssue(issueId: Uuid): Promise<ServiceResult<Issue>>;
}
