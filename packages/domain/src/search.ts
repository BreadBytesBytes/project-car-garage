import type { HistoryEntityType } from './history';
import type { ServiceResult, UtcTimestamp, Uuid } from './index';

export type GarageSearchResult = Readonly<{
  id: Uuid;
  type:
    | 'vehicle'
    | 'issue'
    | 'task'
    | 'work_plan'
    | 'part'
    | 'work_record'
    | 'note'
    | 'inbox_item'
    | 'configuration';
  entityType: HistoryEntityType;
  entityId: Uuid;
  vehicleId: Uuid | null;
  title: string;
  excerpt: string;
  savedUrl: string | null;
  occurredAt: UtcTimestamp;
}>;

export interface SearchService {
  search(
    query: string,
    vehicleId?: Uuid,
  ): Promise<ServiceResult<readonly GarageSearchResult[]>>;
}
