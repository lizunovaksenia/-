import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members, rates } from "@/db/schema";
import { createRegistryToken, normalize, readRegistry, registryState, RegistryError } from "@/lib/registry";
import { createInvitation, isAdminEmail, isEmail, revokeMember, sessionEmail } from "@/lib/email-auth";
import { calculate, type QuoteInput } from "@/lib/insurance";

export const dynamic = "force-dynamic";
type Member = typeof members.$inferSelect;
type Rate = typeof rates.$inferSelect;

const response = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function identity() {
  const email = await sessionEmail();
  if (!email) return null;
  if (isAdminEmail(email)) return { role: "admin" as const, email, name: email };
  const [member] = await getDb().select().from(members).where(eq(members.email, email)).limit(1);
  return member ?? null;
}

export async function GET(request: Request) {
  const user = await identity();
  if (!user) return response({ error: "Для этой учётной записи доступ ещё не назначен." }, 403);
  const db = getDb();
  const view = new URL(request.url).searchParams.get("view");

  if (view === "registry") {
    try {
      const { rows, updatedAt } = await readRegistry();
      if (user.role === "admin") return response({ rows, updatedAt });
      const allowed = rows.filter(row =>
        normalize(row.city) === normalize(user.city) && normalize(row.lead) === normalize(user.lead) &&
        (user.role === "lead" || normalize(row.manager) === normalize(user.name)),
      );
      return response({ updatedAt, rows: allowed.map(row => ({
        ...row,
        managerCommission: user.role === "manager" ? row.managerCommission : null,
        leadCommission: user.role === "lead" ? row.leadCommission : null,
      })) });
    } catch (error) {
      return response({ error: error instanceof RegistryError ? error.message : "Не удалось прочитать реестр. Попробуйте обновить." }, 503);
    }
  }

  const rateRows = await db.select().from(rates).orderBy(rates.builder, rates.city);
  if (user.role === "admin") {
    return response({ user, rates: rateRows, members: await db.select().from(members).orderBy(members.builder, members.name), registrySync: await registryState() });
  }
  const rate = rateRows.find(row => normalize(row.builder) === normalize(user.builder) && normalize(row.city) === normalize(user.city));
  return response({
    user, rate: rate ? (user.role === "lead" ? rate.lead : rate.manager) : null,
  });
}

function field(value: unknown) {
  return typeof value === "string" && value.trim().length <= 160 ? value.trim().replace(/\s+/g, " ") : "";
}

function numeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return response({ error: "Недопустимый источник запроса." }, 403);
  const user = await identity();
  if (!user) return response({ error: "Войдите в свой аккаунт." }, 403);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return response({ error: "Проверьте поля формы." }, 400);
  const input = body as Record<string, unknown>;
  if (input.action === "quote") {
    const { amount, months, age, sex } = input;
    if (typeof amount !== "number" || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100)) ||
      typeof months !== "number" || !Number.isInteger(months) || months < 1 || months > 120 ||
      typeof age !== "number" || !Number.isInteger(age) || age < 1 || age > 120 ||
      (sex !== "male" && sex !== "female")) return response({ error: "Проверьте параметры расчёта." }, 400);
    return response({ offers: calculate({ amount, months, age, sex } satisfies QuoteInput) });
  }
  if (user.role !== "admin") return response({ error: "Действие доступно администратору." }, 403);
  const db = getDb();

  if (input.action === "createRegistryToken") {
    return response({ token: await createRegistryToken() });
  }

  if (input.action === "saveRate") {
    const builder = field(input.builder);
    const city = field(input.city);
    if (!builder || !city || !numeric(input.manager) || !numeric(input.lead)) return response({ error: "Укажите застройщика, город и обе ставки от 0 до 100." }, 400);
    const listed = await db.select().from(rates);
    const prior = listed.find(rate => normalize(rate.builder) === normalize(builder) && normalize(rate.city) === normalize(city));
    const rate: Rate = { builder: prior?.builder ?? builder, city: prior?.city ?? city, manager: input.manager, lead: input.lead };
    await db.insert(rates).values(rate).onConflictDoUpdate({ target: [rates.builder, rates.city], set: { manager: rate.manager, lead: rate.lead } });
  } else if (input.action === "saveMember") {
    const email = normalize(field(input.email));
    const name = field(input.name);
    const city = field(input.city);
    const builder = field(input.builder);
    const role = input.role;
    const lead = role === "lead" ? name : field(input.lead);
    if (!isEmail(email) || !name || !city || !builder || !lead ||
      (role !== "manager" && role !== "lead")) return response({ error: "Укажите рабочую почту, имя из реестра, роль, город, застройщика и РОП." }, 400);
    if (isAdminEmail(email)) return response({ error: "Эта почта уже используется администратором. Для сотрудника укажите другую почту." }, 409);

    const existing = await db.select().from(members);
    const sameTeam = (member: Member) => normalize(member.city) === normalize(city) && normalize(member.lead) === normalize(lead);
    const linked = existing.filter(member => member.email !== email && sameTeam(member));
    const duplicate = linked.find(member => member.role === role && normalize(member.name) === normalize(name));
    if (duplicate) return response({ error: "У этого сотрудника уже есть запись. Нажмите «Изменить» рядом с ней или используйте её рабочую почту." }, 409);
    const teamConflict = linked.find(member => normalize(member.builder) !== normalize(builder));
    if (teamConflict) return response({ error: `Эта команда уже закреплена за застройщиком «${teamConflict.builder}». Проверьте застройщика, город и ФИО РОП.` }, 409);

    const member: Member = { email, name, city, builder, role, lead };
    await db.insert(members).values(member).onConflictDoUpdate({ target: members.email, set: { name, city, builder, role, lead } });
  } else if (input.action === "removeMember") {
    const email = normalize(field(input.email));
    if (isAdminEmail(email)) return response({ error: "Доступ администратора нельзя отозвать из списка сотрудников." }, 403);
    if (!await revokeMember(email)) return response({ error: "Сотрудник не найден или его доступ уже отозван." }, 404);
  } else if (input.action === "inviteMember") {
    const email = normalize(field(input.email));
    if (isAdminEmail(email)) return response({ error: "Приглашения из списка сотрудников предназначены для менеджеров и РОП." }, 403);
    const code = await createInvitation(email);
    return code ? response({ code }) : response({ error: "Сотрудник не найден." }, 404);
  } else {
    return response({ error: "Команда неизвестна." }, 400);
  }

  return response({ ok: true });
}
