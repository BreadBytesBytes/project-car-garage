import {
  serviceFailure,
  serviceSuccess,
  type CreateIssueInput,
  type CreateIssueTaskInput,
  type Issue,
  type IssueDetail,
  type IssueHistoryEntry,
  type IssueNote,
  type IssueService,
  type MonitorIssueInput,
  type ServiceResult,
  type Task,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

import { mapInboxItem } from './inbox.ts';

type IssueRow = {
  id: string;
  vehicle_id: string;
  source_inbox_item_id: string | null;
  title: string;
  description: string | null;
  severity: Issue['severity'];
  status: Issue['status'];
  observed_date: string;
  observed_mileage: number | null;
  component_area: string | null;
  source: Issue['source'];
  monitoring_on: string | null;
  monitoring_mileage: number | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

type IssueNoteRow = {
  id: string;
  issue_id: string;
  body: string;
  created_at: string;
};

type IssueHistoryRow = {
  id: string;
  issue_id: string;
  event_type: IssueHistoryEntry['eventType'];
  status: Issue['status'];
  details: string | null;
  occurred_at: string;
};

type TaskRow = {
  id: string;
  vehicle_id: string;
  issue_id: string | null;
  title: string;
  description: string | null;
  type: Task['type'];
  status: Task['status'];
  priority: Task['priority'];
  component_area: string | null;
  estimated_duration_bucket: Task['estimatedDurationBucket'];
  target_date: string | null;
  event_id: string | null;
  event_blocker_confirmed?: boolean;
  tools_supplies?: string[];
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

type IssueDetailRow = {
  issue: IssueRow;
  notes: IssueNoteRow[];
  history: IssueHistoryRow[];
  tasks: TaskRow[];
  source_inbox_item: Parameters<typeof mapInboxItem>[0] | null;
  attachment_ids: string[];
};

const severities: readonly Issue['severity'][] = [
  'unassessed',
  'low',
  'medium',
  'high',
  'safety_critical',
];

function mapIssue(row: IssueRow): Issue {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    sourceInboxItemId: row.source_inbox_item_id as Uuid | null,
    title: row.title,
    description: row.description,
    severity: row.severity,
    status: row.status,
    observedDate: row.observed_date,
    observedMileage: row.observed_mileage,
    componentArea: row.component_area,
    source: row.source,
    monitoringOn: row.monitoring_on,
    monitoringMileage: row.monitoring_mileage,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
    resolvedAt: row.resolved_at as UtcTimestamp | null,
  };
}

function mapIssueNote(row: IssueNoteRow): IssueNote {
  return {
    id: row.id as Uuid,
    issueId: row.issue_id as Uuid,
    body: row.body,
    createdAt: row.created_at as UtcTimestamp,
  };
}

function mapHistory(row: IssueHistoryRow): IssueHistoryEntry {
  return {
    id: row.id as Uuid,
    issueId: row.issue_id as Uuid,
    eventType: row.event_type,
    status: row.status,
    details: row.details,
    occurredAt: row.occurred_at as UtcTimestamp,
  };
}

function mapTask(row: TaskRow): Task {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    issueId: row.issue_id as Uuid | null,
    title: row.title,
    description: row.description,
    type: row.type,
    status: row.status,
    priority: row.priority,
    componentArea: row.component_area,
    estimatedDurationBucket: row.estimated_duration_bucket,
    targetDate: row.target_date,
    eventId: row.event_id as Uuid | null,
    eventBlockerConfirmed: row.event_blocker_confirmed ?? false,
    toolsSupplies: row.tools_supplies ?? [],
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
    completedAt: row.completed_at as UtcTimestamp | null,
  };
}

function isDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3])
  );
}

function operationFailure(
  error: { code?: string } | null,
): ServiceResult<never> {
  if (error?.code === '42501') {
    return serviceFailure('FORBIDDEN', 'You cannot access this Issue.');
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'Issue or Vehicle not found.');
  }
  if (error?.code === '23505') {
    return serviceFailure('CONFLICT', 'This capture already has an Issue.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the Issue details.');
  }
  return serviceFailure('UNEXPECTED', 'The Issue operation failed.');
}

export class SupabaseIssueService implements IssueService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async createIssue(input: CreateIssueInput) {
    const title = input.title.trim();
    if (!title || title.length > 200) {
      return serviceFailure(
        'VALIDATION',
        'Enter an Issue title up to 200 characters.',
        'title',
      );
    }
    if (input.severity && !severities.includes(input.severity)) {
      return serviceFailure(
        'VALIDATION',
        'Choose a valid severity.',
        'severity',
      );
    }
    if (input.observedDate && !isDate(input.observedDate)) {
      return serviceFailure(
        'VALIDATION',
        'Enter a valid observed date.',
        'observedDate',
      );
    }
    if (
      input.observedMileage !== undefined &&
      (!Number.isInteger(input.observedMileage) || input.observedMileage < 0)
    ) {
      return serviceFailure(
        'VALIDATION',
        'Enter a valid mileage.',
        'observedMileage',
      );
    }
    const { data, error } = await this.client.rpc('create_issue', {
      requested_vehicle_id: input.vehicleId,
      issue_title: title,
      issue_description: input.description?.trim() || null,
      issue_severity: input.severity ?? 'unassessed',
      issue_observed_date:
        input.observedDate ?? new Date().toISOString().slice(0, 10),
      issue_observed_mileage: input.observedMileage ?? null,
      issue_component_area: input.componentArea?.trim() || null,
      requested_inbox_item_id: input.sourceInboxItemId ?? null,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapIssue(data as IssueRow));
  }

  async listIssues(vehicleId?: Uuid, includeClosed = false) {
    const { data, error } = await this.client.rpc('get_issues', {
      requested_vehicle_id: vehicleId ?? null,
      include_closed: includeClosed,
    });
    return error
      ? operationFailure(error)
      : serviceSuccess((data as IssueRow[]).map(mapIssue));
  }

  async getIssueDetail(issueId: Uuid) {
    const { data, error } = await this.client.rpc('get_issue_detail', {
      requested_issue_id: issueId,
    });
    if (error || !data) return operationFailure(error);
    const detail = data as IssueDetailRow;
    const mapped: IssueDetail = {
      issue: mapIssue(detail.issue),
      notes: detail.notes.map(mapIssueNote),
      history: detail.history.map(mapHistory),
      tasks: detail.tasks.map(mapTask),
      sourceCapture: detail.source_inbox_item
        ? mapInboxItem(detail.source_inbox_item)
        : null,
      attachmentIds: detail.attachment_ids as Uuid[],
    };
    return serviceSuccess(mapped);
  }

  async setMonitoring(issueId: Uuid, followUp: MonitorIssueInput) {
    if (!followUp.followUpDate && followUp.followUpMileage === undefined) {
      return serviceFailure('VALIDATION', 'Enter a follow-up date or mileage.');
    }
    if (followUp.followUpDate && !isDate(followUp.followUpDate)) {
      return serviceFailure('VALIDATION', 'Enter a valid follow-up date.');
    }
    if (
      followUp.followUpMileage !== undefined &&
      (!Number.isInteger(followUp.followUpMileage) ||
        followUp.followUpMileage < 0)
    ) {
      return serviceFailure('VALIDATION', 'Enter a valid follow-up mileage.');
    }
    const { data, error } = await this.client.rpc('set_issue_monitoring', {
      requested_issue_id: issueId,
      follow_up_date: followUp.followUpDate ?? null,
      follow_up_mileage: followUp.followUpMileage ?? null,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapIssue(data as IssueRow));
  }

  async addNote(issueId: Uuid, body: string) {
    const note = body.trim();
    if (!note || note.length > 10000) {
      return serviceFailure('VALIDATION', 'Enter a note.', 'note');
    }
    const { data, error } = await this.client.rpc('add_issue_note', {
      requested_issue_id: issueId,
      note_body: note,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapIssueNote(data as IssueNoteRow));
  }

  async createTaskFromIssue(issueId: Uuid, input: CreateIssueTaskInput) {
    const title = input.title.trim();
    if (!title || title.length > 200) {
      return serviceFailure('VALIDATION', 'Enter a Task title.', 'title');
    }
    const { data, error } = await this.client.rpc('create_task_from_issue', {
      requested_issue_id: issueId,
      task_title: title,
      task_description: input.description?.trim() || null,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapTask(data as TaskRow));
  }

  async resolveIssue(issueId: Uuid) {
    return this.closeIssue('resolve_issue', issueId);
  }

  async dismissIssue(issueId: Uuid) {
    return this.closeIssue('dismiss_issue', issueId);
  }

  private async closeIssue(
    name: 'resolve_issue' | 'dismiss_issue',
    issueId: Uuid,
  ) {
    const { data, error } = await this.client.rpc(name, {
      requested_issue_id: issueId,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapIssue(data as IssueRow));
  }
}
