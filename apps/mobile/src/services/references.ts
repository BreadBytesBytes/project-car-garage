import {
  serviceFailure,
  serviceSuccess,
  type PrivateReference,
  type PrivateReferenceService,
  type ReferenceScope,
  type SavePrivateReferenceInput,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
export type ReferenceRow = {
  id: string;
  vehicle_id: string | null;
  task_id: string | null;
  source_inbox_item_id: string | null;
  title: string;
  url: string | null;
  notes: string | null;
  kind: PrivateReference['kind'];
  revision: number;
  archived_at: string | null;
  created_at: string;
};
function map(row: ReferenceRow): PrivateReference {
  return {
    id: row.id as Uuid,
    vehicleId: row.vehicle_id as Uuid | null,
    taskId: row.task_id as Uuid | null,
    sourceInboxItemId: row.source_inbox_item_id as Uuid | null,
    title: row.title,
    url: row.url,
    notes: row.notes,
    kind: row.kind,
    revision: row.revision,
    archivedAt: row.archived_at as PrivateReference['archivedAt'],
    createdAt: row.created_at as PrivateReference['createdAt'],
  };
}
function failure(error: { code?: string } | null) {
  const code = error?.code;
  return serviceFailure(
    code === 'P0002'
      ? 'NOT_FOUND'
      : code === '42501'
        ? 'FORBIDDEN'
        : code === 'P0001' || code === '23505'
          ? 'CONFLICT'
          : code?.startsWith('23') || code?.startsWith('22')
            ? 'VALIDATION'
            : 'UNAVAILABLE',
    code === 'P0001'
      ? 'Reference changed. Reload before editing.'
      : code === 'P0002'
        ? 'Reference or context not found.'
        : 'Reference could not be saved or loaded. Check its context and retry; your entries are retained.',
  );
}
export class SupabaseReferenceService implements PrivateReferenceService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }
  async list(scope: ReferenceScope = {}) {
    if ((scope.query?.length ?? 0) > 200)
      return serviceFailure('VALIDATION', 'Keep search under 201 characters.');
    const { data, error } = await this.client.rpc('get_private_references', {
      requested_vehicle_id: scope.vehicleId ?? null,
      requested_task_id: scope.taskId ?? null,
      include_archived: scope.includeArchived ?? false,
      search_text: scope.query?.trim() ?? '',
    });
    return error || !data
      ? failure(error)
      : serviceSuccess((data as ReferenceRow[]).map(map));
  }
  async get(id: Uuid) {
    return this.one('get_private_reference', { requested_reference_id: id });
  }
  async save(input: SavePrivateReferenceInput) {
    if (
      !input.title.trim() ||
      input.title.trim().length > 200 ||
      (input.notes?.length ?? 0) > 10000 ||
      !['forum', 'product', 'video', 'technical', 'other'].includes(
        input.kind,
      ) ||
      (input.url?.trim() &&
        (!/^https?:\/\/[^\s]+$/.test(input.url.trim()) ||
          input.url.trim().length > 2048))
    )
      return serviceFailure(
        'VALIDATION',
        'Enter a title and a valid HTTP(S) URL, and keep notes under 10,001 characters.',
      );
    return this.one('save_private_reference', {
      requested_reference_id: input.id,
      reference_title: input.title.trim(),
      reference_url: input.url?.trim() || null,
      reference_notes: input.notes?.trim() || null,
      reference_kind: input.kind,
      context_vehicle_id: input.vehicleId ?? null,
      context_task_id: input.taskId ?? null,
      source_inbox_id: input.sourceInboxItemId ?? null,
      expected_revision: input.revision ?? null,
    });
  }
  async archive(id: Uuid, archived: boolean) {
    return this.one('set_private_reference_archived', {
      requested_reference_id: id,
      archive_reference: archived,
    });
  }
  private async one(name: string, args: Record<string, unknown>) {
    const { data, error } = await this.client.rpc(name, args);
    return error || !data
      ? failure(error)
      : serviceSuccess(map(data as ReferenceRow));
  }
}
