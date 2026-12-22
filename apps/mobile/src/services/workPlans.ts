import {
  evaluateWorkPlanReadiness,
  serviceFailure,
  serviceSuccess,
  type CompleteWorkPlanInput,
  type CreateWorkPlanInput,
  type ServiceResult,
  type UtcTimestamp,
  type Uuid,
  type WorkPlan,
  type WorkPlanChecklistItem,
  type WorkPlanDetail,
  type WorkPlanService,
  type WorkPlanStatus,
  type WorkPlanTimeBucket,
  type WorkSessionOutcome,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestReminderRefresh } from './reminderRefresh.ts';

import { mapTask } from './tasks.ts';
import { mapWorkRecordDetail, type WorkRecordDetailRow } from './history.ts';

type WorkPlanRow = {
  id: string;
  vehicle_id: string;
  event_id?: string | null;
  title: string;
  status: WorkPlanStatus;
  planned_date: string | null;
  available_time_bucket: WorkPlanTimeBucket | null;
  session_started_at: string | null;
  session_ended_at: string | null;
  last_session_outcome: WorkSessionOutcome | null;
  created_at: string;
  updated_at: string;
};
type ChecklistRow = {
  id: string;
  work_plan_id: string;
  body: string;
  sequence: number;
  completed_at: string | null;
  created_at: string;
};
export type WorkPlanDetailRow = {
  plan: WorkPlanRow;
  tasks: { task: Parameters<typeof mapTask>[0]; sequence: number }[];
  checklist: ChecklistRow[];
  installable_parts?: {
    vehicle_part_id: string;
    part_name: string;
    task_ids: string[];
  }[];
};

function mapPlan(row: WorkPlanRow): WorkPlan {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    eventId: (row.event_id ?? null) as Uuid | null,
    title: row.title,
    status: row.status,
    plannedDate: row.planned_date,
    availableTimeBucket: row.available_time_bucket,
    sessionStartedAt: row.session_started_at as UtcTimestamp | null,
    sessionEndedAt: row.session_ended_at as UtcTimestamp | null,
    lastSessionOutcome: row.last_session_outcome,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

function mapChecklist(row: ChecklistRow): WorkPlanChecklistItem {
  return {
    id: row.id as Uuid,
    workPlanId: row.work_plan_id as Uuid,
    body: row.body,
    sequence: row.sequence,
    completedAt: row.completed_at as UtcTimestamp | null,
    createdAt: row.created_at as UtcTimestamp,
  };
}

export function mapWorkPlanDetail(row: WorkPlanDetailRow): WorkPlanDetail {
  const tasks = row.tasks.map((item) => ({
    task: mapTask(item.task),
    sequence: item.sequence,
  }));
  return {
    plan: mapPlan(row.plan),
    tasks,
    checklist: row.checklist.map(mapChecklist),
    installableParts: (row.installable_parts ?? []).map((part) => ({
      vehiclePartId: part.vehicle_part_id as Uuid,
      partName: part.part_name,
      taskIds: part.task_ids as Uuid[],
    })),
    readiness: evaluateWorkPlanReadiness(tasks),
  };
}

function failure(error: { code?: string } | null): ServiceResult<never> {
  if (error?.code === '42501')
    return serviceFailure('FORBIDDEN', 'You cannot access this Work Plan.');
  if (error?.code === 'P0002')
    return serviceFailure('NOT_FOUND', 'Work Plan or Task not found.');
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure(
      'VALIDATION',
      'Check the Work Plan Tasks and their dependency order.',
    );
  }
  return serviceFailure('UNEXPECTED', 'The Work Plan operation failed.');
}

export class SupabaseWorkPlanService implements WorkPlanService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async createPlan(input: CreateWorkPlanInput) {
    const title = input.title.trim();
    if (!title || title.length > 200) {
      return serviceFailure('VALIDATION', 'Enter a Work Plan title.', 'title');
    }
    if (
      input.taskIds.length < 1 ||
      input.taskIds.length > 50 ||
      new Set(input.taskIds).size !== input.taskIds.length
    ) {
      return serviceFailure(
        'VALIDATION',
        'Choose one or more unique Tasks.',
        'taskIds',
      );
    }
    const { data, error } = await this.client.rpc(
      input.eventId ? 'create_event_work_plan' : 'create_work_plan',
      {
        ...(input.eventId ? { requested_event_id: input.eventId } : {}),
        requested_vehicle_id: input.vehicleId,
        plan_title: title,
        requested_task_ids: [...input.taskIds],
        plan_date: input.plannedDate || null,
        plan_time_bucket: input.availableTimeBucket ?? null,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapPlan(data as WorkPlanRow));
  }

  async listPlans(vehicleId?: Uuid, includeCompleted = false) {
    const { data, error } = await this.client.rpc('get_work_plans', {
      requested_vehicle_id: vehicleId ?? null,
      include_completed: includeCompleted,
    });
    return error
      ? failure(error)
      : serviceSuccess((data as WorkPlanRow[]).map(mapPlan));
  }

  async getPlanDetail(workPlanId: Uuid) {
    return this.detailResult('get_work_plan_detail', {
      requested_work_plan_id: workPlanId,
    });
  }

  async setStatus(workPlanId: Uuid, status: 'draft' | 'planned') {
    const { data, error } = await this.client.rpc('set_work_plan_status', {
      requested_work_plan_id: workPlanId,
      requested_status: status,
    });
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapPlan(data as WorkPlanRow));
  }

  async startSession(workPlanId: Uuid) {
    return this.planResult('start_work_plan_session', {
      requested_work_plan_id: workPlanId,
    });
  }

  async finishSession(workPlanId: Uuid, outcome: WorkSessionOutcome) {
    if (outcome !== 'partial' && outcome !== 'blocked') {
      return serviceFailure('VALIDATION', 'Choose how this session ended.');
    }
    return this.planResult('finish_work_plan_session', {
      requested_work_plan_id: workPlanId,
      session_outcome: outcome,
    });
  }

  async completePlan(workPlanId: Uuid, input: CompleteWorkPlanInput) {
    if (
      input.completedTaskIds.length < 1 ||
      new Set(input.completedTaskIds).size !== input.completedTaskIds.length
    ) {
      return serviceFailure('VALIDATION', 'Choose completed Tasks.');
    }
    const partIds = input.installedVehiclePartIds ?? [];
    if (new Set(partIds).size !== partIds.length) {
      return serviceFailure('VALIDATION', 'Installed Parts must be unique.');
    }
    if (
      input.mileage !== undefined &&
      (!Number.isInteger(input.mileage) || input.mileage < 0)
    ) {
      return serviceFailure('VALIDATION', 'Mileage cannot be negative.');
    }
    if (
      input.actualDurationMinutes !== undefined &&
      (!Number.isInteger(input.actualDurationMinutes) ||
        input.actualDurationMinutes < 0)
    ) {
      return serviceFailure('VALIDATION', 'Duration cannot be negative.');
    }
    const { data, error } = await this.client.rpc('complete_work_plan', {
      requested_work_plan_id: workPlanId,
      requested_completion_id: input.completionId,
      completed_task_ids: [...input.completedTaskIds],
      installed_vehicle_part_ids: [...partIds],
      completion_mileage: input.mileage ?? null,
      completion_notes: input.notes?.trim() || null,
      completion_actual_duration_minutes: input.actualDurationMinutes ?? null,
    });
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapWorkRecordDetail(data as WorkRecordDetailRow));
  }

  async addTask(workPlanId: Uuid, taskId: Uuid) {
    return this.detailResult('add_work_plan_task', {
      requested_work_plan_id: workPlanId,
      requested_task_id: taskId,
    });
  }

  async removeTask(workPlanId: Uuid, taskId: Uuid) {
    return this.detailResult('remove_work_plan_task', {
      requested_work_plan_id: workPlanId,
      requested_task_id: taskId,
    });
  }

  async setTaskOrder(workPlanId: Uuid, orderedTaskIds: readonly Uuid[]) {
    return this.detailResult('set_work_plan_task_order', {
      requested_work_plan_id: workPlanId,
      ordered_task_ids: [...orderedTaskIds],
    });
  }

  async addChecklistItem(workPlanId: Uuid, body: string) {
    const value = body.trim();
    if (!value || value.length > 500) {
      return serviceFailure('VALIDATION', 'Enter a checklist step.', 'body');
    }
    const { data, error } = await this.client.rpc(
      'add_work_plan_checklist_item',
      { requested_work_plan_id: workPlanId, item_body: value },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapChecklist(data as ChecklistRow));
  }

  async toggleChecklistItem(
    workPlanId: Uuid,
    itemId: Uuid,
    completed: boolean,
  ) {
    const { data, error } = await this.client.rpc(
      'toggle_work_plan_checklist_item',
      {
        requested_work_plan_id: workPlanId,
        requested_item_id: itemId,
        completed,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapChecklist(data as ChecklistRow));
  }

  private async detailResult(name: string, input: Record<string, unknown>) {
    const { data, error } = await this.client.rpc(name, input);
    if (!error && data && name !== 'get_work_plan_detail')
      requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapWorkPlanDetail(data as WorkPlanDetailRow));
  }

  private async planResult(name: string, input: Record<string, unknown>) {
    const { data, error } = await this.client.rpc(name, input);
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(mapPlan(data as WorkPlanRow));
  }
}
