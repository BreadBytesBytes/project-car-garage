import type {
  MaintenanceAssessment,
  MaintenanceCalculationContext,
  MaintenanceDueState,
  MaintenanceItem,
  MaintenanceSchedule,
  MaintenanceTriggerAssessment,
  MaintenanceStatusItem,
} from './maintenance';
import type { Vehicle } from './vehicle';
import type {
  EventType,
  EventPhase,
  EventDetail,
  EventPreparation,
} from './event';
import type { Issue } from './issue';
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
  Task,
} from './task';
import type { WorkPlanReadiness, WorkPlanTask } from './workPlan';
import type {
  NotificationPreferences,
  NotificationPreset,
  GarageReminder,
  ReminderContext,
  ReminderDestination,
  ReminderCategory,
} from './reminder';
import type { CalendarSource } from './calendar';
import type {
  KnowledgeApplicability,
  KnowledgeContext,
  KnowledgeMatch,
} from './knowledge';

declare const uuidBrand: unique symbol;
declare const utcTimestampBrand: unique symbol;

export type Uuid = string & { readonly [uuidBrand]: true };
export type * from './reminder';
export type * from './calendar';
export type * from './knowledge';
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
export type * from './event';
export type * from './inbox';
export type * from './attachment';
export type * from './issue';
export type * from './task';
export type * from './workPlan';
export type * from './part';
export type * from './history';
export type * from './search';

const maxInterval = 2147483647;
const dayMilliseconds = 86400000;
const isCount = (value: unknown, minimum = 0): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= minimum &&
  value <= maxInterval;

export function isValidMaintenanceSchedule(
  value: unknown,
): value is MaintenanceSchedule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const schedule = value as Record<string, unknown>;
  if (
    Object.keys(schedule).some(
      (key) => !['mode', 'mileage', 'elapsedTime', 'eventCount'].includes(key),
    )
  )
    return false;
  const triggers = ['mileage', 'elapsedTime', 'eventCount'].filter(
    (key) => key in schedule,
  );
  if (schedule.mode === 'manual') return triggers.length === 0;
  if (schedule.mode !== 'interval' || triggers.length === 0) return false;
  for (const key of ['mileage', 'elapsedTime']) {
    if (!(key in schedule)) continue;
    const interval = schedule[key];
    if (!interval || typeof interval !== 'object' || Array.isArray(interval))
      return false;
    const { amount, unit } = interval as Record<string, unknown>;
    if (
      Object.keys(interval).length !== 2 ||
      !isCount(amount, 1) ||
      typeof unit !== 'string' ||
      !(key === 'mileage' ? ['mi', 'km'] : ['days', 'months']).includes(unit) ||
      (key === 'elapsedTime' && amount > (unit === 'months' ? 120000 : 3650000))
    )
      return false;
  }
  return !('eventCount' in schedule) || isCount(schedule.eventCount, 1);
}

function intervalState(
  remaining: number,
  warning: number,
): MaintenanceDueState {
  if (remaining < 0) return 'overdue';
  if (remaining === 0) return 'due';
  return remaining <= warning ? 'upcoming' : 'current';
}

function addElapsedTime(
  timestamp: string,
  interval: NonNullable<MaintenanceSchedule['elapsedTime']>,
) {
  const date = new Date(timestamp);
  if (interval.unit === 'days')
    return new Date(date.getTime() + interval.amount * dayMilliseconds);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + interval.amount);
  const lastDay = new Date(date.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(originalDay, lastDay.getUTCDate()));
  return date;
}

export function evaluateMaintenance(
  item: MaintenanceItem,
  context: MaintenanceCalculationContext,
): ServiceResult<MaintenanceAssessment> {
  const { rule, instance } = item;
  const schedule = instance.ruleSnapshot.schedule;
  const { lastService } = instance;
  const warning = context.upcoming ?? {};
  const invalid = () =>
    serviceFailure('VALIDATION', 'Check the maintenance calculation inputs.');
  const now = parseUtcTimestamp(context.now);
  if (
    !now.ok ||
    rule.vehicleId !== context.vehicleId ||
    instance.ruleId !== rule.id ||
    !isValidMaintenanceSchedule(schedule) ||
    Object.values(warning).some((value) => !isCount(value)) ||
    (context.mileage !== null &&
      (!isCount(context.mileage.amount) ||
        !['mi', 'km'].includes(context.mileage.unit))) ||
    (lastService.mileage !== null && !isCount(lastService.mileage)) ||
    (lastService.mileage === null) !== (lastService.mileageUnit === null) ||
    (lastService.mileageUnit !== null &&
      !['mi', 'km'].includes(lastService.mileageUnit))
  )
    return invalid();
  const nowMilliseconds = Date.parse(now.data);
  if (
    lastService.completedAt !== null &&
    (!parseUtcTimestamp(lastService.completedAt).ok ||
      Date.parse(lastService.completedAt) > nowMilliseconds)
  )
    return invalid();
  if (
    context.completedEvents?.some(
      (event) => !parseUtcTimestamp(event.completedAt).ok,
    )
  )
    return invalid();

  if (instance.status !== 'pending')
    return serviceSuccess({
      status: instance.status,
      triggers: [],
      reasons: [instance.status === 'completed' ? 'Completed.' : 'Canceled.'],
    });
  if (
    rule.archivedAt !== null ||
    (rule.componentId !== null &&
      !context.currentComponentIds.includes(rule.componentId))
  )
    return serviceSuccess({
      status: 'not_applicable',
      triggers: [],
      reasons: ['The rule is archived or its component is no longer current.'],
    });

  const triggers: MaintenanceTriggerAssessment[] = [];
  const inspectionAttention =
    item.latestInspection?.outcome === 'needs_attention';
  if (schedule.mode === 'manual' || instance.manualDue || inspectionAttention) {
    triggers.push({
      trigger: 'manual',
      status:
        instance.manualDue || inspectionAttention
          ? 'due'
          : lastService.completedAt === null && lastService.mileage === null
            ? 'unknown'
            : 'current',
      reason: inspectionAttention
        ? 'The latest inspection observation needs attention; no diagnosis is assumed.'
        : instance.manualDue
          ? 'Explicitly marked as needing attention.'
          : 'Manual schedule; no interval-based overdue date.',
    });
  }
  if (schedule.mileage) {
    const interval = schedule.mileage;
    if (lastService.mileage === null || context.mileage === null) {
      triggers.push({
        trigger: 'mileage',
        status: 'unknown',
        reason: 'Last-service or current mileage is unknown.',
      });
    } else {
      const convert = (amount: number, unit: 'mi' | 'km') =>
        unit === interval.unit
          ? amount
          : unit === 'mi'
            ? amount * 1.609344
            : amount / 1.609344;
      const baseline = convert(lastService.mileage, lastService.mileageUnit!);
      const current = convert(context.mileage.amount, context.mileage.unit);
      const remaining = baseline + interval.amount - current;
      triggers.push({
        trigger: 'mileage',
        status:
          current < baseline
            ? 'unknown'
            : intervalState(
                Math.abs(remaining) < 1e-8 ? 0 : remaining,
                warning.mileage ?? 0,
              ),
        reason:
          current < baseline
            ? 'Current mileage is below the recorded service mileage.'
            : `Every ${interval.amount} ${interval.unit} since recorded service.`,
        dueMileage: { amount: baseline + interval.amount, unit: interval.unit },
      });
    }
  }
  if (schedule.elapsedTime) {
    if (lastService.completedAt === null) {
      triggers.push({
        trigger: 'time',
        status: 'unknown',
        reason: 'Last-service date is unknown.',
      });
    } else {
      const due = addElapsedTime(lastService.completedAt, schedule.elapsedTime);
      if (Number.isNaN(due.getTime())) return invalid();
      const dueTimestamp = parseUtcTimestamp(due.toISOString());
      if (!dueTimestamp.ok) return invalid();
      triggers.push({
        trigger: 'time',
        status: intervalState(
          due.getTime() - nowMilliseconds,
          (warning.days ?? 0) * dayMilliseconds,
        ),
        reason: `Every ${schedule.elapsedTime.amount} ${schedule.elapsedTime.unit} since recorded service.`,
        dueAt: dueTimestamp.data as UtcTimestamp,
      });
    }
  }
  if (schedule.eventCount !== undefined) {
    if (lastService.completedAt === null || context.completedEvents === null) {
      triggers.push({
        trigger: 'events',
        status: 'unknown',
        reason:
          'Service date or completed motorsport Event records are unknown.',
      });
    } else {
      const count = new Set(
        context.completedEvents
          .filter(
            (event) =>
              event.vehicleId === rule.vehicleId &&
              Date.parse(event.completedAt) >
                Date.parse(lastService.completedAt!) &&
              Date.parse(event.completedAt) <= nowMilliseconds,
          )
          .map((event) => event.id),
      ).size;
      triggers.push({
        trigger: 'events',
        status: intervalState(schedule.eventCount - count, warning.events ?? 0),
        reason: `${count} completed motorsport Events since recorded service; interval ${schedule.eventCount}.`,
        completedEventCount: count,
      });
    }
  }
  // Any confirmed due trigger wins; otherwise missing evidence prevents claiming current.
  const status =
    (['overdue', 'due', 'unknown', 'upcoming', 'current'] as const).find(
      (candidate) => triggers.some((trigger) => trigger.status === candidate),
    ) ?? 'unknown';
  return serviceSuccess({
    status,
    triggers,
    reasons: triggers.map((trigger) => trigger.reason),
  });
}

export function describeMaintenanceSchedule(
  schedule: MaintenanceSchedule,
): string {
  if (schedule.mode === 'manual') return 'Manual service or inspection';
  return [
    schedule.mileage && `${schedule.mileage.amount} ${schedule.mileage.unit}`,
    schedule.elapsedTime &&
      `${schedule.elapsedTime.amount} ${schedule.elapsedTime.unit}`,
    schedule.eventCount !== undefined &&
      `${schedule.eventCount} completed motorsport Events`,
  ]
    .filter(Boolean)
    .map((interval) => `Every ${interval}`)
    .join(' or ');
}

export const maintenanceStatusLabels: Readonly<
  Record<MaintenanceAssessment['status'], string>
> = {
  overdue: 'Overdue',
  due: 'Due',
  upcoming: 'Upcoming',
  current: 'Current',
  unknown: 'Unknown history',
  not_applicable: 'Not applicable',
  completed: 'Completed',
  canceled: 'Canceled',
};
export const inspectionOutcomeLabels = {
  good: 'Good',
  monitor: 'Monitor',
  needs_attention: 'Needs Attention',
} as const;
export const eventTypeLabels: Readonly<Record<EventType, string>> = {
  autocross: 'Autocross',
  track_day: 'Track Day',
  drift: 'Drift',
  drag: 'Drag',
  road_racing: 'Road Racing',
  show_meet: 'Show/Meet',
  other: 'Other',
};
export const eventPhaseLabels: Readonly<Record<EventPhase, string>> = {
  prepare_now: 'Prepare now',
  week_before: 'Week before',
  day_before: 'Day before',
  event_day: 'Event day',
  post_event: 'After the event',
};
export function groupMaintenanceStatusItems(
  items: readonly MaintenanceStatusItem[],
) {
  return (
    [
      'overdue',
      'due',
      'upcoming',
      'current',
      'unknown',
      'not_applicable',
    ] as const
  )
    .map((status) => ({
      status,
      label: maintenanceStatusLabels[status],
      items: items.filter((item) => item.assessment.status === status),
    }))
    .filter((group) => group.items.length > 0);
}

export function buildEventPreparation(
  detail: EventDetail,
  tasks: readonly Task[],
  maintenance: readonly MaintenanceStatusItem[],
  issues: readonly Issue[],
  parts: readonly VehiclePartDetail[],
): EventPreparation {
  const vehicleId = detail.event.vehicleId;
  const vehicleTasks = tasks.filter((task) => task.vehicleId === vehicleId);
  const confirmed = detail.items.filter(
    (item) => item.source === 'task' && item.isBlocker,
  );
  const confirmedIds = new Set(confirmed.map((item) => item.sourceEntityId));
  const taskRank = (task: Task) =>
    confirmedIds.has(task.id) ? 0 : task.eventId === detail.event.id ? 1 : 2;
  const priorityRank = {
    urgent: 0,
    before_next_event: 1,
    soon: 2,
    whenever: 3,
  };
  const scopedMaintenance = maintenance.filter(
    (item) => item.rule.vehicleId === vehicleId,
  );
  return {
    detail,
    tasks: vehicleTasks
      .filter((task) => !['completed', 'canceled'].includes(task.status))
      .sort(
        (a, b) =>
          taskRank(a) - taskRank(b) ||
          priorityRank[a.priority] - priorityRank[b.priority] ||
          a.id.localeCompare(b.id),
      ),
    blockers: confirmed.flatMap((item) => {
      const task = vehicleTasks.find((task) => task.id === item.sourceEntityId);
      // Canceling a confirmed Task does not prove its required work was completed.
      return task?.status === 'completed'
        ? []
        : [
            {
              taskId: item.sourceEntityId!,
              title: task?.title ?? item.title,
              status: task?.status ?? 'unavailable',
            },
          ];
    }),
    maintenance: scopedMaintenance.filter((item) =>
      ['due', 'overdue'].includes(item.assessment.status),
    ),
    unknownMaintenanceCount: scopedMaintenance.filter(
      (item) => item.assessment.status === 'unknown',
    ).length,
    issues: issues.filter(
      (issue) =>
        issue.vehicleId === vehicleId &&
        !['resolved', 'dismissed'].includes(issue.status),
    ),
    parts: parts.filter(
      (part) =>
        part.vehiclePart.vehicleId === vehicleId &&
        ['owned', 'ordered'].includes(part.vehiclePart.status),
    ),
    remainingChecklistCount: detail.items.filter(
      (item) =>
        item.source !== 'task' &&
        item.status === 'pending' &&
        item.phase !== 'post_event',
    ).length,
  };
}

export function notificationPreset(
  preset: NotificationPreset,
): NotificationPreferences {
  return {
    preset,
    maintenance: preset === 'normal' || preset === 'detailed',
    events: preset !== 'off',
    blockers: preset === 'normal' || preset === 'detailed',
    work: preset !== 'off',
  };
}
export function buildReminderPlan(
  ownerId: Uuid,
  preferences: NotificationPreferences,
  context: ReminderContext,
  maintenance: readonly Readonly<{
    vehicleId: Uuid;
    items: readonly MaintenanceStatusItem[];
  }>[],
): readonly GarageReminder[] {
  if (preferences.preset === 'off') return [];
  const requests: GarageReminder[] = [];
  const now = Date.parse(context.now),
    horizon = now + 30 * dayMilliseconds;
  const add = (
    category: ReminderCategory,
    entityId: Uuid,
    slot: string,
    fireAt: string,
    body: string,
  ) => {
    const at = Date.parse(fireAt);
    if (!Number.isFinite(at) || at <= now || at > horizon) return;
    requests.push({
      identifier: ['garage', ownerId, category, entityId, slot].join(':'),
      ownerId,
      category,
      entityId,
      fireAt: new Date(at).toISOString(),
      body,
    });
  };
  for (const event of context.events) {
    if (preferences.events) {
      if (preferences.preset === 'detailed')
        add(
          'events',
          event.id,
          'week',
          event.weekAt,
          'Review your upcoming Event preparation.',
        );
      add(
        'events',
        event.id,
        'before',
        event.beforeAt,
        'An Event is tomorrow. Review its preparation.',
      );
      if (preferences.preset !== 'minimal')
        add(
          'events',
          event.id,
          'day',
          event.dayAt,
          'Open your Event Day checklist and observations.',
        );
    }
    if (
      preferences.blockers &&
      event.blockerCount > 0 &&
      Date.parse(context.nextMorningAt) <= Date.parse(event.dayAt)
    )
      add(
        'blockers',
        event.id,
        'review',
        context.nextMorningAt,
        'Review unresolved confirmed Event blockers.',
      );
  }
  if (preferences.work)
    for (const plan of context.workPlans)
      add(
        'work',
        plan.id,
        'day',
        plan.dayAt,
        'A dated Work Plan is scheduled. Review its current readiness.',
      );
  if (preferences.maintenance)
    for (const vehicle of maintenance) {
      const times = vehicle.items
        .flatMap((item) => {
          if (item.instance.status !== 'pending') return [];
          if (['due', 'overdue'].includes(item.assessment.status))
            return [context.nextMorningAt];
          if (
            item.assessment.status === 'unknown' ||
            item.assessment.status === 'not_applicable'
          )
            return [];
          return item.assessment.triggers.flatMap((trigger) =>
            trigger.trigger === 'time' &&
            trigger.dueAt &&
            Date.parse(trigger.dueAt) > now
              ? [trigger.dueAt]
              : [],
          );
        })
        .sort((a, b) => Date.parse(a) - Date.parse(b));
      if (times[0])
        add(
          'maintenance',
          vehicle.vehicleId,
          'review',
          times[0],
          'Maintenance needs review. Open its recorded facts and Why view.',
        );
    }
  const unique = new Map<string, GarageReminder>();
  for (const request of requests) {
    const key = [
      request.category === 'blockers' ? 'events' : request.category,
      request.entityId,
      request.fireAt,
    ].join(':');
    if (!unique.has(key) || request.category === 'blockers')
      unique.set(key, request);
  }
  return [...unique.values()]
    .sort(
      (a, b) =>
        Date.parse(a.fireAt) - Date.parse(b.fireAt) ||
        a.identifier.localeCompare(b.identifier),
    )
    .slice(0, 48);
}
export function reminderDestination(
  data: unknown,
  ownerId: string,
): ReminderDestination | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  if (
    payload.app !== 'project-car-garage' ||
    payload.ownerId !== ownerId ||
    typeof payload.entityId !== 'string' ||
    !parseUuid(payload.entityId).ok
  )
    return null;
  const id = payload.entityId as Uuid;
  if (payload.category === 'events' || payload.category === 'blockers')
    return { pathname: '/events/[eventId]', params: { eventId: id } };
  if (payload.category === 'work')
    return { pathname: '/work-plans/[workPlanId]', params: { workPlanId: id } };
  if (payload.category === 'maintenance')
    return {
      pathname: '/vehicles/[vehicleId]/maintenance',
      params: { vehicleId: id },
    };
  return null;
}

export function calendarDates(source: CalendarSource) {
  const parsed = parseUtcTimestamp(source.on + 'T00:00:00Z');
  if (
    !parsed.ok ||
    !/^\d{4}-\d{2}-\d{2}$/.test(source.on) ||
    source.on > '9999-12-30' ||
    !['event', 'work_plan'].includes(source.kind) ||
    !parseUuid(source.id).ok ||
    !source.title.trim() ||
    source.title.length > 200
  )
    return serviceFailure(
      'VALIDATION',
      'Choose a valid dated Event or Work Plan.',
    );
  const next = new Date(parsed.data);
  next.setUTCDate(next.getUTCDate() + 1);
  return serviceSuccess({
    start: source.on,
    end: next.toISOString().slice(0, 10),
  });
}
export function calendarFile(source: CalendarSource, now: string) {
  const dates = calendarDates(source);
  if (!dates.ok) return dates;
  if (!parseUtcTimestamp(now).ok)
    return serviceFailure('VALIDATION', 'Invalid calendar export time.');
  const escape = (value: string) =>
    value
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n|\r/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Project Car Garage//Garage V1//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + source.kind + '-' + source.id + '@project-car-garage.local',
    'DTSTAMP:' +
      new Date(now)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z'),
    'DTSTART;VALUE=DATE:' + dates.data.start.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + dates.data.end.replaceAll('-', ''),
    'SUMMARY:' + escape(source.title),
  ];
  if (source.venue) lines.push('LOCATION:' + escape(source.venue));
  if (source.url && /^https?:\/\/[^\s]+$/.test(source.url))
    lines.push('URL:' + source.url);
  const notes = [
    source.notes,
    source.url,
    'project-car-garage://' +
      (source.kind === 'event' ? 'events/' : 'work-plans/') +
      source.id,
  ]
    .filter(Boolean)
    .join('\n\n');
  lines.push('DESCRIPTION:' + escape(notes), 'END:VEVENT', 'END:VCALENDAR');
  const encoder = new TextEncoder();
  const folded = lines.map((line) => {
    let bytes = 0,
      result = '';
    for (const character of line) {
      const size = encoder.encode(character).length;
      if (bytes + size > 75) {
        result += '\r\n ';
        bytes = 1;
      }
      result += character;
      bytes += size;
    }
    return result;
  });
  return serviceSuccess(folded.join('\r\n') + '\r\n');
}

export function resolveKnowledgeApplicability(
  rules: readonly KnowledgeApplicability[],
  context: KnowledgeContext,
): KnowledgeMatch | null {
  const normalize = (value: string) =>
    value
      .normalize('NFKC')
      .trim()
      .toLocaleLowerCase('en-US')
      .replace(/\s+/g, ' ');
  const same = (a: string | null, b: string) =>
    a !== null && normalize(a) === normalize(b);
  const groups = new Map<string, KnowledgeApplicability[]>();
  for (const rule of rules)
    groups.set(rule.group, [...(groups.get(rule.group) ?? []), rule]);
  const rank = { exact: 3, likely: 2, related: 1 };
  let best: KnowledgeMatch | null = null;
  for (const clauses of groups.values()) {
    const reasons: string[] = [];
    let level: KnowledgeMatch['level'] = 'exact',
      matches = true;
    for (const rule of clauses) {
      if (
        (rule.yearFrom !== null && context.vehicle.year < rule.yearFrom) ||
        (rule.yearTo !== null && context.vehicle.year > rule.yearTo)
      ) {
        matches = false;
        break;
      }
      const maker = (value: string | null) =>
        rule.manufacturer === null || same(value, rule.manufacturer);
      let found = false;
      if (rule.dimension === 'platform')
        found =
          same(context.vehicle.model, rule.value) &&
          maker(context.vehicle.make);
      else if (rule.dimension === 'usage')
        found =
          rule.manufacturer === null &&
          context.configuration.usageProfiles.some((profile) =>
            same(profile.usageMode, rule.value),
          );
      else if (rule.dimension === 'modification')
        found = context.configuration.modifications.some(
          (mod) =>
            mod.status === 'installed' &&
            (same(mod.name, rule.value) || same(mod.category, rule.value)) &&
            maker(mod.manufacturer),
        );
      else
        found = context.configuration.components.some(
          (component) =>
            component.isCurrent &&
            component.componentType === rule.dimension &&
            maker(component.manufacturer) &&
            [component.family, component.model, component.variant].some(
              (value) => same(value, rule.value),
            ),
        );
      if (!found) {
        matches = false;
        break;
      }
      reasons.push(
        `${rule.dimension}: ${rule.value}${rule.manufacturer ? ' (' + rule.manufacturer + ')' : ''}${rule.yearFrom !== null || rule.yearTo !== null ? ' · vehicle year ' + context.vehicle.year : ''}`,
      );
      if (rank[rule.level] < rank[level]) level = rule.level;
    }
    if (matches && (!best || rank[level] > rank[best.level]))
      best = { level, reasons };
  }
  return best;
}
