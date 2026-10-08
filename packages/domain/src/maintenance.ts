import type { EntityTimestamps, ServiceResult, Uuid } from './index';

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
