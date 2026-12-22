import type { SQLiteDatabase } from 'expo-sqlite';

let database: Promise<SQLiteDatabase> | undefined;

export function getLocalDatabase() {
  database ??= import('expo-sqlite').then(({ openDatabaseAsync }) =>
    openDatabaseAsync('project-car-garage.db'),
  );
  return database;
}
