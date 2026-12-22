import {
  resolveKnowledgeApplicability,
  serviceFailure,
  serviceSuccess,
  type KnowledgeClaim,
  type KnowledgeService,
  type KnowledgeMaintenanceTemplate,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseVehicleService } from './vehicles.ts';
export type KnowledgeRow = {
  claim: {
    id: string;
    series_id: string;
    version: number;
    title: string;
    body: string;
    kind: KnowledgeClaim['kind'];
    safety_critical: boolean;
    evidence: KnowledgeClaim['evidence'];
    status: KnowledgeClaim['status'];
    review_notes: string;
    reviewed_at: string;
  };
  sources: {
    source: {
      id: string;
      title: string;
      url: string;
      source_type: KnowledgeClaim['sources'][number]['type'];
      publisher: string;
      source_version: string;
    };
    stance: KnowledgeClaim['sources'][number]['stance'];
    citation: string;
  }[];
  applicability: {
    id: string;
    group_key: string;
    dimension: KnowledgeClaim['applicability'][number]['dimension'];
    value: string;
    manufacturer: string | null;
    year_from: number | null;
    year_to: number | null;
    match_level: KnowledgeClaim['applicability'][number]['level'];
  }[];
};
export function mapKnowledge(row: KnowledgeRow): KnowledgeClaim {
  const c = row.claim;
  return {
    id: c.id as Uuid,
    seriesId: c.series_id as Uuid,
    version: c.version,
    title: c.title,
    body: c.body,
    kind: c.kind,
    safetyCritical: c.safety_critical,
    evidence: c.evidence,
    status: c.status,
    reviewNotes: c.review_notes,
    reviewedAt: c.reviewed_at as KnowledgeClaim['reviewedAt'],
    sources: row.sources.map(({ source: s, stance, citation }) => ({
      id: s.id as Uuid,
      title: s.title,
      url: s.url,
      type: s.source_type,
      publisher: s.publisher,
      version: s.source_version,
      stance,
      citation,
    })),
    applicability: row.applicability.map((a) => ({
      id: a.id as Uuid,
      group: a.group_key,
      dimension: a.dimension,
      value: a.value,
      manufacturer: a.manufacturer,
      yearFrom: a.year_from,
      yearTo: a.year_to,
      level: a.match_level,
    })),
  };
}
function failure(error: { code?: string } | null) {
  return serviceFailure(
    error?.code === 'P0002'
      ? 'NOT_FOUND'
      : error?.code === '42501'
        ? 'FORBIDDEN'
        : 'UNAVAILABLE',
    error?.code === 'P0002'
      ? 'Published Knowledge not found.'
      : 'Knowledge could not be loaded. Retry when connected.',
  );
}
export class SupabaseKnowledgeService implements KnowledgeService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }
  async getMaintenanceTemplates(vehicleId: Uuid) {
    const { data, error } = await this.client.rpc(
      'get_knowledge_maintenance_templates',
    );
    if (error || !data) return failure(error);
    const templates = data as {
      template: {
        id: Uuid;
        title: string;
        kind: KnowledgeMaintenanceTemplate['kind'];
        usage_mode: string;
        target_component_type: 'engine' | null;
      };
      claim: KnowledgeRow;
    }[];
    if (!templates.length) return serviceSuccess([]);
    const vehicles = new SupabaseVehicleService(this.client);
    const [vehicle, configuration] = await Promise.all([
      vehicles.getVehicle(vehicleId),
      vehicles.getVehicleConfiguration(vehicleId),
    ]);
    if (!vehicle.ok) return vehicle;
    if (!configuration.ok) return configuration;
    if (!vehicle.data) return serviceFailure('NOT_FOUND', 'Vehicle not found.');
    const context = {
      vehicle: vehicle.data,
      configuration: configuration.data,
    };
    return serviceSuccess(
      templates.flatMap((row) => {
        const claim = mapKnowledge(row.claim);
        const match =
          claim.status === 'published' &&
          claim.evidence !== 'unverified' &&
          configuration.data.usageProfiles.some(
            (profile) => profile.usageMode === row.template.usage_mode,
          )
            ? resolveKnowledgeApplicability(claim.applicability, context)
            : null;
        const componentId = row.template.target_component_type
          ? (configuration.data.components.find(
              (c) =>
                c.isCurrent &&
                c.componentType === row.template.target_component_type,
            )?.id ?? null)
          : null;
        return match && (!row.template.target_component_type || componentId)
          ? [
              {
                id: row.template.id,
                title: row.template.title,
                kind: row.template.kind,
                claim,
                match,
                componentId,
              },
            ]
          : [];
      }),
    );
  }
  async searchKnowledge(query = '') {
    if (query.length > 200)
      return serviceFailure('VALIDATION', 'Keep search under 201 characters.');
    const { data, error } = await this.client.rpc('get_knowledge_claims', {
      search_text: query.trim(),
    });
    return error || !data
      ? failure(error)
      : serviceSuccess((data as KnowledgeRow[]).map(mapKnowledge));
  }
  async getClaim(id: Uuid) {
    const { data, error } = await this.client.rpc('get_knowledge_claim', {
      requested_claim_id: id,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapKnowledge(data as KnowledgeRow));
  }
  async getRelevantKnowledge(vehicleId: Uuid, query = '') {
    const vehicles = new SupabaseVehicleService(this.client);
    const [claims, vehicle, configuration] = await Promise.all([
      this.searchKnowledge(query),
      vehicles.getVehicle(vehicleId),
      vehicles.getVehicleConfiguration(vehicleId),
    ]);
    if (!claims.ok) return claims;
    if (!vehicle.ok) return vehicle;
    if (!configuration.ok) return configuration;
    if (!vehicle.data) return serviceFailure('NOT_FOUND', 'Vehicle not found.');
    const context = {
      vehicle: vehicle.data,
      configuration: configuration.data,
    };
    const matches = claims.data.flatMap((claim) => {
      const match = resolveKnowledgeApplicability(claim.applicability, context);
      return match ? [{ claim, match }] : [];
    });
    const rank = { exact: 3, likely: 2, related: 1 };
    return serviceSuccess(
      matches.sort(
        (a, b) =>
          rank[b.match.level] - rank[a.match.level] ||
          a.claim.title.localeCompare(b.claim.title),
      ),
    );
  }
}
