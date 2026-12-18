// The database connection, from DB_URL. Without DB_URL the server still runs
// and checks answers; it just doesn't save anything.
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema.ts';

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

function connect(url: string) {
  return drizzle({
    // onnotice: skip Postgres's "already exists, skipping" chatter from migrations
    client: postgres(url, { onnotice: () => {} }),
    schema,
    casing: 'snake_case',
  });
}

export type Database = ReturnType<typeof connect>;

export const db: Database | null = process.env.DB_URL ? connect(process.env.DB_URL) : null;

// Applies any migrations the database doesn't have yet. Drizzle records the
// ones it has run, so this is safe to call on every start.
export async function migrateDatabase(): Promise<void> {
  if (db) await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}

export async function closeDatabase(): Promise<void> {
  await db?.$client.end();
}
