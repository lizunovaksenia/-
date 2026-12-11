import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const members = sqliteTable("members", {
  email: text().primaryKey(),
  name: text().notNull(),
  role: text({ enum: ["manager", "lead"] }).notNull(),
  builder: text().notNull(),
  city: text().notNull(),
  lead: text().notNull(),
});

export const rates = sqliteTable("rates", {
  builder: text().notNull(),
  city: text().notNull(),
  manager: real().notNull(),
  lead: real().notNull(),
}, (table) => [primaryKey({ columns: [table.builder, table.city] })]);

export const accounts = sqliteTable("accounts", {
  email: text().primaryKey(),
  password: text().notNull(),
  revision: text().notNull(),
  last_setup: text(),
});

export const sessions = sqliteTable("sessions", {
  token: text().primaryKey(),
  email: text().notNull(),
  revision: text().notNull(),
  expires: integer().notNull(),
}, table => [index("sessions_expires").on(table.expires)]);

export const invites = sqliteTable("invites", {
  email: text().primaryKey(),
  token: text().notNull(),
  expires: integer().notNull(),
});

export const authAttempts = sqliteTable("auth_attempts", {
  key: text().primaryKey(),
  expires: integer().notNull(),
  count: integer().notNull(),
}, table => [index("auth_attempts_expires").on(table.expires)]);

export const registryConnection = sqliteTable("registry_connection", {
  id: integer().primaryKey(),
  token_hash: text().notNull(),
});

export const registrySnapshot = sqliteTable("registry_snapshot", {
  id: integer().primaryKey(),
  captured_at: integer().notNull(),
  updated_at: integer().notNull(),
  row_count: integer().notNull(),
  payload: text().notNull(),
});

export const applicationDeliveries = sqliteTable("application_deliveries", {
  id: text().primaryKey(),
  email: text().notNull(),
  sent: integer().notNull().default(0),
  created_at: integer().notNull(),
}, table => [index("application_deliveries_created_at").on(table.created_at)]);

export const telegramSettings = sqliteTable("telegram_settings", {
  id: integer().primaryKey(),
  chat: text().notNull(),
  title: text().notNull(),
  encrypted_token: text().notNull(),
});
