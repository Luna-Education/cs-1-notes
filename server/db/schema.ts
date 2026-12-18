// Database tables. Edit this file, then run `npm run db:generate` to write a
// migration into server/db/migrations; the server applies pending migrations
// when it starts. Column names are camelCase here and snake_case in Postgres.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// A person, as Canvas identifies them in an LTI launch: `sub` is their
// Canvas user id and `iss` says which Canvas sent it.
export const users = pgTable(
  'users',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    ltiIssuer: text().notNull(),
    ltiSubject: text().notNull(),
    name: text(),
    email: text(),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.ltiIssuer, t.ltiSubject)],
);

// A Canvas course (the LTI "context").
export const courses = pgTable(
  'courses',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    ltiIssuer: text().notNull(),
    ltiContextId: text().notNull(),
    title: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.ltiIssuer, t.ltiContextId)],
);

// Who is in which course, and whether they teach it. Updated on each launch
// from the roles Canvas sends. test_student is Canvas's Student View "Test
// Student": its progress is saved, but Canvas won't take scores for it.
export const enrollments = pgTable(
  'enrollments',
  {
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: integer()
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    role: text({ enum: ['learner', 'instructor', 'test_student'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId] })],
);

// A Canvas assignment that launches the notes. It covers one page's
// activities of one kind, and scores go back to its line item (the
// assignment's gradebook column).
export const activityLinks = pgTable(
  'activity_links',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    courseId: integer()
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    ltiResourceLinkId: text().notNull(),
    page: text().notNull(), // e.g. "memory/pointers"
    kind: text({ enum: ['participation', 'challenge'] }).notNull(),
    lineItemUrl: text(),
    title: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.courseId, t.ltiResourceLinkId)],
);

// A student's score on one Canvas assignment, and whether Canvas has it.
// Each change bumps pendingVersion; the sender (grades.ts) records the version
// it sent in sentVersion, so a change that arrives mid-send is sent again.
// A failed send waits until retryAt, backing off, so the gradebook catches up
// after a Canvas outage without hammering it.
export const scoreSyncs = pgTable(
  'score_syncs',
  {
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activityLinkId: integer()
      .notNull()
      .references(() => activityLinks.id, { onDelete: 'cascade' }),
    pendingVersion: integer().notNull().default(1),
    sentVersion: integer().notNull().default(0),
    sentScore: doublePrecision(), // fraction 0..1 that Canvas last accepted
    sentAt: timestamp({ withTimezone: true }),
    failures: integer().notNull().default(0),
    retryAt: timestamp({ withTimezone: true }),
    lastError: text(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.activityLinkId] })],
);

// A login started by Canvas (the LTI "OIDC login"), waiting for its launch.
// Each row is used once: the launch deletes it, so a launch can't be replayed.
export const ltiStates = pgTable('lti_states', {
  state: text().primaryKey(),
  nonce: text().notNull(),
  createdAt: createdAt(),
});

// A signed-in browser. `id` is a SHA-256 hash of the cookie's token, so a
// database leak doesn't leak working sessions.
export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: integer().references(() => courses.id, { onDelete: 'cascade' }),
    activityLinkId: integer().references(() => activityLinks.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.expiresAt)],
);

// Every submission, kept for review. `activityId` is the full id from the
// page, e.g. "memory/pointers/mc-declaration".
export const attempts = pgTable(
  'attempts',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activityId: text().notNull(),
    response: jsonb().notNull(),
    correct: boolean().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.activityId)],
);

// One row per student and activity, kept up to date on each attempt so
// scores are a quick lookup instead of a scan of `attempts`.
export const activityProgress = pgTable(
  'activity_progress',
  {
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activityId: text().notNull(),
    attempts: integer().notNull().default(0),
    firstTryCorrect: boolean().notNull(),
    completedAt: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.activityId] })],
);
