export const maxFiles = 9;
export const maxFileBytes = 10 * 1024 * 1024;
export const maxDocumentsBytes = 15 * 1024 * 1024;
export const documentTypes = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx";

export const clientFields = [
  ["name", "ФИО"],
  ["height", "Рост, см"],
  ["weight", "Вес, кг"],
  ["workplace", "Место работы"],
  ["position", "Должность"],
] as const;
type Client = Record<(typeof clientFields)[number][0], string>;

const rubles = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" });

export class InvalidApplication extends Error {}
export class TelegramRejected extends Error {}

export function readClients(value: unknown): Client[] {
  if (!Array.isArray(value) || value.length < 1) throw new InvalidApplication("Добавьте хотя бы одного клиента.");
  return value.map((client, index) => {
    if (!client || typeof client !== "object") throw new InvalidApplication("Проверьте данные клиента.");
    const entries = clientFields.map(([key, label]) => {
      const value: unknown = client[key];
      const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (key === "name" && !text) throw new InvalidApplication(`Укажите ФИО клиента №${index + 1}.`);
      if (text.length > 160) throw new InvalidApplication(`Сократите поле «${label}» клиента №${index + 1}.`);
      if ((key === "height" || key === "weight") && text && (!/^\d+(?:[.,]\d+)?$/.test(text) || !(Number(text.replace(",", ".")) > 0))) {
        throw new InvalidApplication(`Укажите число больше нуля в поле «${label}» клиента №${index + 1}.`);
      }
      return [key, text];
    });
    return Object.fromEntries(entries) as Client;
  });
}

export function formatApplication(input: {
  id: string; insurer: string; coverage: string; premium: number; amount: number; months: number;
  due: string; clients: Client[]; email: string; documents: File[];
}) {
  const date = input.due.split("-").reverse().join(".");
  const lines = [
    `Заявка на полис · ${input.id}`,
    `Страховая: ${input.insurer}`,
    `Программа: ${input.coverage}`,
    `Полис нужен к: ${date}`,
    `Предварительная премия: ${rubles.format(input.premium)}`,
    `Сумма рассрочки: ${rubles.format(input.amount)} · срок: ${input.months} мес.`,
    `Кто отправил: ${input.email}`,
    "",
    ...input.clients.flatMap((client, index) => [
      `Клиент ${index + 1}`,
      ...clientFields.filter(([key]) => client[key]).map(([key, label]) => `${label}: ${client[key]}`),
      "",
    ]),
    `Документы: ${input.documents.length ? input.documents.map(file => file.name).join(", ") : "не приложены"}`,
  ];
  return lines.join("\n");
}

export async function sendApplication(config: { token: string; chat: string; thread?: string }, text: string, caption: string, documents: File[]) {
  const send = new FormData();
  send.set("chat_id", config.chat);
  if (config.thread) send.set("message_thread_id", config.thread);
  let method: string;
  if (!documents.length && text.length <= 4096) {
    method = "sendMessage";
    send.set("text", text);
  } else {
    const files = [...documents];
    let message = text;
    if (message.length > 1024) {
      files.push(new File([text], "Данные заявки.txt", { type: "text/plain; charset=utf-8" }));
      message = caption;
    }
    if (files.length === 1) {
      method = "sendDocument";
      send.set("document", files[0]);
      send.set("caption", message);
    } else {
      method = "sendMediaGroup";
      send.set("media", JSON.stringify(files.map((file, index) => {
        send.set("document" + index, file);
        return { type: "document", media: "attach://document" + index, ...(index === 0 ? { caption: message } : {}) };
      })));
    }
  }
  const result = await fetch(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: "POST", body: send, signal: AbortSignal.timeout(35_000),
  });
  const response = await result.json() as { ok?: boolean };
  if (result.ok && response.ok === true) return;
  if (response.ok === false && result.status < 500) throw new TelegramRejected("Telegram отклонил заявку. Попробуйте ещё раз.");
  throw new Error("Telegram delivery could not be confirmed");
}
