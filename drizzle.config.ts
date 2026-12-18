// Config for drizzle-kit (npm run db:generate, db:migrate, db:studio).
import { defineConfig } from 'drizzle-kit';

// Read DB_URL from .env when it exists.
try {
  process.loadEnvFile();
} catch {}

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  casing: 'snake_case',
  dbCredentials: { url: process.env.DB_URL ?? '' },
});
