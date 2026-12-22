import { getLocalDatabase } from './localDatabase.ts';

async function database() {
  const db = await getLocalDatabase();
  await db.execAsync(
    'create table if not exists device_preferences (owner_id text not null, preference_key text not null, value text not null, primary key(owner_id,preference_key))',
  );
  return db;
}
export const devicePreferences = {
  async get(ownerId: string, key: string): Promise<string | null> {
    const db = await database();
    return (
      (
        await db.getFirstAsync<{ value: string }>(
          'select value from device_preferences where owner_id=? and preference_key=?',
          ownerId,
          key,
        )
      )?.value ?? null
    );
  },
  async set(ownerId: string, key: string, value: string) {
    const db = await database();
    await db.runAsync(
      'insert into device_preferences(owner_id,preference_key,value) values(?,?,?) on conflict(owner_id,preference_key) do update set value=excluded.value',
      ownerId,
      key,
      value,
    );
  },
  async remove(ownerId: string, key: string) {
    const db = await database();
    await db.runAsync(
      'delete from device_preferences where owner_id=? and preference_key=?',
      ownerId,
      key,
    );
  },
};
