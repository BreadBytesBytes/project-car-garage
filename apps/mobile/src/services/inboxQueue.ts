import {
  serviceFailure,
  serviceSuccess,
  type CaptureInboxItemInput,
  type InboxItem,
  type InboxService,
  type ServiceResult,
} from '@project-car-garage/domain';
import type { SQLiteDatabase } from 'expo-sqlite';

export type PendingInboxCapture = Readonly<{
  id: number;
  input: CaptureInboxItemInput;
  createdAt: string;
  retryCount: number;
  lastError: string | null;
}>;

export interface PendingInboxCaptureStore {
  add(input: CaptureInboxItemInput): Promise<number>;
  list(): Promise<readonly PendingInboxCapture[]>;
  remove(id: number): Promise<void>;
  recordFailure(id: number, message: string): Promise<void>;
}

export type SaveInboxCaptureResult = Readonly<{
  state: 'saved' | 'queued';
  item?: InboxItem;
}>;

type InboxCaptured = (
  item: InboxItem,
  input: CaptureInboxItemInput,
) => Promise<void>;

type PendingRow = {
  id: number;
  payload: string;
  created_at: string;
  retry_count: number;
  last_error: string | null;
};

// ponytail: P7-02 replaces this at-least-once queue with idempotent generic sync.
class SqlitePendingInboxCaptureStore implements PendingInboxCaptureStore {
  private database?: Promise<SQLiteDatabase>;
  private initialized = false;

  private async getDatabase() {
    this.database ??= import('expo-sqlite').then(({ openDatabaseAsync }) =>
      openDatabaseAsync('project-car-garage.db'),
    );
    const database = await this.database;
    if (!this.initialized) {
      await database.execAsync(`
        create table if not exists pending_inbox_captures (
          id integer primary key autoincrement,
          payload text not null,
          created_at text not null,
          retry_count integer not null default 0,
          last_error text
        );
      `);
      this.initialized = true;
    }
    return database;
  }

  async add(input: CaptureInboxItemInput) {
    const database = await this.getDatabase();
    const result = await database.runAsync(
      'insert into pending_inbox_captures (payload, created_at) values (?, ?)',
      JSON.stringify(input),
      new Date().toISOString(),
    );
    return result.lastInsertRowId;
  }

  async list() {
    const database = await this.getDatabase();
    const rows = await database.getAllAsync<PendingRow>(
      'select * from pending_inbox_captures order by created_at, id',
    );
    return rows.map((row) => ({
      id: row.id,
      input: JSON.parse(row.payload) as CaptureInboxItemInput,
      createdAt: row.created_at,
      retryCount: row.retry_count,
      lastError: row.last_error,
    }));
  }

  async remove(id: number) {
    const database = await this.getDatabase();
    await database.runAsync(
      'delete from pending_inbox_captures where id = ?',
      id,
    );
  }

  async recordFailure(id: number, message: string) {
    const database = await this.getDatabase();
    await database.runAsync(
      `update pending_inbox_captures
       set retry_count = retry_count + 1, last_error = ?
       where id = ?`,
      message,
      id,
    );
  }
}

export const pendingInboxCaptureStore = new SqlitePendingInboxCaptureStore();

export async function saveInboxCapture(
  service: InboxService | null,
  store: PendingInboxCaptureStore,
  input: CaptureInboxItemInput,
  onCaptured?: InboxCaptured,
): Promise<ServiceResult<SaveInboxCaptureResult>> {
  let pendingId: number;
  try {
    pendingId = await store.add(input);
  } catch {
    return serviceFailure(
      'UNAVAILABLE',
      'Unable to save this capture locally. Try again.',
    );
  }

  if (!service) return serviceSuccess({ state: 'queued' });

  try {
    const result = await service.capture(input);
    if (result.ok) {
      await onCaptured?.(result.data, input);
      await store.remove(pendingId);
      return serviceSuccess({ state: 'saved', item: result.data });
    }
    if (
      result.error.code !== 'UNEXPECTED' &&
      result.error.code !== 'UNAVAILABLE'
    ) {
      await store.remove(pendingId);
      return result;
    }
    await store.recordFailure(pendingId, result.error.message);
  } catch {
    await store.recordFailure(pendingId, 'Network request failed.');
  }

  return serviceSuccess({ state: 'queued' });
}

export async function retryPendingInboxCaptures(
  service: InboxService,
  store: PendingInboxCaptureStore,
  onCaptured?: InboxCaptured,
) {
  const pending = await store.list();
  let synced = 0;
  for (const capture of pending) {
    try {
      const result = await service.capture(capture.input);
      if (result.ok) {
        await onCaptured?.(result.data, capture.input);
        await store.remove(capture.id);
        synced += 1;
      } else {
        await store.recordFailure(capture.id, result.error.message);
      }
    } catch {
      await store.recordFailure(capture.id, 'Network request failed.');
    }
  }
  return { pending: pending.length - synced, synced };
}
