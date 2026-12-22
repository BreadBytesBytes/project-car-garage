import {
  serviceFailure,
  serviceSuccess,
  type GarageSearchResult,
  type SearchService,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

export class SupabaseSearchService implements SearchService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async search(query: string, vehicleId?: Uuid) {
    const text = query.trim();
    if (!text) return serviceSuccess<readonly GarageSearchResult[]>([]);
    if (text.length > 200)
      return serviceFailure(
        'VALIDATION',
        'Use at most 200 characters for your search.',
      );
    const { data, error } = await this.client.rpc('search_garage', {
      search_text: text,
      requested_vehicle_id: vehicleId ?? null,
    });
    if (error) {
      if (error.code === 'P0002')
        return serviceFailure('NOT_FOUND', 'Vehicle not found.');
      if (error.code === '42501')
        return serviceFailure('FORBIDDEN', 'Sign in to search your garage.');
      if (error.code?.startsWith('22') || error.code?.startsWith('23'))
        return serviceFailure('VALIDATION', 'Check the search text.');
      return serviceFailure(
        'UNAVAILABLE',
        'Search is unavailable. Check your connection and retry.',
      );
    }
    return serviceSuccess(data as GarageSearchResult[]);
  }
}
