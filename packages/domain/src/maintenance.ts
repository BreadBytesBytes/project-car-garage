import type {
  EntityTimestamps,
  MileageUnit,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';
import type { WorkRecordDetail } from './history';

export type MaintenanceHistoryStatus =
  'known' | 'unknown' | 'needs_attention' | 'not_applicable';

export type MaintenanceBaselineEntry = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehicleId: Uuid;
    itemKey: string;
    label: string;
    status: MaintenanceHistoryStatus;
    notes: string | null;
  }
>;

export type SaveMaintenanceBaselineEntryInput = Readonly<{
  itemKey: string;
  label: string;
  status: MaintenanceHistoryStatus;
  notes?: string;
}>;

export interface MaintenanceBaselineService {
  listBaseline(
    vehicleId: Uuid,
  ): Promise<ServiceResult<readonly MaintenanceBaselineEntry[]>>;
  saveBaselineEntry(
    vehicleId: Uuid,
    input: SaveMaintenanceBaselineEntryInput,
  ): Promise<ServiceResult<MaintenanceBaselineEntry>>;
}

export type MaintenanceOrigin =
  | 'manufacturer'
  | 'motorsport'
  | 'modification_related'
  | 'platform_knowledge'
  | 'user_custom';

export type MaintenanceSchedule = Readonly<{
  mode: 'manual' | 'interval';
  mileage?: Readonly<{ amount: number; unit: MileageUnit }>;
  elapsedTime?: Readonly<{ amount: number; unit: 'days' | 'months' }>;
  eventCount?: number;
}>;

export type MaintenanceRuleSnapshot = Readonly<{
  version: number;
  origin: MaintenanceOrigin;
  source: Readonly<{ label: string; url: string | null; version: string }>;
  sourceSchedule: MaintenanceSchedule;
  schedule: MaintenanceSchedule;
}>;

export type MaintenanceRule = Readonly<
  EntityTimestamps &
    MaintenanceRuleSnapshot & {
      id: Uuid;
      vehicleId: Uuid;
      baselineEntryId: Uuid | null;
      componentId: Uuid | null;
      title: string;
      kind: 'service' | 'inspection';
      archivedAt: UtcTimestamp | null;
    }
>;

export type MaintenanceLastService = Readonly<{
  completedAt: UtcTimestamp | null;
  completedOn: string | null;
  mileage: number | null;
  mileageUnit: MileageUnit | null;
  notes: string | null;
}>;

export type MaintenanceInstance = Readonly<
  EntityTimestamps & {
    id: Uuid;
    ruleId: Uuid;
    ruleSnapshot: MaintenanceRuleSnapshot;
    status: 'pending' | 'completed' | 'canceled';
    lastService: MaintenanceLastService;
    manualDue: boolean;
    completedAt: UtcTimestamp | null;
    workRecordId: Uuid | null;
    inspectionOutcome: 'good' | 'monitor' | 'needs_attention' | null;
  }
>;

export type MaintenanceItem = Readonly<{
  rule: MaintenanceRule;
  instance: MaintenanceInstance;
  latestInspection: MaintenanceInspectionObservation | null;
}>;

export type MaintenanceInspectionOutcome =
  'good' | 'monitor' | 'needs_attention';
export type MaintenanceInspectionObservation = Readonly<{
  id: Uuid;
  instanceId: Uuid;
  ruleId: Uuid;
  vehicleId: Uuid;
  ruleTitle: string;
  ruleSnapshot: MaintenanceRuleSnapshot;
  observedAt: UtcTimestamp;
  observedOn: string;
  mileage: number;
  mileageUnit: MileageUnit;
  outcome: MaintenanceInspectionOutcome;
  notes: string | null;
}>;

export type CreateMaintenanceRuleInput = Readonly<{
  requestId?: Uuid;
  title: string;
  kind: MaintenanceRule['kind'];
  componentId?: Uuid;
  origin: MaintenanceOrigin;
  source: MaintenanceRuleSnapshot['source'];
  schedule: MaintenanceSchedule;
}>;

export type CompleteMaintenanceInput = Readonly<{
  completionId: Uuid;
  mileage: number;
  mileageUnit: MileageUnit;
  inspectionOutcome: MaintenanceInspectionOutcome | null;
  installedVehiclePartIds?: readonly Uuid[];
  // Consumables are recorded as work notes, without a separate stock inventory.
  notes?: string;
}>;

export interface MaintenanceService {
  completeMaintenance(
    instanceId: Uuid,
    input: CompleteMaintenanceInput,
  ): Promise<ServiceResult<WorkRecordDetail>>;
  createRule(
    vehicleId: Uuid,
    input: CreateMaintenanceRuleInput,
  ): Promise<ServiceResult<MaintenanceItem>>;
  listInstances(
    vehicleId: Uuid,
  ): Promise<ServiceResult<readonly MaintenanceItem[]>>;
  getMaintenanceStatus(
    vehicleId: Uuid,
    upcoming?: MaintenanceCalculationContext['upcoming'],
  ): Promise<ServiceResult<readonly MaintenanceStatusItem[]>>;
  recordInspectionObservation(
    instanceId: Uuid,
    observationId: Uuid,
    outcome: MaintenanceInspectionOutcome,
    notes?: string,
  ): Promise<ServiceResult<MaintenanceInspectionObservation>>;
  getInspectionObservation(
    observationId: Uuid,
  ): Promise<ServiceResult<MaintenanceInspectionObservation>>;
  recordPreviousService(
    instanceId: Uuid,
    input: RecordPreviousMaintenanceServiceInput,
  ): Promise<ServiceResult<MaintenanceItem>>;
  overrideSchedule(
    instanceId: Uuid,
    schedule: MaintenanceSchedule,
  ): Promise<ServiceResult<MaintenanceItem>>;
}

export type RecordPreviousMaintenanceServiceInput = Readonly<{
  completedOn: string | null;
  mileage: number | null;
  mileageUnit: MileageUnit | null;
  notes?: string;
}>;

export type MaintenanceStatusItem = Readonly<
  MaintenanceItem & { assessment: MaintenanceAssessment }
>;

export type MaintenanceDueState =
  'unknown' | 'current' | 'upcoming' | 'due' | 'overdue';

export type MaintenanceTriggerAssessment = Readonly<{
  trigger: 'mileage' | 'time' | 'events' | 'manual';
  status: MaintenanceDueState;
  reason: string;
  dueAt?: UtcTimestamp;
  dueMileage?: Readonly<{ amount: number; unit: MileageUnit }>;
  completedEventCount?: number;
}>;

export type MaintenanceAssessment = Readonly<{
  status: MaintenanceDueState | 'not_applicable' | 'completed' | 'canceled';
  triggers: readonly MaintenanceTriggerAssessment[];
  reasons: readonly string[];
}>;

export type MaintenanceCalculationContext = Readonly<{
  vehicleId: Uuid;
  currentComponentIds: readonly Uuid[];
  now: UtcTimestamp;
  mileage: Readonly<{ amount: number; unit: MileageUnit }> | null;
  // Supply actual completed motorsport Event/usage records, never an estimated count.
  completedEvents:
    | readonly Readonly<{
        id: Uuid;
        vehicleId: Uuid;
        completedAt: UtcTimestamp;
      }>[]
    | null;
  upcoming?: Readonly<{ mileage?: number; days?: number; events?: number }>;
}>;
