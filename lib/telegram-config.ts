import { env } from "cloudflare:workers";

export const isBotToken = (token: string) => token.length <= 120 && /^\d+:[A-Za-z0-9_-]+$/.test(token);
export const isTelegramGroupId = (chat: string) => /^-[1-9]\d{0,18}$/.test(chat);

async function settingsKey() {
  const value = env.TELEGRAM_SETTINGS_KEY ?? "";
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("Telegram settings key unavailable");
  return crypto.subtle.importKey("raw", Uint8Array.from(Buffer.from(value, "hex")), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function telegramSummary() {
  return (await env.DB?.prepare("SELECT chat,title FROM telegram_settings WHERE id=1").first<{ chat: string; title: string }>()) ?? null;
}

export async function telegramConfig() {
  const row = await env.DB?.prepare("SELECT chat,encrypted_token FROM telegram_settings WHERE id=1")
    .first<{ chat: string; encrypted_token: string }>();
  if (!row) return null;
  const bytes = Uint8Array.from(Buffer.from(row.encrypted_token, "base64"));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await settingsKey(), bytes.slice(12));
  return { token: new TextDecoder().decode(plain), chat: row.chat };
}

export async function saveTelegramConfig(token: string, chat: string, title: string) {
  if (!env.DB) throw new Error("Database unavailable");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await settingsKey(), new TextEncoder().encode(token));
  const blob = Buffer.concat([iv, new Uint8Array(cipher)]).toString("base64");
  await env.DB.prepare("INSERT INTO telegram_settings(id,chat,title,encrypted_token) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET chat=excluded.chat,title=excluded.title,encrypted_token=excluded.encrypted_token").bind(chat, title, blob).run();
}
