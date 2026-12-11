import { maxRegistryBytes, registryTokenIsValid, RegistryError, storeRegistry, validateRegistry } from "@/lib/registry";

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function readPayload(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new RegistryError("Выгрузка отсутствует.");
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.length;
    if (bytes > maxRegistryBytes) {
      await reader.cancel();
      throw new RegistryError("Выгрузка слишком большая.");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as unknown;
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ?? "";
  if (!await registryTokenIsValid(token)) return reply({ error: "Недействительный ключ синхронизации." }, 401);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "Ожидается JSON." }, 415);
  try {
    const { entries, capturedAt } = validateRegistry(await readPayload(request));
    if (!await storeRegistry(token, capturedAt, entries)) return reply({ error: "Выгрузка уже заменена более свежей. Запусти синхронизацию снова." }, 409);
    return reply({ ok: true, rowCount: entries.length });
  } catch (error) {
    if (error instanceof RegistryError || error instanceof SyntaxError) {
      return reply({ error: error instanceof RegistryError ? error.message : "Неверный формат JSON." }, 400);
    }
    return reply({ error: "Сайт не смог сохранить реестр. Повтори запуск позже." }, 503);
  }
}
