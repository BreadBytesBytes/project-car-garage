import type { Vehicle } from './vehicle';
import type {
  PartLifecycleStatus,
  RetailerOffer,
  RetailerOfferCostSummary,
  VehiclePartDetail,
  VehiclePartGroup,
} from './part';
import type {
  TaskBlockerType,
  TaskReadiness,
  TaskReadinessInput,
} from './task';
import type { WorkPlanReadiness, WorkPlanTask } from './workPlan';

declare const uuidBrand: unique symbol;
declare const utcTimestampBrand: unique symbol;

export type Uuid = string & { readonly [uuidBrand]: true };
export type UtcTimestamp = string & {
  readonly [utcTimestampBrand]: true;
};

export type EntityTimestamps = Readonly<{
  createdAt: UtcTimestamp;
  updatedAt: UtcTimestamp;
}>;

export type ArchiveState = Readonly<{
  archivedAt: UtcTimestamp | null;
}>;

export type ServiceErrorCode =
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAVAILABLE'
  | 'UNEXPECTED';

export type ServiceError = Readonly<{
  code: ServiceErrorCode;
  message: string;
  field?: string;
}>;

export type ServiceResult<T> =
  | Readonly<{ ok: true; data: T }>
  | Readonly<{ ok: false; error: ServiceError }>;

export function serviceSuccess<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

export function serviceFailure(
  code: ServiceErrorCode,
  message: string,
  field?: string,
): ServiceResult<never> {
  return {
    ok: false,
    error: { code, message, ...(field ? { field } : {}) },
  };
}

export interface ReadRepository<TEntity, TQuery> {
  findById(id: Uuid): Promise<ServiceResult<TEntity | null>>;
  query(input: TQuery): Promise<ServiceResult<readonly TEntity[]>>;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseUuid(input: string, field = 'id'): ServiceResult<Uuid> {
  const value = input.trim();
  return uuidPattern.test(value)
    ? serviceSuccess(value as Uuid)
    : serviceFailure('VALIDATION', 'Enter a valid UUID.', field);
}

const utcTimestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|\+00:00)$/i;

export function parseUtcTimestamp(
  input: string,
  field = 'timestamp',
): ServiceResult<UtcTimestamp> {
  const match = utcTimestampPattern.exec(input);
  const date = new Date(input);

  if (
    !match ||
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() + 1 !== Number(match[2]) ||
    date.getUTCDate() !== Number(match[3]) ||
    date.getUTCHours() !== Number(match[4]) ||
    date.getUTCMinutes() !== Number(match[5]) ||
    date.getUTCSeconds() !== Number(match[6])
  ) {
    return serviceFailure('VALIDATION', 'Enter a valid UTC timestamp.', field);
  }

  return serviceSuccess(date.toISOString() as UtcTimestamp);
}

export function toUtcTimestamp(date: Date): ServiceResult<UtcTimestamp> {
  return Number.isNaN(date.getTime())
    ? serviceFailure('VALIDATION', 'Enter a valid date.', 'date')
    : serviceSuccess(date.toISOString() as UtcTimestamp);
}

export function isValidTimeZone(timeZone: string) {
  if (!timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

export type GarageVehicleSummary = Readonly<{
  vehicle: Vehicle;
  safetyAttentionCount: number;
  eventBlockerCount: number;
  dueMaintenanceCount: number;
  highPriorityWorkCount: number;
  readyPartCount: number;
  upcomingEventCount: number;
}>;

const attentionKeys: readonly (keyof Pick<
  GarageVehicleSummary,
  | 'safetyAttentionCount'
  | 'eventBlockerCount'
  | 'dueMaintenanceCount'
  | 'highPriorityWorkCount'
  | 'readyPartCount'
>)[] = [
  'safetyAttentionCount',
  'eventBlockerCount',
  'dueMaintenanceCount',
  'highPriorityWorkCount',
  'readyPartCount',
];

export function sortGarageVehicleSummaries(
  summaries: readonly GarageVehicleSummary[],
) {
  return [...summaries].sort((left, right) => {
    for (const key of attentionKeys) {
      const difference = right[key] - left[key];
      if (difference !== 0) return difference;
    }
    return (
      left.vehicle.createdAt.localeCompare(right.vehicle.createdAt) ||
      left.vehicle.id.localeCompare(right.vehicle.id)
    );
  });
}

const blockerLabels: Readonly<Record<TaskBlockerType, string>> = {
  waiting_for_part: 'Waiting for a Part.',
  tool: 'Waiting for a tool.',
  research: 'Research is still needed.',
  task: 'Waiting for another Task.',
  unexpected_issue: 'An unexpected Issue is blocking the Task.',
  time: 'Waiting for available time.',
  other: 'A recorded blocker is still active.',
};

export function evaluateTaskReadiness(
  input: TaskReadinessInput,
): TaskReadiness {
  const reasons = input.activeBlockers.map(
    (blocker) => blocker.details?.trim() || blockerLabels[blocker.type],
  );
  for (const dependency of input.dependencies) {
    if (dependency.status !== 'completed') {
      reasons.push(`Waiting for Task: ${dependency.title}.`);
    }
  }
  for (const part of input.requiredParts) {
    if (part.state !== 'owned' && part.state !== 'installed') {
      reasons.push(
        `Required Part not ready: ${part.name} (${part.state.replaceAll('_', ' ')}).`,
      );
    }
  }
  return { status: reasons.length === 0 ? 'ready' : 'blocked', reasons };
}

export function evaluateWorkPlanReadiness(
  tasks: readonly WorkPlanTask[],
): WorkPlanReadiness {
  const reasons = tasks
    .filter(({ task }) => task.status === 'blocked')
    .map(({ task }) => `${task.title} is Blocked.`);
  if (tasks.length === 0) reasons.push('Add at least one Task.');
  return { status: reasons.length === 0 ? 'ready' : 'blocked', reasons };
}

export const PART_LIFECYCLE_GROUPS: readonly Readonly<{
  status: PartLifecycleStatus;
  label: string;
}>[] = [
  { status: 'owned', label: 'Ready to Install' },
  { status: 'ordered', label: 'Ordered' },
  { status: 'researching', label: 'Researching' },
  { status: 'wanted', label: 'Wanted' },
  { status: 'installed', label: 'Installed' },
  { status: 'removed', label: 'Removed' },
  { status: 'returned', label: 'Returned' },
  { status: 'sold', label: 'Sold' },
  { status: 'canceled', label: 'Canceled' },
];

export function groupVehicleParts(
  items: readonly VehiclePartDetail[],
): readonly VehiclePartGroup[] {
  return PART_LIFECYCLE_GROUPS.map((group) => ({
    ...group,
    items: items.filter(
      ({ vehiclePart }) => vehiclePart.status === group.status,
    ),
  })).filter((group) => group.items.length > 0);
}

export function summarizeRetailerOfferCost(
  offer: Pick<
    RetailerOffer,
    'itemPrice' | 'shippingPrice' | 'estimatedTax' | 'fees'
  >,
): RetailerOfferCostSummary {
  const components = [
    ['item price', offer.itemPrice],
    ['shipping', offer.shippingPrice],
    ['tax', offer.estimatedTax],
    ['fees', offer.fees],
  ] as const;
  const known = components.filter(([, amount]) => amount !== null);
  const knownCost =
    known.length === 0
      ? null
      : known.reduce((total, [, amount]) => total + (amount ?? 0), 0);
  const missingComponents = components
    .filter(([, amount]) => amount === null)
    .map(([name]) => name);
  return {
    knownCost,
    deliveredCost: missingComponents.length === 0 ? knownCost : null,
    missingComponents,
  };
}

export type * from './vehicle';
export type * from './maintenance';
export type * from './inbox';
export type * from './attachment';
export type * from './issue';
export type * from './task';
export type * from './workPlan';
export type * from './part';
export type * from './history';
