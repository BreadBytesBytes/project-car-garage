import type { ServiceResult, UtcTimestamp, Uuid } from './index';
import type { Vehicle, VehicleConfiguration } from './vehicle';
export type EvidenceLabel = 'high' | 'moderate' | 'limited' | 'unverified';
export type ApplicabilityLevel = 'exact' | 'likely' | 'related';
export type KnowledgeApplicability = Readonly<{
  id: Uuid;
  group: string;
  dimension:
    | 'platform'
    | 'chassis'
    | 'engine'
    | 'transmission'
    | 'modification'
    | 'usage';
  value: string;
  manufacturer: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  level: ApplicabilityLevel;
}>;
export type KnowledgeCitation = Readonly<{
  id: Uuid;
  title: string;
  url: string;
  type:
    | 'oem'
    | 'component_manufacturer'
    | 'government'
    | 'professional_technical'
    | 'community'
    | 'individual';
  publisher: string;
  version: string;
  stance: 'supports' | 'contradicts' | 'context';
  citation: string;
}>;
export type KnowledgeClaim = Readonly<{
  id: Uuid;
  seriesId: Uuid;
  version: number;
  title: string;
  body: string;
  kind: 'known_issue' | 'maintenance' | 'reference';
  safetyCritical: boolean;
  evidence: EvidenceLabel;
  status: 'published' | 'retired';
  reviewNotes: string;
  reviewedAt: UtcTimestamp;
  sources: readonly KnowledgeCitation[];
  applicability: readonly KnowledgeApplicability[];
}>;
export type KnowledgeMatch = Readonly<{
  level: ApplicabilityLevel;
  reasons: readonly string[];
}>;
export type KnowledgeContext = Readonly<{
  vehicle: Vehicle;
  configuration: VehicleConfiguration;
}>;
export interface KnowledgeService {
  getMaintenanceTemplates(
    vehicleId: Uuid,
  ): Promise<ServiceResult<readonly KnowledgeMaintenanceTemplate[]>>;
  searchKnowledge(
    query: string,
  ): Promise<ServiceResult<readonly KnowledgeClaim[]>>;
  getClaim(id: Uuid): Promise<ServiceResult<KnowledgeClaim>>;
  getRelevantKnowledge(
    vehicleId: Uuid,
    query?: string,
  ): Promise<
    ServiceResult<
      readonly Readonly<{ claim: KnowledgeClaim; match: KnowledgeMatch }>[]
    >
  >;
}
export type KnowledgeMaintenanceTemplate = Readonly<{
  id: Uuid;
  title: string;
  kind: 'service' | 'inspection';
  claim: KnowledgeClaim;
  match: KnowledgeMatch;
  componentId: Uuid | null;
}>;
export type ReferenceKind =
  'forum' | 'product' | 'video' | 'technical' | 'other';
export type PrivateReference = Readonly<{
  id: Uuid;
  vehicleId: Uuid | null;
  taskId: Uuid | null;
  sourceInboxItemId: Uuid | null;
  title: string;
  url: string | null;
  notes: string | null;
  kind: ReferenceKind;
  revision: number;
  archivedAt: UtcTimestamp | null;
  createdAt: UtcTimestamp;
}>;
export type SavePrivateReferenceInput = Readonly<{
  id: Uuid;
  title: string;
  url?: string | null;
  notes?: string | null;
  kind: ReferenceKind;
  vehicleId?: Uuid | null;
  taskId?: Uuid | null;
  sourceInboxItemId?: Uuid | null;
  revision?: number;
}>;
export type ReferenceScope = Readonly<{
  vehicleId?: Uuid;
  taskId?: Uuid;
  query?: string;
  includeArchived?: boolean;
}>;
export interface PrivateReferenceService {
  list(
    scope?: ReferenceScope,
  ): Promise<ServiceResult<readonly PrivateReference[]>>;
  get(id: Uuid): Promise<ServiceResult<PrivateReference>>;
  save(
    input: SavePrivateReferenceInput,
  ): Promise<ServiceResult<PrivateReference>>;
  archive(
    id: Uuid,
    archived: boolean,
  ): Promise<ServiceResult<PrivateReference>>;
}
