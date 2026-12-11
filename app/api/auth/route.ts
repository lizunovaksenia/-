import {
  activate, allowedAttempt, authenticate, endSession, isEmail, isToken, normalizeEmail, startSession,
} from "@/lib/email-auth";

const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Недопустимый источник запроса." }, 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return reply({ error: "Проверьте поля формы." }, 400);
  if (body.action === "logout") {
    await endSession();
    return reply({ ok: true });
  }
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  const code = typeof body.code === "string" ? body.code : "";
  if (body.action !== "login" && body.action !== "activate") return reply({ error: "Недопустимое действие." }, 400);
  if (!isEmail(email) || password.length === 0 || password.length > 128) return reply({ error: "Проверьте почту и пароль." }, 400);
  if (body.action === "activate" && (password.length < 12 || !isToken(code))) return reply({ error: "Нужна действующая ссылка и пароль от 12 символов." }, 400);
  if (!await allowedAttempt(request, email)) return reply({ error: "Слишком много попыток. Повторите через 15 минут." }, 429);

  const revision = body.action === "activate" ? await activate(email, code, password) : await authenticate(email, password);
  if (!revision) {
    return reply({ error: body.action === "activate"
      ? "Ссылка недействительна, уже использована или срок её действия истёк."
      : "Почта или пароль не подошли." }, 401);
  }
  await endSession();
  await startSession(email, revision);
  return reply({ ok: true });
}
