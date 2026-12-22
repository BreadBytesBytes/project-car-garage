import {
  rankRelatedWork,
  type RecommendationFeedbackAction,
  type RecommendationService,
  type RelatedWorkCandidate,
  type KnowledgeWorkReason,
} from '@project-car-garage/recommendation-engine';
import {
  serviceFailure,
  serviceSuccess,
  type ServiceResult,
  type Uuid,
  resolveKnowledgeApplicability,
  type KnowledgeContext,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

import { mapTask } from './tasks.ts';
import { mapWorkPlanDetail, type WorkPlanDetailRow } from './workPlans.ts';
import {
  mapKnowledge,
  SupabaseKnowledgeService,
  type KnowledgeRow,
} from './knowledge.ts';
import { SupabaseVehicleService } from './vehicles.ts';

type CandidateRow = {
  recommendation_id: string;
  candidate_task: Parameters<typeof mapTask>[0];
  same_access_area: boolean;
  maintenance_due: boolean;
  owned_related_part: boolean;
  known_task_relation: boolean;
  high_severity_issue: boolean;
  upcoming_event: boolean;
  feedback_action: RecommendationFeedbackAction | null;
  knowledge?: { claim: KnowledgeRow; reason: string }[];
};

function failure(error: { code?: string } | null): ServiceResult<never> {
  if (error?.code === '42501')
    return serviceFailure(
      'FORBIDDEN',
      'You cannot access this recommendation.',
    );
  if (error?.code === 'P0002')
    return serviceFailure('NOT_FOUND', 'Recommendation not found.');
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23'))
    return serviceFailure(
      'VALIDATION',
      'The recommendation is no longer applicable.',
    );
  return serviceFailure(
    'UNEXPECTED',
    'Recommendations are temporarily unavailable.',
  );
}

function mapCandidate(row: CandidateRow): RelatedWorkCandidate {
  return {
    id: row.recommendation_id as Uuid,
    task: mapTask(row.candidate_task),
    sameAccessArea: row.same_access_area,
    maintenanceDue: row.maintenance_due,
    ownedRelatedPart: row.owned_related_part,
    knownTaskRelation: row.known_task_relation,
    highSeverityIssue: row.high_severity_issue,
    upcomingEvent: row.upcoming_event,
    feedbackAction: row.feedback_action,
  };
}

export class SupabaseRecommendationService implements RecommendationService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async suggestRelatedWork(workPlanId: Uuid) {
    const { data, error } = await this.client.rpc(
      'get_work_plan_knowledge_candidates',
      { requested_work_plan_id: workPlanId },
    );
    if (error || !data) return failure(error);
    const rows = data as { vehicle_id: Uuid; candidates: CandidateRow[] };
    const vehicles = new SupabaseVehicleService(this.client);
    // Core confirmed work remains available when optional Knowledge context cannot load.
    let context: KnowledgeContext | null = null;
    if (rows.candidates.some((row) => row.knowledge?.length)) {
      try {
        const [vehicle, configuration] = await Promise.all([
          vehicles.getVehicle(rows.vehicle_id),
          vehicles.getVehicleConfiguration(rows.vehicle_id),
        ]);
        if (vehicle.ok && vehicle.data && configuration.ok)
          context = {
            vehicle: vehicle.data,
            configuration: configuration.data,
          };
      } catch {
        /* Keep confirmed suggestions available. */
      }
    }
    return serviceSuccess(
      rankRelatedWork(
        rows.candidates.map((row) => {
          const seen = new Set<string>();
          const knowledge = context
            ? (row.knowledge ?? [])
                .flatMap((source) => {
                  const claim = mapKnowledge(source.claim);
                  const match =
                    claim.status === 'published' &&
                    claim.evidence !== 'unverified'
                      ? resolveKnowledgeApplicability(
                          claim.applicability,
                          context!,
                        )
                      : null;
                  if (!match || seen.has(claim.id)) return [];
                  seen.add(claim.id);
                  return [{ claim, match, reason: source.reason }];
                })
                .slice(0, 3)
            : [];
          return { ...mapCandidate(row), knowledge };
        }),
      ),
    );
  }

  async recordFeedback(
    recommendationId: Uuid,
    action: 'rejected' | 'deferred',
  ) {
    const { error } = await this.client.rpc('record_recommendation_feedback', {
      requested_recommendation_id: recommendationId,
      feedback_action: action,
    });
    return error ? failure(error) : serviceSuccess(undefined);
  }

  async acceptRecommendation(
    recommendationId: Uuid,
    knowledge: readonly KnowledgeWorkReason[] = [],
    vehicleId?: Uuid,
  ) {
    if (knowledge.length) {
      if (!vehicleId)
        return serviceFailure(
          'VALIDATION',
          'Reload the Work Plan before adding sourced work.',
        );
      const current = await new SupabaseKnowledgeService(
        this.client,
      ).getRelevantKnowledge(vehicleId);
      if (!current.ok) return current;
      if (
        knowledge.some(
          (source) =>
            !current.data.some((item) => item.claim.id === source.claim.id),
        )
      )
        return serviceFailure(
          'CONFLICT',
          'Vehicle configuration or Knowledge changed. Reload suggestions.',
        );
    }
    const { data, error } = await this.client.rpc(
      knowledge.length
        ? 'accept_sourced_work_plan_recommendation'
        : 'accept_work_plan_recommendation',
      {
        requested_recommendation_id: recommendationId,
        ...(knowledge.length
          ? { requested_claim_ids: knowledge.map((source) => source.claim.id) }
          : {}),
      },
    );
    return error || !data
      ? failure(error)
      : serviceSuccess(mapWorkPlanDetail(data as WorkPlanDetailRow));
  }
}
