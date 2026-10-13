import {
  serviceFailure,
  serviceSuccess,
  type CreatePartInput,
  type ListVehiclePartsInput,
  type Part,
  type PartFitmentScope,
  type PartFitmentStatus,
  type PartLifecycleStatus,
  type PartService,
  type PartTaskRelation,
  type ServiceResult,
  type TaskPartRequirementType,
  type UtcTimestamp,
  type Uuid,
  type VehiclePart,
  type VehiclePartDetail,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

type PartRow = {
  id: string;
  owner_id: string;
  manufacturer: string | null;
  name: string;
  part_number: string | null;
  category: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type VehiclePartRow = {
  id: string;
  vehicle_id: string;
  part_id: string;
  status: PartLifecycleStatus;
  quantity: number;
  fitment_scope: PartFitmentScope;
  fitment_entity_id: string | null;
  fitment_status: PartFitmentStatus;
  fitment_context: string | null;
  order_date: string | null;
  received_date: string | null;
  installed_date: string | null;
  installed_mileage: number | null;
  removed_date: string | null;
  purchase_currency_code?: string | null;
  purchase_price?: number | string | null;
  shipping_cost?: number | string | null;
  tax?: number | string | null;
  fees?: number | string | null;
  seller?: string | null;
  purchase_url?: string | null;
  created_at: string;
  updated_at: string;
};

type PartTaskRelationRow = {
  task_id: string;
  part_id: string;
  requirement_type: TaskPartRequirementType;
  created_at: string;
};

type VehiclePartDetailRow = {
  part: PartRow;
  vehicle_part: VehiclePartRow;
  task_relations: PartTaskRelationRow[];
};

const lifecycleStatuses: readonly PartLifecycleStatus[] = [
  'wanted',
  'researching',
  'ordered',
  'owned',
  'installed',
  'removed',
  'sold',
  'returned',
  'canceled',
];
const fitmentScopes: readonly PartFitmentScope[] = [
  'vehicle',
  'chassis',
  'engine',
  'transmission',
  'modification',
  'custom',
];
const fitmentStatuses: readonly PartFitmentStatus[] = [
  'unknown',
  'claimed',
  'verified',
  'incompatible',
];
const relationshipTypes: readonly TaskPartRequirementType[] = [
  'required',
  'optional',
  'related',
];

function mapPart(row: PartRow): Part {
  return {
    id: row.id as Uuid,
    ownerId: row.owner_id as Uuid,
    manufacturer: row.manufacturer,
    name: row.name,
    partNumber: row.part_number,
    category: row.category,
    notes: row.notes,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

function mapVehiclePart(row: VehiclePartRow): VehiclePart {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid,
    partId: row.part_id as Uuid,
    status: row.status,
    quantity: row.quantity,
    fitmentScope: row.fitment_scope,
    fitmentEntityId: row.fitment_entity_id as Uuid | null,
    fitmentStatus: row.fitment_status,
    fitmentContext: row.fitment_context,
    orderDate: row.order_date,
    receivedDate: row.received_date,
    installedDate: row.installed_date,
    installedMileage: row.installed_mileage,
    removedDate: row.removed_date,
    purchaseCurrencyCode: row.purchase_currency_code ?? null,
    purchasePrice: money(row.purchase_price),
    shippingCost: money(row.shipping_cost),
    tax: money(row.tax),
    fees: money(row.fees),
    seller: row.seller ?? null,
    purchaseUrl: row.purchase_url ?? null,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

function money(value: number | string | null | undefined) {
  return value === null || value === undefined ? null : Number(value);
}

function mapTaskRelation(row: PartTaskRelationRow): PartTaskRelation {
  return {
    vehiclePartId: row.part_id as Uuid,
    taskId: row.task_id as Uuid,
    type: row.requirement_type,
    createdAt: row.created_at as UtcTimestamp,
  };
}

function mapDetail(row: VehiclePartDetailRow): VehiclePartDetail {
  return {
    part: mapPart(row.part),
    vehiclePart: mapVehiclePart(row.vehicle_part),
    taskRelations: row.task_relations.map(mapTaskRelation),
  };
}

function operationFailure(
  error: { code?: string } | null,
): ServiceResult<never> {
  if (error?.code === '42501') {
    return serviceFailure('FORBIDDEN', 'You cannot access this Part.');
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'Part, Vehicle, or Task not found.');
  }
  if (error?.code === '23505') {
    return serviceFailure('CONFLICT', 'This Part relationship already exists.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the Part details.');
  }
  return serviceFailure('UNEXPECTED', 'The Part operation failed.');
}

function validDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3])
  );
}

function validateCreate(input: CreatePartInput): ServiceResult<true> {
  const scope = input.fitmentScope ?? 'vehicle';
  if (!input.name.trim() || input.name.trim().length > 200) {
    return serviceFailure('VALIDATION', 'Enter a Part name.', 'name');
  }
  if (
    !lifecycleStatuses.includes(input.status ?? 'wanted') ||
    !fitmentScopes.includes(scope) ||
    !fitmentStatuses.includes(input.fitmentStatus ?? 'unknown')
  ) {
    return serviceFailure(
      'VALIDATION',
      'Choose valid Part and fitment states.',
    );
  }
  if (
    input.quantity !== undefined &&
    (!Number.isInteger(input.quantity) ||
      input.quantity < 1 ||
      input.quantity > 9999)
  ) {
    return serviceFailure(
      'VALIDATION',
      'Enter a valid Part quantity.',
      'quantity',
    );
  }
  if (scope === 'custom' && !input.fitmentContext?.trim()) {
    return serviceFailure(
      'VALIDATION',
      'Describe the custom fitment context.',
      'fitmentContext',
    );
  }
  if (
    ['chassis', 'engine', 'transmission', 'modification'].includes(scope) &&
    !input.fitmentEntityId
  ) {
    return serviceFailure(
      'VALIDATION',
      'Choose the Vehicle component or modification for this fitment.',
      'fitmentEntityId',
    );
  }
  if (scope === 'vehicle' && input.fitmentEntityId) {
    return serviceFailure(
      'VALIDATION',
      'Whole-Vehicle fitment cannot target another entity.',
      'fitmentEntityId',
    );
  }
  return serviceSuccess(true);
}

export class SupabasePartService implements PartService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async createPart(input: CreatePartInput) {
    const validation = validateCreate(input);
    if (!validation.ok) return validation;
    const { data, error } = await this.client.rpc('create_vehicle_part', {
      requested_vehicle_id: input.vehicleId,
      part_name: input.name.trim(),
      part_manufacturer: input.manufacturer?.trim() || null,
      part_number: input.partNumber?.trim() || null,
      part_category: input.category?.trim() || null,
      part_notes: input.notes?.trim() || null,
      lifecycle_status: input.status ?? 'wanted',
      part_quantity: input.quantity ?? 1,
      part_fitment_scope: input.fitmentScope ?? 'vehicle',
      part_fitment_entity_id: input.fitmentEntityId ?? null,
      part_fitment_status: input.fitmentStatus ?? 'unknown',
      part_fitment_context: input.fitmentContext?.trim() || null,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapDetail(data as VehiclePartDetailRow));
  }

  async listVehicleParts(input: ListVehiclePartsInput = {}) {
    const { data, error } = await this.client.rpc('get_vehicle_parts', {
      requested_vehicle_id: input.vehicleId ?? null,
      include_terminal: input.includeTerminal ?? false,
      search_text: input.search?.trim() || null,
    });
    return error
      ? operationFailure(error)
      : serviceSuccess((data as VehiclePartDetailRow[]).map(mapDetail));
  }

  async getVehiclePart(vehiclePartId: Uuid) {
    return this.detailResult('get_vehicle_part', vehiclePartId);
  }

  async setLifecycleStatus(vehiclePartId: Uuid, status: PartLifecycleStatus) {
    if (!lifecycleStatuses.includes(status)) {
      return serviceFailure('VALIDATION', 'Choose a valid Part status.');
    }
    return this.detailResult(
      'set_vehicle_part_lifecycle_status',
      vehiclePartId,
      {
        requested_status: status,
      },
    );
  }

  async markReceived(vehiclePartId: Uuid, receivedDate?: string) {
    if (receivedDate && !validDate(receivedDate)) {
      return serviceFailure(
        'VALIDATION',
        'Enter a valid received date.',
        'receivedDate',
      );
    }
    return this.detailResult(
      'mark_vehicle_part_received',
      vehiclePartId,
      receivedDate ? { received_on: receivedDate } : {},
    );
  }

  async associateTask(
    vehiclePartId: Uuid,
    taskId: Uuid,
    relationship: TaskPartRequirementType,
  ) {
    if (!relationshipTypes.includes(relationship)) {
      return serviceFailure('VALIDATION', 'Choose a valid Task relationship.');
    }
    const { data, error } = await this.client.rpc(
      'associate_vehicle_part_task',
      {
        requested_vehicle_part_id: vehiclePartId,
        requested_task_id: taskId,
        requested_relationship: relationship,
      },
    );
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapTaskRelation(data as PartTaskRelationRow));
  }

  private async detailResult(
    name: string,
    vehiclePartId: Uuid,
    input: Record<string, unknown> = {},
  ) {
    const { data, error } = await this.client.rpc(name, {
      requested_vehicle_part_id: vehiclePartId,
      ...input,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapDetail(data as VehiclePartDetailRow));
  }
}
