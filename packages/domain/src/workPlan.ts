import type {
  EntityTimestamps,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';
import type { Task } from './task';
import type { WorkRecordDetail } from './history';

export type WorkPlanStatus = 'draft' | 'planned' | 'in_progress' | 'completed';
export type WorkSessionOutcome = 'partial' | 'blocked';
export type WorkPlanTimeBucket =
  'under_1_hour' | '1_to_2_hours' | 'half_day' | 'full_day' | 'multi_day';

export type WorkPlan = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehicleId: Uuid;
    eventId: Uuid | null;
    title: string;
    status: WorkPlanStatus;
    plannedDate: string | null;
    availableTimeBucket: WorkPlanTimeBucket | null;
    sessionStartedAt: UtcTimestamp | null;
    sessionEndedAt: UtcTimestamp | null;
    lastSessionOutcome: WorkSessionOutcome | null;
  }
>;

export type WorkPlanTask = Readonly<{
  task: Task;
  sequence: number;
}>;

export type WorkPlanChecklistItem = Readonly<{
  id: Uuid;
  workPlanId: Uuid;
  body: string;
  sequence: number;
  completedAt: UtcTimestamp | null;
  createdAt: UtcTimestamp;
}>;

export type WorkPlanReadiness = Readonly<{
  status: 'ready' | 'blocked';
  reasons: readonly string[];
}>;

export type WorkPlanInstallablePart = Readonly<{
  vehiclePartId: Uuid;
  partName: string;
  taskIds: readonly Uuid[];
}>;

export type WorkPlanDetail = Readonly<{
  plan: WorkPlan;
  tasks: readonly WorkPlanTask[];
  checklist: readonly WorkPlanChecklistItem[];
  installableParts: readonly WorkPlanInstallablePart[];
  readiness: WorkPlanReadiness;
}>;

export type CreateWorkPlanInput = Readonly<{
  vehicleId: Uuid;
  eventId?: Uuid;
  title: string;
  taskIds: readonly Uuid[];
  plannedDate?: string;
  availableTimeBucket?: WorkPlanTimeBucket;
}>;

export type CompleteWorkPlanInput = Readonly<{
  completionId: Uuid;
  completedTaskIds: readonly Uuid[];
  installedVehiclePartIds?: readonly Uuid[];
  mileage?: number;
  notes?: string;
  actualDurationMinutes?: number;
}>;

export interface WorkPlanService {
  createPlan(input: CreateWorkPlanInput): Promise<ServiceResult<WorkPlan>>;
  listPlans(
    vehicleId?: Uuid,
    includeCompleted?: boolean,
  ): Promise<ServiceResult<readonly WorkPlan[]>>;
  getPlanDetail(workPlanId: Uuid): Promise<ServiceResult<WorkPlanDetail>>;
  setStatus(
    workPlanId: Uuid,
    status: 'draft' | 'planned',
  ): Promise<ServiceResult<WorkPlan>>;
  startSession(workPlanId: Uuid): Promise<ServiceResult<WorkPlan>>;
  finishSession(
    workPlanId: Uuid,
    outcome: WorkSessionOutcome,
  ): Promise<ServiceResult<WorkPlan>>;
  completePlan(
    workPlanId: Uuid,
    input: CompleteWorkPlanInput,
  ): Promise<ServiceResult<WorkRecordDetail>>;
  addTask(
    workPlanId: Uuid,
    taskId: Uuid,
  ): Promise<ServiceResult<WorkPlanDetail>>;
  removeTask(
    workPlanId: Uuid,
    taskId: Uuid,
  ): Promise<ServiceResult<WorkPlanDetail>>;
  setTaskOrder(
    workPlanId: Uuid,
    orderedTaskIds: readonly Uuid[],
  ): Promise<ServiceResult<WorkPlanDetail>>;
  addChecklistItem(
    workPlanId: Uuid,
    body: string,
  ): Promise<ServiceResult<WorkPlanChecklistItem>>;
  toggleChecklistItem(
    workPlanId: Uuid,
    itemId: Uuid,
    completed: boolean,
  ): Promise<ServiceResult<WorkPlanChecklistItem>>;
}
