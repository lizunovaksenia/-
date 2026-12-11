import { env } from "cloudflare:workers";
import { isAdminEmail, sessionEmail } from "@/lib/email-auth";
import { calculate } from "@/lib/insurance";
import { telegramConfig } from "@/lib/telegram-config";
import {
  InvalidApplication, TelegramRejected, documentTypes, formatApplication, maxDocumentsBytes, maxFileBytes, maxFiles, readClients, sendApplication,
} from "@/lib/telegram-application";

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Недопустимый источник запроса." }, 403);
  const email = await sessionEmail();
  const db = env.DB;
  if (!email || !db || (!isAdminEmail(email) && !await db.prepare("SELECT 1 FROM members WHERE email=?").bind(email).first())) {
    return reply({ error: "Войдите в свой аккаунт." }, 403);
  }
  const config = await telegramConfig();
  if (!config) return reply({ error: "Отправка в Telegram ещё не подключена." }, 503);
  if (!request.body || !request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    return reply({ error: "Проверьте форму заявки." }, 400);
  }

  let bytes = 0;
  let form: FormData;
  try {
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maxDocumentsBytes + 1024 * 1024) throw new InvalidApplication("Прикрепите не более 15 МБ документов.");
        controller.enqueue(chunk);
      },
    });
    form = await new Response(request.body.pipeThrough(limit), { headers: request.headers }).formData();
  } catch (error) {
    return reply({ error: error instanceof InvalidApplication ? error.message : "Проверьте форму и размер документов." }, 400);
  }

  const id = String(form.get("id") ?? "");
  const due = String(form.get("due") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || !validDate(due)) return reply({ error: "Укажите дату, к которой нужен полис." }, 400);
  const amount = Number(form.get("amount"));
  const months = Number(form.get("months"));
  const age = Number(form.get("age"));
  const sex = form.get("sex");
  if (!Number.isSafeInteger(Math.round(amount * 100)) || amount <= 0 ||
      !Number.isInteger(months) || months < 1 || months > 120 ||
      !Number.isInteger(age) || age < 1 || age > 120 || (sex !== "male" && sex !== "female")) {
    return reply({ error: "Пересчитайте предложение и откройте заявку заново." }, 400);
  }
  const offer = calculate({ amount, months, age, sex }).find(offer => offer.id === form.get("offer"));
  if (!offer || offer.premium == null) return reply({ error: "Предложение больше недоступно. Пересчитайте его." }, 400);

  const documents = form.getAll("documents");
  if (documents.length > maxFiles || documents.some(file => !(file instanceof File))) {
    return reply({ error: "Можно приложить до 9 документов." }, 400);
  }
  const files = documents as File[];
  const extensions = documentTypes.split(",");
  if (files.some(file => !file.size || file.size > maxFileBytes || !extensions.some(ext => file.name.toLowerCase().endsWith(ext))) ||
    files.reduce((sum, file) => sum + file.size, 0) > maxDocumentsBytes) {
    return reply({ error: "Допустимы PDF, изображения и Word. До 10 МБ на файл и 15 МБ всего." }, 400);
  }

  let text: string;
  try {
    const clients = readClients(JSON.parse(String(form.get("clients") ?? "")));
    text = formatApplication({ id, insurer: offer.insurer, coverage: offer.coverage, premium: offer.premium, amount, months, due, clients, email, documents: files });
  } catch (error) {
    return reply({ error: error instanceof InvalidApplication ? error.message : "Проверьте данные клиентов." }, 400);
  }
  const now = Date.now();
  const [, held] = await db.batch([
    db.prepare("DELETE FROM application_deliveries WHERE created_at<?").bind(now - 30 * 86_400_000),
    db.prepare("INSERT OR IGNORE INTO application_deliveries(id,email,created_at) VALUES(?,?,?)").bind(id, email, now),
  ]);
  if (held.meta.changes !== 1) {
    const sent = await db.prepare("SELECT sent FROM application_deliveries WHERE id=? AND email=?").bind(id, email).first<number>("sent");
    if (sent === 1) return reply({ ok: true });
    return reply({ error: "Отправка уже начата. Проверьте наличие заявки в чате, прежде чем отправлять новую.", uncertain: true, id }, 409);
  }

  try {
    const caption = `Заявка · ${offer.insurer}\nПолис нужен к: ${due.split("-").reverse().join(".")}\nНомер: ${id}\nВсе данные в файле «Данные заявки.txt».`;
    await sendApplication(config, text, caption, files);
  } catch (error) {
    if (error instanceof TelegramRejected) {
      await db.prepare("DELETE FROM application_deliveries WHERE id=? AND email=? AND sent=0").bind(id, email).run();
      return reply({ error: error.message }, 502);
    }
    return reply({ error: "Telegram не подтвердил доставку. Проверьте заявку в чате по номеру, прежде чем отправлять новую.", uncertain: true, id }, 502);
  }
  await db.prepare("UPDATE application_deliveries SET sent=1 WHERE id=? AND email=?").bind(id, email).run();
  return reply({ ok: true });
}
