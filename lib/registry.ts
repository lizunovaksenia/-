import { env } from "cloudflare:workers";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const workspaceSpreadsheet = "1jl3OwAg9jmdtmxxaqOe-zpFDW9WP9yLb0Y8kxAOc1aU";
export const workspaceTab = "Страхование рассрочки";
export const maxRegistryBytes = 1_500_000;

export type Entry = {
  id: number; month: string; client: string; status: string; insurer: string;
  coverage: string; premium: number | null; managerCommission: number | null;
  leadCommission: number | null; city: string; manager: string; lead: string;
};

export const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

function database() {
  if (!env.DB) throw new Error("Database unavailable");
  return env.DB;
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function createRegistryToken() {
  const token = randomBytes(32).toString("hex");
  await database().prepare("INSERT INTO registry_connection(id,token_hash) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash")
    .bind(hash(token)).run();
  return token;
}

export async function registryTokenIsValid(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const stored = await database().prepare("SELECT token_hash FROM registry_connection WHERE id=1").first<string>("token_hash");
  return Boolean(stored && timingSafeEqual(Buffer.from(hash(token), "hex"), Buffer.from(stored, "hex")));
}

export async function registryState() {
  const [connection, snapshot] = await database().batch<{ updated_at?: number; row_count?: number }>([
    database().prepare("SELECT id FROM registry_connection WHERE id=1"),
    database().prepare("SELECT updated_at,row_count FROM registry_snapshot WHERE id=1"),
  ]);
  return {
    configured: Boolean(connection.results.length),
    updatedAt: snapshot.results[0]?.updated_at ?? null,
    rowCount: snapshot.results[0]?.row_count ?? null,
  };
}

export class RegistryError extends Error {}

export async function readRegistry() {
  const snapshot = await database().prepare("SELECT payload,updated_at FROM registry_snapshot WHERE id=1")
    .first<{ payload: string; updated_at: number }>();
  if (!snapshot) throw new RegistryError("Реестр ещё не синхронизирован. Первый запуск настраивается в разделе «Управление».");
  return { rows: JSON.parse(snapshot.payload) as Entry[], updatedAt: snapshot.updated_at };
}

function safeText(value: unknown, limit: number) {
  return typeof value === "string" && value.length <= limit;
}

function safeMoney(value: unknown) {
  return value === null || (typeof value === "number" && Number.isFinite(value) && Number.isSafeInteger(Math.round(value * 100)));
}

export function validateRegistry(input: unknown) {
  if (!input || typeof input !== "object") throw new RegistryError("Неверный формат реестра.");
  const { spreadsheetId, tab, capturedAt, rows } = input as Record<string, unknown>;
  if (spreadsheetId !== workspaceSpreadsheet || tab !== workspaceTab) throw new RegistryError("Источник не совпадает с настроенной таблицей.");
  const now = Date.now();
  if (typeof capturedAt !== "number" || !Number.isSafeInteger(capturedAt) || capturedAt < now - 86_400_000 || capturedAt > now + 300_000) {
    throw new RegistryError("Дата выгрузки недействительна.");
  }
  if (!Array.isArray(rows) || !rows.length) throw new RegistryError("В выгрузке нет записей.");
  const ids = new Set<number>();
  const entries: Entry[] = rows.map(row => {
    if (!Array.isArray(row) || row.length !== 12) throw new RegistryError("Неверное число полей в записи.");
    const [id, month, client, status, insurer, coverage, premium, managerCommission, leadCommission, city, manager, lead] = row;
    if (!Number.isSafeInteger(id) || id < 2 || ids.has(id) || !client ||
      ![month, status, insurer, coverage, city, manager, lead].every(value => safeText(value, 240)) ||
      !safeText(client, 400) || ![premium, managerCommission, leadCommission].every(safeMoney)) {
      throw new RegistryError("В выгрузке есть некорректная запись.");
    }
    ids.add(id);
    return { id, month, client, status: status || "—", insurer, coverage, premium, managerCommission, leadCommission, city, manager, lead };
  });
  entries.sort((a, b) => b.id - a.id);
  return { entries, capturedAt };
}

export async function storeRegistry(token: string, capturedAt: number, entries: Entry[]) {
  const payload = JSON.stringify(entries);
  if (new TextEncoder().encode(payload).length > maxRegistryBytes) throw new RegistryError("Выгрузка слишком большая.");
  const timestamp = Date.now();
  const result = await database().prepare(
    "INSERT INTO registry_snapshot(id,captured_at,updated_at,row_count,payload) SELECT 1,?,?,?,? FROM registry_connection WHERE id=1 AND token_hash=? ON CONFLICT(id) DO UPDATE SET captured_at=excluded.captured_at,updated_at=excluded.updated_at,row_count=excluded.row_count,payload=excluded.payload WHERE excluded.captured_at>registry_snapshot.captured_at",
  ).bind(capturedAt, timestamp, entries.length, payload, hash(token)).run();
  return result.meta.changes === 1;
}
