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
    purchaseCurrencyCode: string | null;
    purchasePrice: number | null;
    shippingCost: number | null;
    tax: number | null;
    fees: number | null;
    seller: string | null;
    purchaseUrl: string | null;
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

export type RetailerOffer = Readonly<
  EntityTimestamps & {
    id: Uuid;
    vehiclePartId: Uuid;
    retailer: string;
    seller: string | null;
    productUrl: string;
    currencyCode: string;
    itemPrice: number | null;
    shippingPrice: number | null;
    estimatedTax: number | null;
    fees: number | null;
    destinationCountry: string | null;
    destinationRegion: string | null;
    destinationPostalCode: string | null;
    availability: string | null;
    estimatedDelivery: string | null;
    lastCheckedAt: UtcTimestamp;
    purchasedAt: UtcTimestamp | null;
  }
>;

export type RetailerOfferCostSummary = Readonly<{
  knownCost: number | null;
  deliveredCost: number | null;
  missingComponents: readonly ('item price' | 'shipping' | 'tax' | 'fees')[];
}>;

export type ShoppingDestination = Readonly<{
  defaultCurrencyCode: string;
  country: string | null;
  region: string | null;
  postalCode: string | null;
}>;

export type CreateRetailerOfferInput = Readonly<{
  vehiclePartId: Uuid;
  retailer: string;
  seller?: string;
  productUrl: string;
  currencyCode: string;
  itemPrice?: number;
  shippingPrice?: number;
  estimatedTax?: number;
  fees?: number;
  destinationCountry?: string;
  destinationRegion?: string;
  destinationPostalCode?: string;
  availability?: string;
  estimatedDelivery?: string;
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

export interface RetailerOfferService {
  getShoppingDestination(): Promise<ServiceResult<ShoppingDestination>>;
  createOffer(
    input: CreateRetailerOfferInput,
  ): Promise<ServiceResult<RetailerOffer>>;
  listOffers(
    vehiclePartId: Uuid,
  ): Promise<ServiceResult<readonly RetailerOffer[]>>;
  recordPurchase(
    retailerOfferId: Uuid,
    purchasedOn?: string,
  ): Promise<ServiceResult<RetailerOffer>>;
}
