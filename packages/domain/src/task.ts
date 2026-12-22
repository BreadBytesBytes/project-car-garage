import type {
  EntityTimestamps,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';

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
export type TaskDurationBucket =
  | 'under_30_minutes'
  | '30_to_60_minutes'
  | '1_to_2_hours'
  | 'half_day'
  | 'full_day'
  | 'multi_day';
export type TaskBlockerType =
  | 'waiting_for_part'
  | 'tool'
  | 'research'
  | 'task'
  | 'unexpected_issue'
  | 'time'
  | 'other';
export type TaskRelationType =
  'blocks' | 'related' | 'same_access_area' | 'recommended_with';
export type TaskPartRequirementType = 'required' | 'optional' | 'related';
export type TaskReadinessPartState =
  | 'unknown'
  | 'wanted'
  | 'researching'
  | 'ordered'
  | 'owned'
  | 'installed'
  | 'removed'
  | 'sold'
  | 'returned'
  | 'canceled';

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
    estimatedDurationBucket: TaskDurationBucket | null;
    targetDate: string | null;
    eventId: Uuid | null;
    eventBlockerConfirmed: boolean;
    toolsSupplies: readonly string[];
    completedAt: UtcTimestamp | null;
  }
>;

export type CreateIssueTaskInput = Readonly<{
  title: string;
  description?: string;
}>;

export type CreateTaskInput = Readonly<{
  vehicleId: Uuid;
  issueId?: Uuid;
  title: string;
  description?: string;
  type?: TaskType;
  priority?: TaskPriority;
  componentArea?: string;
  estimatedDurationBucket?: TaskDurationBucket;
  targetDate?: string;
  eventId?: Uuid;
  toolsSupplies?: readonly string[];
}>;

export type UpdateTaskInput = Omit<CreateTaskInput, 'vehicleId' | 'issueId'>;

export type TaskBlocker = Readonly<{
  id: Uuid;
  taskId: Uuid;
  type: TaskBlockerType;
  details: string | null;
  relatedTaskId: Uuid | null;
  resolvedAt: UtcTimestamp | null;
  createdAt: UtcTimestamp;
}>;

export type TaskRelation = Readonly<{
  taskId: Uuid;
  relatedTaskId: Uuid;
  type: TaskRelationType;
  createdAt: UtcTimestamp;
}>;

export type TaskPartRequirement = Readonly<{
  taskId: Uuid;
  partId: Uuid;
  type: TaskPartRequirementType;
  partName: string;
  partState: TaskReadinessPartState;
  createdAt: UtcTimestamp;
}>;

export type TaskDetail = Readonly<{
  task: Task;
  blockers: readonly TaskBlocker[];
  relations: readonly TaskRelation[];
  partRequirements: readonly TaskPartRequirement[];
  relatedTasks: readonly Task[];
  blockingTasks: readonly Task[];
  knowledgeSources?: readonly TaskKnowledgeSource[];
}>;

export type TaskKnowledgeSource = Readonly<{
  claimId: Uuid;
  title: string;
  version: number;
  urls: readonly string[];
}>;

export type TaskReadinessInput = Readonly<{
  activeBlockers: readonly Pick<TaskBlocker, 'type' | 'details'>[];
  dependencies: readonly Pick<Task, 'title' | 'status'>[];
  requiredParts: readonly Readonly<{
    name: string;
    state: TaskReadinessPartState;
  }>[];
}>;

export type TaskReadiness = Readonly<{
  status: 'ready' | 'blocked';
  reasons: readonly string[];
}>;

export interface TaskService {
  createTask(input: CreateTaskInput): Promise<ServiceResult<Task>>;
  listTasks(
    vehicleId?: Uuid,
    includeClosed?: boolean,
  ): Promise<ServiceResult<readonly Task[]>>;
  getTaskDetail(taskId: Uuid): Promise<ServiceResult<TaskDetail>>;
  updateTask(
    taskId: Uuid,
    input: UpdateTaskInput,
  ): Promise<ServiceResult<Task>>;
  setStatus(taskId: Uuid, status: TaskStatus): Promise<ServiceResult<Task>>;
  setPriority(
    taskId: Uuid,
    priority: TaskPriority,
  ): Promise<ServiceResult<Task>>;
  addBlocker(
    taskId: Uuid,
    type: TaskBlockerType,
    details?: string,
    relatedTaskId?: Uuid,
  ): Promise<ServiceResult<TaskBlocker>>;
  resolveBlocker(taskId: Uuid, blockerId: Uuid): Promise<ServiceResult<Task>>;
  addRelation(
    taskId: Uuid,
    relatedTaskId: Uuid,
    type: TaskRelationType,
  ): Promise<ServiceResult<TaskRelation>>;
  setEventBlocker(
    taskId: Uuid,
    confirmed: boolean,
  ): Promise<ServiceResult<Task>>;
  addPartRequirement(
    taskId: Uuid,
    partId: Uuid,
    type: TaskPartRequirementType,
  ): Promise<ServiceResult<TaskPartRequirement>>;
}
