import {
  serviceFailure,
  serviceSuccess,
  type CreateTaskInput,
  type ServiceResult,
  type Task,
  type TaskBlocker,
  type TaskBlockerType,
  type TaskDetail,
  type TaskPartRequirement,
  type TaskPartRequirementType,
  type TaskReadinessPartState,
  type TaskPriority,
  type TaskRelation,
  type TaskRelationType,
  type TaskService,
  type TaskStatus,
  type UpdateTaskInput,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestReminderRefresh } from './reminderRefresh.ts';

type TaskRow = {
  id: string;
  vehicle_id: string;
  issue_id: string | null;
  title: string;
  description: string | null;
  type: Task['type'];
  status: TaskStatus;
  priority: TaskPriority;
  component_area: string | null;
  estimated_duration_bucket: Task['estimatedDurationBucket'];
  target_date: string | null;
  event_id: string | null;
  event_blocker_confirmed: boolean;
  tools_supplies: string[];
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};
type BlockerRow = {
  id: string;
  task_id: string;
  blocker_type: TaskBlockerType;
  details: string | null;
  related_task_id: string | null;
  resolved_at: string | null;
  created_at: string;
};
type RelationRow = {
  task_id: string;
  related_task_id: string;
  relation_type: TaskRelationType;
  created_at: string;
};
type PartRequirementRow = {
  task_id: string;
  part_id: string;
  requirement_type: TaskPartRequirementType;
  part_name?: string;
  part_state?: TaskReadinessPartState;
  created_at: string;
};
type DetailRow = {
  knowledge_sources?: TaskDetail['knowledgeSources'];
  task: TaskRow;
  blockers: BlockerRow[];
  relations: RelationRow[];
  part_requirements: PartRequirementRow[];
  related_tasks: TaskRow[];
  blocking_tasks?: TaskRow[];
};

const statuses: readonly TaskStatus[] = [
  'backlog',
  'planned',
  'blocked',
  'ready',
  'in_progress',
  'completed',
  'canceled',
];
const priorities: readonly TaskPriority[] = [
  'urgent',
  'soon',
  'before_next_event',
  'whenever',
];
const blockerTypes: readonly TaskBlockerType[] = [
  'waiting_for_part',
  'tool',
  'research',
  'task',
  'unexpected_issue',
  'time',
  'other',
];
const relationTypes: readonly TaskRelationType[] = [
  'blocks',
  'related',
  'same_access_area',
  'recommended_with',
];

export function mapTask(row: TaskRow): Task {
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
    eventBlockerConfirmed: row.event_blocker_confirmed,
    toolsSupplies: row.tools_supplies,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
    completedAt: row.completed_at as UtcTimestamp | null,
  };
}
function mapBlocker(row: BlockerRow): TaskBlocker {
  return {
    id: row.id as Uuid,
    taskId: row.task_id as Uuid,
    type: row.blocker_type,
    details: row.details,
    relatedTaskId: row.related_task_id as Uuid | null,
    resolvedAt: row.resolved_at as UtcTimestamp | null,
    createdAt: row.created_at as UtcTimestamp,
  };
}
function mapRelation(row: RelationRow): TaskRelation {
  return {
    taskId: row.task_id as Uuid,
    relatedTaskId: row.related_task_id as Uuid,
    type: row.relation_type,
    createdAt: row.created_at as UtcTimestamp,
  };
}
function mapPartRequirement(row: PartRequirementRow): TaskPartRequirement {
  return {
    taskId: row.task_id as Uuid,
    partId: row.part_id as Uuid,
    type: row.requirement_type,
    partName: row.part_name ?? 'Part',
    partState: row.part_state ?? 'unknown',
    createdAt: row.created_at as UtcTimestamp,
  };
}
function failure(error: { code?: string } | null): ServiceResult<never> {
  if (error?.code === '42501')
    return serviceFailure('FORBIDDEN', 'You cannot access this Task.');
  if (error?.code === 'P0002')
    return serviceFailure('NOT_FOUND', 'Task or related item not found.');
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the Task details.');
  }
  return serviceFailure('UNEXPECTED', 'The Task operation failed.');
}
function validTitle(value: string) {
  return value.trim().length > 0 && value.trim().length <= 200;
}
function writeInput(input: CreateTaskInput | UpdateTaskInput) {
  return {
    task_title: input.title.trim(),
    task_description: input.description?.trim() || null,
    task_type: input.type ?? 'other',
    task_priority: input.priority ?? 'whenever',
    task_component_area: input.componentArea?.trim() || null,
    task_duration_bucket: input.estimatedDurationBucket ?? null,
    task_target_date: input.targetDate ?? null,
    task_tools_supplies: (input.toolsSupplies ?? [])
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

export class SupabaseTaskService implements TaskService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async createTask(input: CreateTaskInput) {
    if (!validTitle(input.title))
      return serviceFailure('VALIDATION', 'Enter a Task title.', 'title');
    const { data, error } = await this.client.rpc('create_task', {
      requested_vehicle_id: input.vehicleId,
      requested_issue_id: input.issueId ?? null,
      requested_event_id: input.eventId ?? null,
      ...writeInput(input),
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapTask(data as TaskRow));
  }
  async listTasks(vehicleId?: Uuid, includeClosed = false) {
    const { data, error } = await this.client.rpc('get_tasks', {
      requested_vehicle_id: vehicleId ?? null,
      include_closed: includeClosed,
    });
    return error
      ? failure(error)
      : serviceSuccess((data as TaskRow[]).map(mapTask));
  }
  async getTaskDetail(taskId: Uuid) {
    const { data, error } = await this.client.rpc('get_task_detail', {
      requested_task_id: taskId,
    });
    if (error || !data) return failure(error);
    const row = data as DetailRow;
    const detail: TaskDetail = {
      task: mapTask(row.task),
      blockers: row.blockers.map(mapBlocker),
      relations: row.relations.map(mapRelation),
      partRequirements: row.part_requirements.map(mapPartRequirement),
      relatedTasks: row.related_tasks.map(mapTask),
      blockingTasks: (row.blocking_tasks ?? []).map(mapTask),
      knowledgeSources: row.knowledge_sources ?? [],
    };
    return serviceSuccess(detail);
  }
  async updateTask(taskId: Uuid, input: UpdateTaskInput) {
    if (!validTitle(input.title))
      return serviceFailure('VALIDATION', 'Enter a Task title.', 'title');
    const { data, error } = await this.client.rpc('update_task', {
      requested_task_id: taskId,
      ...writeInput(input),
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapTask(data as TaskRow));
  }
  async setStatus(taskId: Uuid, status: TaskStatus) {
    if (!statuses.includes(status))
      return serviceFailure('VALIDATION', 'Choose a valid Task status.');
    return this.taskResult('set_task_status', taskId, {
      requested_status: status,
    });
  }
  async setPriority(taskId: Uuid, priority: TaskPriority) {
    if (!priorities.includes(priority))
      return serviceFailure('VALIDATION', 'Choose a valid priority.');
    return this.taskResult('set_task_priority', taskId, {
      requested_priority: priority,
    });
  }
  async addBlocker(
    taskId: Uuid,
    type: TaskBlockerType,
    details?: string,
    relatedTaskId?: Uuid,
  ) {
    if (
      !blockerTypes.includes(type) ||
      (type === 'task') !== Boolean(relatedTaskId)
    ) {
      return serviceFailure(
        'VALIDATION',
        'Choose a valid blocker and related Task.',
      );
    }
    const { data, error } = await this.client.rpc('add_task_blocker', {
      requested_task_id: taskId,
      requested_blocker_type: type,
      blocker_details: details?.trim() || null,
      requested_related_task_id: relatedTaskId ?? null,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapBlocker(data as BlockerRow));
  }
  async resolveBlocker(taskId: Uuid, blockerId: Uuid) {
    return this.taskResult('resolve_task_blocker', taskId, {
      requested_blocker_id: blockerId,
    });
  }
  async addRelation(taskId: Uuid, relatedTaskId: Uuid, type: TaskRelationType) {
    if (!relationTypes.includes(type) || taskId === relatedTaskId) {
      return serviceFailure(
        'VALIDATION',
        'Choose a different related Task and valid relation.',
      );
    }
    const { data, error } = await this.client.rpc('add_task_relation', {
      requested_task_id: taskId,
      requested_related_task_id: relatedTaskId,
      requested_relation_type: type,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapRelation(data as RelationRow));
  }
  async setEventBlocker(taskId: Uuid, confirmed: boolean) {
    return this.taskResult('set_task_event_blocker', taskId, { confirmed });
  }
  async addPartRequirement(
    taskId: Uuid,
    partId: Uuid,
    type: TaskPartRequirementType,
  ) {
    const { data, error } = await this.client.rpc('add_task_part_requirement', {
      requested_task_id: taskId,
      requested_part_id: partId,
      requested_requirement_type: type,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapPartRequirement(data as PartRequirementRow));
  }
  private async taskResult(
    name: string,
    taskId: Uuid,
    input: Record<string, unknown>,
  ) {
    const { data, error } = await this.client.rpc(name, {
      requested_task_id: taskId,
      ...input,
    });
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapTask(data as TaskRow));
  }
}
