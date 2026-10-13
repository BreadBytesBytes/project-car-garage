import type {
  EntityTimestamps,
  ServiceResult,
  UtcTimestamp,
  Uuid,
} from './index';
import type { TaskPartRequirementType } from './task';

export type PartLifecycleStatus =
  | 'wanted'
  | 'researching'
  | 'ordered'
  | 'owned'
  | 'installed'
  | 'removed'
  | 'sold'
  | 'returned'
  | 'canceled';

export type PartFitmentScope =
  'vehicle' | 'chassis' | 'engine' | 'transmission' | 'modification' | 'custom';

export type PartFitmentStatus =
  'unknown' | 'claimed' | 'verified' | 'incompatible';

export type Part = Readonly<
  EntityTimestamps & {
    id: Uuid;
    ownerId: Uuid;
    manufacturer: string | null;
    name: string;
    partNumber: string | null;
    category: string | null;
    notes: string | null;
  }
>;

export type VehiclePart = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehicleId: Uuid;
    partId: Uuid;
    status: PartLifecycleStatus;
    quantity: number;
    fitmentScope: PartFitmentScope;
    fitmentEntityId: Uuid | null;
    fitmentStatus: PartFitmentStatus;
    fitmentContext: string | null;
    orderDate: string | null;
    receivedDate: string | null;
    installedDate: string | null;
    installedMileage: number | null;
    removedDate: string | null;
  }
>;

export type PartTaskRelation = Readonly<{
  vehiclePartId: Uuid;
  taskId: Uuid;
  type: TaskPartRequirementType;
  createdAt: UtcTimestamp;
}>;

export type VehiclePartDetail = Readonly<{
  part: Part;
  vehiclePart: VehiclePart;
  taskRelations: readonly PartTaskRelation[];
}>;

export type VehiclePartGroup = Readonly<{
  status: PartLifecycleStatus;
  label: string;
  items: readonly VehiclePartDetail[];
}>;

export type CreatePartInput = Readonly<{
  vehicleId: Uuid;
  name: string;
  manufacturer?: string;
  partNumber?: string;
  category?: string;
  notes?: string;
  status?: PartLifecycleStatus;
  quantity?: number;
  fitmentScope?: PartFitmentScope;
  fitmentEntityId?: Uuid;
  fitmentStatus?: PartFitmentStatus;
  fitmentContext?: string;
}>;

export type ListVehiclePartsInput = Readonly<{
  vehicleId?: Uuid;
  includeTerminal?: boolean;
  search?: string;
}>;

export interface PartService {
  createPart(input: CreatePartInput): Promise<ServiceResult<VehiclePartDetail>>;
  listVehicleParts(
    input?: ListVehiclePartsInput,
  ): Promise<ServiceResult<readonly VehiclePartDetail[]>>;
  getVehiclePart(
    vehiclePartId: Uuid,
  ): Promise<ServiceResult<VehiclePartDetail>>;
  setLifecycleStatus(
    vehiclePartId: Uuid,
    status: PartLifecycleStatus,
  ): Promise<ServiceResult<VehiclePartDetail>>;
  markReceived(
    vehiclePartId: Uuid,
    receivedDate?: string,
  ): Promise<ServiceResult<VehiclePartDetail>>;
  associateTask(
    vehiclePartId: Uuid,
    taskId: Uuid,
    relationship: TaskPartRequirementType,
  ): Promise<ServiceResult<PartTaskRelation>>;
}
