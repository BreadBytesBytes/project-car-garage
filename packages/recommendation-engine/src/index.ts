import type {
  ServiceResult,
  Task,
  Uuid,
  WorkPlanDetail,
  KnowledgeClaim,
  KnowledgeMatch,
} from '@project-car-garage/domain';

export type RecommendationFeedbackAction = 'accepted' | 'rejected' | 'deferred';

export type RecommendationWeights = Readonly<{
  sameAccessArea: number;
  maintenanceDue: number;
  ownedRelatedPart: number;
  knownTaskRelation: number;
  highSeverityIssue: number;
  upcomingEvent: number;
  previouslyDeferred: number;
  knowledge: number;
}>;

export const defaultRecommendationWeights: RecommendationWeights =
  Object.freeze({
    sameAccessArea: 30,
    maintenanceDue: 25,
    ownedRelatedPart: 25,
    knownTaskRelation: 20,
    highSeverityIssue: 20,
    upcomingEvent: 15,
    previouslyDeferred: 5,
    knowledge: 10,
  });

export type RelatedWorkCandidate = Readonly<{
  id: Uuid;
  task: Task;
  sameAccessArea: boolean;
  maintenanceDue: boolean;
  ownedRelatedPart: boolean;
  knownTaskRelation: boolean;
  highSeverityIssue: boolean;
  upcomingEvent: boolean;
  feedbackAction: RecommendationFeedbackAction | null;
  knowledge?: readonly KnowledgeWorkReason[];
}>;

export type KnowledgeWorkReason = Readonly<{
  claim: KnowledgeClaim;
  match: KnowledgeMatch;
  reason: string;
}>;

export type RelatedWorkRecommendation = RelatedWorkCandidate &
  Readonly<{
    score: number;
    reasons: readonly string[];
  }>;

export interface RecommendationService {
  suggestRelatedWork(
    workPlanId: Uuid,
  ): Promise<ServiceResult<readonly RelatedWorkRecommendation[]>>;
  recordFeedback(
    recommendationId: Uuid,
    action: 'rejected' | 'deferred',
  ): Promise<ServiceResult<void>>;
  acceptRecommendation(
    recommendationId: Uuid,
    knowledge?: readonly KnowledgeWorkReason[],
    vehicleId?: Uuid,
  ): Promise<ServiceResult<WorkPlanDetail>>;
}

const priorityRank: Readonly<Record<Task['priority'], number>> = {
  urgent: 0,
  soon: 1,
  before_next_event: 2,
  whenever: 3,
};

export function rankRelatedWork(
  candidates: readonly RelatedWorkCandidate[],
  weights: RecommendationWeights = defaultRecommendationWeights,
  limit = 3,
): readonly RelatedWorkRecommendation[] {
  return candidates
    .filter((candidate) => candidate.feedbackAction !== 'rejected')
    .map((candidate) => {
      const reasons: string[] = [];
      let score = 0;
      if (candidate.sameAccessArea) {
        score += weights.sameAccessArea;
        reasons.push('Uses the same access area as planned work.');
      }
      if (candidate.maintenanceDue) {
        score += weights.maintenanceDue;
        reasons.push('Related maintenance is currently due.');
      }
      if (candidate.ownedRelatedPart) {
        score += weights.ownedRelatedPart;
        reasons.push('A related Part is already owned.');
      }
      if (candidate.knownTaskRelation) {
        score += weights.knownTaskRelation;
        reasons.push('Related to a Task already in this Work Plan.');
      }
      if (candidate.highSeverityIssue) {
        score += weights.highSeverityIssue;
        reasons.push('Linked to an open high-severity Issue.');
      }
      if (candidate.upcomingEvent) {
        score += weights.upcomingEvent;
        reasons.push('Relevant to the same upcoming Event.');
      }
      if (candidate.feedbackAction === 'deferred') {
        score += weights.previouslyDeferred;
        reasons.push('You previously deferred this suggestion.');
      }
      if (candidate.knowledge?.length) {
        score += weights.knowledge;
        for (const source of candidate.knowledge) reasons.push(source.reason);
      }
      return { ...candidate, score, reasons };
    })
    .filter((recommendation) => recommendation.score > 0)
    .sort(
      (left, right) =>
        Number(hasConfirmedSignal(right)) - Number(hasConfirmedSignal(left)) ||
        right.score - left.score ||
        priorityRank[left.task.priority] - priorityRank[right.task.priority] ||
        left.task.title.localeCompare(right.task.title) ||
        left.task.id.localeCompare(right.task.id),
    )
    .slice(0, Math.max(0, limit));
}

function hasConfirmedSignal(candidate: RelatedWorkCandidate) {
  return (
    candidate.sameAccessArea ||
    candidate.maintenanceDue ||
    candidate.ownedRelatedPart ||
    candidate.knownTaskRelation ||
    candidate.highSeverityIssue ||
    candidate.upcomingEvent
  );
}
