import {
  serviceFailure,
  serviceSuccess,
  type MaintenanceBaselineEntry,
  type MaintenanceBaselineService,
  type SaveMaintenanceBaselineEntryInput,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

type BaselineRow = {
  id: string;
  vehicle_id: string;
  item_key: string;
  label: string;
  status: MaintenanceBaselineEntry['status'];
  notes: string | null;
  created_at: string;
  updated_at: string;
};

function mapEntry(row: BaselineRow): MaintenanceBaselineEntry {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    itemKey: row.item_key,
    label: row.label,
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

function operationFailure(error: { code?: string } | null) {
  if (error?.code === '42501') {
    return serviceFailure('FORBIDDEN', 'You cannot access this vehicle.');
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'Vehicle not found.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the baseline details.');
  }
  return serviceFailure('UNEXPECTED', 'The baseline operation failed.');
}

export class SupabaseMaintenanceBaselineService implements MaintenanceBaselineService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async listBaseline(vehicleId: Uuid) {
    const { data, error } = await this.client.rpc(
      'get_vehicle_maintenance_baseline',
      { requested_vehicle_id: vehicleId },
    );
    return error
      ? operationFailure(error)
      : serviceSuccess((data as BaselineRow[]).map(mapEntry));
  }

  async saveBaselineEntry(
    vehicleId: Uuid,
    input: SaveMaintenanceBaselineEntryInput,
  ) {
    if (
      !input.itemKey.trim() ||
      input.itemKey.trim().length > 100 ||
      !input.label.trim() ||
      input.label.trim().length > 200 ||
      !['known', 'unknown', 'needs_attention', 'not_applicable'].includes(
        input.status,
      ) ||
      (input.notes?.length ?? 0) > 10000
    ) {
      return serviceFailure(
        'VALIDATION',
        'Baseline key and label are required.',
      );
    }

    const { data, error } = await this.client.rpc(
      'save_vehicle_maintenance_baseline',
      {
        requested_vehicle_id: vehicleId,
        baseline_item_key: input.itemKey,
        baseline_label: input.label,
        baseline_status: input.status,
        baseline_notes: input.notes ?? null,
      },
    );
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapEntry(data as BaselineRow));
  }
}
