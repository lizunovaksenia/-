import { isAdminEmail, sessionEmail } from "@/lib/email-auth";
import { isBotToken, isTelegramGroupId, saveTelegramConfig, telegramSummary } from "@/lib/telegram-config";

type Chat = { id?: number; title?: string; type?: string; username?: string };
type Updates = { message?: { chat?: Chat }; my_chat_member?: { chat?: Chat } }[];

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function telegram<T>(token: string, method: string, parameters: object = {}) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parameters),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.json() as { ok: boolean; result?: T };
  return { status: response.status, data: body.ok ? body.result : undefined };
}

async function isAdmin() {
  const email = await sessionEmail();
  return Boolean(email && isAdminEmail(email));
}

function privateGroup(chat?: Chat) {
  return chat && (chat.type === "group" || chat.type === "supergroup") && !chat.username &&
    typeof chat.id === "number" && isTelegramGroupId(String(chat.id));
}

export async function GET() {
  if (!await isAdmin()) return reply({ error: "Действие доступно администратору." }, 403);
  return reply({ chat: await telegramSummary() });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Недопустимый источник запроса." }, 403);
  if (!await isAdmin()) return reply({ error: "Действие доступно администратору." }, 403);
  const body = await request.json().catch(() => null) as { action?: unknown; token?: unknown; chat?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!isBotToken(token)) return reply({ error: "Введите токен бота из BotFather." }, 400);

  try {
    if (body?.action === "discover") {
      const updates = await telegram<Updates>(token, "getUpdates", { limit: 100, timeout: 0 });
      if (!updates.data) {
        return reply({ error: updates.status === 409
          ? "Бот уже использует вебхук. Введите ID рабочего чата вручную или подключите отдельного бота."
          : "Не удалось прочитать обновления. Проверьте токен бота." }, 400);
      }
      const groups = new Map<string, string>();
      for (const update of updates.data) {
        const chat = update.my_chat_member?.chat ?? update.message?.chat;
        if (privateGroup(chat)) groups.set(String(chat!.id), chat!.title || "Группа Telegram");
      }
      return reply({ groups: [...groups].map(([id, title]) => ({ id, title })) });
    }

    if (body?.action !== "connect") return reply({ error: "Неизвестное действие." }, 400);
    const id = typeof body.chat === "string" ? body.chat.trim() : "";
    if (!isTelegramGroupId(id)) return reply({ error: "Выберите закрытую группу или введите её числовой ID со знаком минус." }, 400);
    const result = await telegram<Chat>(token, "getChat", { chat_id: id });
    if (!privateGroup(result.data) || String(result.data?.id) !== id) {
      return reply({ error: "Бот не видит закрытую группу. Добавьте его в нужный чат и проверьте ID." }, 400);
    }
    const title = result.data?.title || "Группа Telegram";
    await saveTelegramConfig(token, id, title);
    return reply({ chat: { chat: id, title } });
  } catch {
    return reply({ error: "Не удалось связаться с Telegram или сохранить настройки. Попробуйте позже." }, 503);
  }
}
