import {
  isValidMaintenanceSchedule,
  evaluateMaintenance,
  parseUtcTimestamp,
  serviceFailure,
  serviceSuccess,
  type CreateMaintenanceRuleInput,
  type CompleteMaintenanceInput,
  type MaintenanceInstance,
  type MaintenanceItem,
  type MaintenanceRule,
  type MaintenanceService,
  type MaintenanceCalculationContext,
  type RecordPreviousMaintenanceServiceInput,
  type MaintenanceSchedule,
  type MaintenanceStatusItem,
  type MaintenanceInspectionObservation,
  type MaintenanceInspectionOutcome,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestReminderRefresh } from './reminderRefresh.ts';
import { mapWorkRecordDetail, type WorkRecordDetailRow } from './history.ts';

type RuleRow = {
  id: Uuid;
  vehicle_id: Uuid;
  baseline_entry_id: Uuid | null;
  component_id: Uuid | null;
  title: string;
  kind: MaintenanceRule['kind'];
  origin: MaintenanceRule['origin'];
  source_label: string;
  source_url: string | null;
  source_version: string;
  source_schedule: MaintenanceRule['sourceSchedule'];
  schedule: MaintenanceRule['schedule'];
  version: number;
  archived_at: UtcTimestamp | null;
  created_at: UtcTimestamp;
  updated_at: UtcTimestamp;
};
type InstanceRow = {
  id: Uuid;
  rule_id: Uuid;
  rule_snapshot: MaintenanceInstance['ruleSnapshot'];
  status: MaintenanceInstance['status'];
  last_service_at: UtcTimestamp | null;
  last_service_on: string | null;
  last_service_notes: string | null;
  last_service_mileage: number | null;
  last_service_mileage_unit: MaintenanceInstance['lastService']['mileageUnit'];
  manual_due: boolean;
  completed_at: UtcTimestamp | null;
  work_record_id: Uuid | null;
  inspection_outcome: MaintenanceInstance['inspectionOutcome'];
  created_at: UtcTimestamp;
  updated_at: UtcTimestamp;
};

function mapItem({
  rule,
  instance,
  latest_inspection,
}: {
  rule: RuleRow;
  instance: InstanceRow;
  latest_inspection?: MaintenanceInspectionObservation | null;
}): MaintenanceItem {
  return {
    latestInspection: latest_inspection ?? null,
    rule: {
      id: rule.id,
      vehicleId: rule.vehicle_id,
      baselineEntryId: rule.baseline_entry_id ?? null,
      componentId: rule.component_id,
      title: rule.title,
      kind: rule.kind,
      origin: rule.origin,
      source: {
        label: rule.source_label,
        url: rule.source_url,
        version: rule.source_version,
      },
      sourceSchedule: rule.source_schedule,
      schedule: rule.schedule,
      version: rule.version,
      archivedAt: rule.archived_at,
      createdAt: rule.created_at,
      updatedAt: rule.updated_at,
    },
    instance: {
      id: instance.id,
      ruleId: instance.rule_id,
      ruleSnapshot: instance.rule_snapshot,
      status: instance.status,
      lastService: {
        completedAt: instance.last_service_at,
        completedOn: instance.last_service_on ?? null,
        mileage: instance.last_service_mileage,
        mileageUnit: instance.last_service_mileage_unit,
        notes: instance.last_service_notes ?? null,
      },
      manualDue: instance.manual_due,
      completedAt: instance.completed_at,
      workRecordId: instance.work_record_id,
      inspectionOutcome: instance.inspection_outcome,
      createdAt: instance.created_at,
      updatedAt: instance.updated_at,
    },
  };
}

function operationFailure(error: { code?: string } | null) {
  if (error?.code === '42501')
    return serviceFailure('FORBIDDEN', 'Sign in to access maintenance.');
  if (error?.code === 'P0002')
    return serviceFailure(
      'NOT_FOUND',
      'Vehicle or maintenance instance not found.',
    );
  if (error?.code === 'P0001' || error?.code === '23505')
    return serviceFailure(
      'CONFLICT',
      'Maintenance changed. Reload before saving.',
    );
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23'))
    return serviceFailure(
      'VALIDATION',
      'Check the rule, source and current component.',
    );
  return serviceFailure(
    'UNAVAILABLE',
    'Maintenance is unavailable. Check your connection and retry.',
  );
}

export class SupabaseMaintenanceService implements MaintenanceService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async completeMaintenance(instanceId: Uuid, input: CompleteMaintenanceInput) {
    const partIds = input.installedVehiclePartIds ?? [];
    if (
      !input.completionId ||
      !Number.isInteger(input.mileage) ||
      input.mileage < 0 ||
      input.mileage > 2147483647 ||
      !['mi', 'km'].includes(input.mileageUnit) ||
      (input.inspectionOutcome !== null &&
        !['good', 'monitor', 'needs_attention'].includes(
          input.inspectionOutcome,
        )) ||
      partIds.length > 100 ||
      new Set(partIds).size !== partIds.length ||
      (input.notes?.length ?? 0) > 10000
    )
      return serviceFailure(
        'VALIDATION',
        'Check the completion mileage, outcome, Parts and notes.',
      );
    const { data, error } = await this.client.rpc('complete_maintenance', {
      requested_instance_id: instanceId,
      requested_completion_id: input.completionId,
      completion_mileage: input.mileage,
      completion_mileage_unit: input.mileageUnit,
      completion_inspection_outcome: input.inspectionOutcome,
      installed_vehicle_part_ids: [...partIds],
      completion_notes: input.notes?.trim() || null,
    });
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapWorkRecordDetail(data as WorkRecordDetailRow));
  }

  async createRule(vehicleId: Uuid, input: CreateMaintenanceRuleInput) {
    if (
      !input.title.trim() ||
      input.title.trim().length > 200 ||
      !input.source.label.trim() ||
      input.source.label.trim().length > 200 ||
      !input.source.version.trim() ||
      input.source.version.trim().length > 100 ||
      !isValidMaintenanceSchedule(input.schedule)
    )
      return serviceFailure(
        'VALIDATION',
        'Enter a title, versioned source and valid schedule.',
      );
    const { data, error } = await this.client.rpc(
      input.requestId
        ? 'create_maintenance_rule_once'
        : 'create_maintenance_rule',
      {
        ...(input.requestId ? { requested_creation_id: input.requestId } : {}),
        requested_vehicle_id: vehicleId,
        rule_title: input.title.trim(),
        rule_kind: input.kind,
        rule_origin: input.origin,
        rule_source_label: input.source.label.trim(),
        rule_source_url: input.source.url,
        rule_source_version: input.source.version.trim(),
        rule_schedule: input.schedule,
        rule_component_id: input.componentId ?? null,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapItem(data));
  }

  async listInstances(vehicleId: Uuid) {
    const { data, error } = await this.client.rpc(
      'get_vehicle_maintenance_instances',
      {
        requested_vehicle_id: vehicleId,
      },
    );
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(
          (data as { rule: RuleRow; instance: InstanceRow }[]).map(mapItem),
        );
  }

  async getMaintenanceStatus(
    vehicleId: Uuid,
    upcoming?: MaintenanceCalculationContext['upcoming'],
  ) {
    const { data, error } = await this.client.rpc(
      'get_vehicle_maintenance_status',
      {
        requested_vehicle_id: vehicleId,
      },
    );
    if (error || !data) return operationFailure(error);
    const state = data as {
      items: {
        rule: RuleRow;
        instance: InstanceRow;
        latest_inspection?: MaintenanceInspectionObservation | null;
      }[];
      context: MaintenanceCalculationContext;
    };
    const items: MaintenanceStatusItem[] = [];
    for (const row of state.items) {
      const item = mapItem(row);
      const assessment = evaluateMaintenance(item, {
        ...state.context,
        ...(upcoming ? { upcoming } : {}),
      });
      if (!assessment.ok) return assessment;
      items.push({ ...item, assessment: assessment.data });
    }
    return serviceSuccess(items);
  }

  async recordPreviousService(
    instanceId: Uuid,
    input: RecordPreviousMaintenanceServiceInput,
  ) {
    if (
      (input.completedOn !== null &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(input.completedOn) ||
          !parseUtcTimestamp(`${input.completedOn}T00:00:00Z`).ok)) ||
      (input.mileage !== null &&
        (!Number.isInteger(input.mileage) ||
          input.mileage < 0 ||
          input.mileage > 2147483647)) ||
      (input.mileage === null) !== (input.mileageUnit === null) ||
      (input.mileageUnit !== null &&
        !['mi', 'km'].includes(input.mileageUnit)) ||
      (input.completedOn === null && input.mileage === null) ||
      (input.notes?.length ?? 0) > 10000
    )
      return serviceFailure(
        'VALIDATION',
        'Enter a valid service date and/or mileage with units.',
      );
    const { data, error } = await this.client.rpc(
      'record_previous_maintenance_service',
      {
        requested_instance_id: instanceId,
        service_on: input.completedOn,
        service_mileage: input.mileage,
        service_mileage_unit: input.mileageUnit,
        service_notes: input.notes?.trim() || null,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapItem(data));
  }

  async overrideSchedule(instanceId: Uuid, schedule: MaintenanceSchedule) {
    if (!isValidMaintenanceSchedule(schedule))
      return serviceFailure(
        'VALIDATION',
        'Enter a valid maintenance schedule.',
      );
    const { data, error } = await this.client.rpc(
      'override_maintenance_schedule',
      {
        requested_instance_id: instanceId,
        new_schedule: schedule,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapItem(data));
  }

  async recordInspectionObservation(
    instanceId: Uuid,
    observationId: Uuid,
    outcome: MaintenanceInspectionOutcome,
    notes?: string,
  ) {
    if (
      !['good', 'monitor', 'needs_attention'].includes(outcome) ||
      (notes?.length ?? 0) > 10000
    )
      return serviceFailure(
        'VALIDATION',
        'Choose an inspection outcome and use at most 10000 characters.',
      );
    const { data, error } = await this.client.rpc(
      'record_maintenance_inspection_observation',
      {
        requested_instance_id: instanceId,
        requested_observation_id: observationId,
        inspection_outcome: outcome,
        inspection_notes: notes?.trim() || null,
      },
    );
    if (!error && data) requestReminderRefresh();
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(data as MaintenanceInspectionObservation);
  }

  async getInspectionObservation(observationId: Uuid) {
    const { data, error } = await this.client.rpc(
      'get_maintenance_inspection_observation',
      {
        requested_observation_id: observationId,
      },
    );
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(data as MaintenanceInspectionObservation);
  }
}
