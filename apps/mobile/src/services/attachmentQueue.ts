import type {
  AttachmentService,
  AttachmentType,
  UtcTimestamp,
  Uuid,
} from '@project-car-garage/domain';
import type { SQLiteDatabase } from 'expo-sqlite';

export type LocalAttachmentStatus = 'local' | 'pending' | 'uploaded' | 'failed';

export type LocalAttachment = Readonly<{
  id: Uuid;
  type: AttachmentType;
  localUri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  vehicleId: Uuid | null;
  inboxItemId: Uuid | null;
  status: LocalAttachmentStatus;
  storagePath: string | null;
  lastError: string | null;
  createdAt: UtcTimestamp;
}>;

export type AddLocalAttachmentInput = Omit<
  LocalAttachment,
  'inboxItemId' | 'status' | 'storagePath' | 'lastError' | 'createdAt'
>;

export interface LocalAttachmentStore {
  add(input: AddLocalAttachmentInput): Promise<LocalAttachment>;
  listDrafts(): Promise<readonly LocalAttachment[]>;
  listPending(): Promise<readonly LocalAttachment[]>;
  listForInbox(inboxItemId: Uuid): Promise<readonly LocalAttachment[]>;
  markPendingInbox(ids: readonly Uuid[]): Promise<void>;
  attachToInbox(ids: readonly Uuid[], inboxItemId: Uuid): Promise<void>;
  markUploaded(id: Uuid, storagePath: string): Promise<void>;
  markFailed(id: Uuid, message: string): Promise<void>;
  remove(id: Uuid): Promise<void>;
}

type AttachmentRow = {
  id: string;
  attachment_type: AttachmentType;
  local_uri: string;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  vehicle_id: string | null;
  inbox_item_id: string | null;
  status: LocalAttachmentStatus;
  storage_path: string | null;
  last_error: string | null;
  created_at: string;
};

function mapRow(row: AttachmentRow): LocalAttachment {
  return {
    id: row.id as Uuid,
    type: row.attachment_type,
    localUri: row.local_uri,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    vehicleId: row.vehicle_id as Uuid | null,
    inboxItemId: row.inbox_item_id as Uuid | null,
    status: row.status,
    storagePath: row.storage_path,
    lastError: row.last_error,
    createdAt: row.created_at as UtcTimestamp,
  };
}

class SqliteLocalAttachmentStore implements LocalAttachmentStore {
  private database?: Promise<SQLiteDatabase>;
  private initialized = false;

  private async getDatabase() {
    this.database ??= import('expo-sqlite').then(({ openDatabaseAsync }) =>
      openDatabaseAsync('project-car-garage.db'),
    );
    const database = await this.database;
    if (!this.initialized) {
      await database.execAsync(`
        create table if not exists local_attachments (
          id text primary key,
          attachment_type text not null check (attachment_type in ('photo', 'audio')),
          local_uri text not null,
          file_name text not null,
          mime_type text not null,
          size_bytes integer,
          vehicle_id text,
          inbox_item_id text,
          status text not null check (status in ('local', 'pending', 'uploaded', 'failed')),
          storage_path text,
          last_error text,
          created_at text not null
        );
        create index if not exists local_attachments_pending_idx
        on local_attachments (status, created_at);
      `);
      this.initialized = true;
    }
    return database;
  }

  async add(input: AddLocalAttachmentInput) {
    const database = await this.getDatabase();
    const createdAt = new Date().toISOString();
    await database.runAsync(
      `insert into local_attachments (
        id, attachment_type, local_uri, file_name, mime_type, size_bytes,
        vehicle_id, status, created_at
      ) values (?, ?, ?, ?, ?, ?, ?, 'local', ?)`,
      input.id,
      input.type,
      input.localUri,
      input.fileName,
      input.mimeType,
      input.sizeBytes,
      input.vehicleId,
      createdAt,
    );
    return {
      ...input,
      inboxItemId: null,
      status: 'local' as const,
      storagePath: null,
      lastError: null,
      createdAt: createdAt as UtcTimestamp,
    };
  }

  async listDrafts() {
    const database = await this.getDatabase();
    const rows = await database.getAllAsync<AttachmentRow>(
      `select * from local_attachments
       where inbox_item_id is null and status = 'local'
       order by created_at, id`,
    );
    return rows.map(mapRow);
  }

  async listPending() {
    const database = await this.getDatabase();
    const rows = await database.getAllAsync<AttachmentRow>(
      `select * from local_attachments
       where inbox_item_id is not null and status in ('pending', 'failed')
       order by created_at, id`,
    );
    return rows.map(mapRow);
  }

  async listForInbox(inboxItemId: Uuid) {
    const database = await this.getDatabase();
    const rows = await database.getAllAsync<AttachmentRow>(
      `select * from local_attachments
       where inbox_item_id = ?
       order by created_at, id`,
      inboxItemId,
    );
    return rows.map(mapRow);
  }

  async markPendingInbox(ids: readonly Uuid[]) {
    const database = await this.getDatabase();
    await database.withTransactionAsync(async () => {
      for (const id of ids) {
        await database.runAsync(
          `update local_attachments set status = 'pending'
           where id = ? and inbox_item_id is null`,
          id,
        );
      }
    });
  }

  async attachToInbox(ids: readonly Uuid[], inboxItemId: Uuid) {
    const database = await this.getDatabase();
    await database.withTransactionAsync(async () => {
      for (const id of ids) {
        await database.runAsync(
          `update local_attachments
           set inbox_item_id = ?, status = 'pending', last_error = null
           where id = ? and inbox_item_id is null`,
          inboxItemId,
          id,
        );
      }
    });
  }

  async markUploaded(id: Uuid, storagePath: string) {
    const database = await this.getDatabase();
    await database.runAsync(
      `update local_attachments
       set status = 'uploaded', storage_path = ?, last_error = null
       where id = ?`,
      storagePath,
      id,
    );
  }

  async markFailed(id: Uuid, message: string) {
    const database = await this.getDatabase();
    await database.runAsync(
      `update local_attachments set status = 'failed', last_error = ? where id = ?`,
      message,
      id,
    );
  }

  async remove(id: Uuid) {
    const database = await this.getDatabase();
    await database.runAsync(
      'delete from local_attachments where id = ? and inbox_item_id is null',
      id,
    );
  }
}

export const localAttachmentStore = new SqliteLocalAttachmentStore();

export async function uploadPendingAttachments(
  service: AttachmentService,
  store: LocalAttachmentStore,
) {
  const pending = await store.listPending();
  let uploaded = 0;
  for (const attachment of pending) {
    if (!attachment.inboxItemId) continue;
    try {
      const result = await service.upload({
        id: attachment.id,
        inboxItemId: attachment.inboxItemId,
        type: attachment.type,
        localUri: attachment.localUri,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      });
      if (result.ok) {
        await store.markUploaded(attachment.id, result.data.storagePath);
        uploaded += 1;
      } else {
        await store.markFailed(attachment.id, result.error.message);
      }
    } catch {
      await store.markFailed(attachment.id, 'Upload will retry when online.');
    }
  }
  return { pending: pending.length - uploaded, uploaded };
}
