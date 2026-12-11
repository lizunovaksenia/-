import { env } from "cloudflare:workers";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "__Host-sdelka_session";
const sessionSeconds = 60 * 60 * 12;
const now = () => Math.floor(Date.now() / 1000);
const saltFallback = "00000000000000000000000000000000";
export const normalizeEmail = (value: string) => value.trim().toLowerCase();
const admin = () => normalizeEmail(env.ADMIN_EMAIL ?? "");
export const isAdminEmail = (email: string) => Boolean(admin()) && email === admin();
export const isEmail = (email: string) => email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const isToken = (token: string) => /^[a-f0-9]{64}$/.test(token);
const token = () => randomBytes(32).toString("hex");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function db() {
  if (!env.DB) throw new Error("Database unavailable");
  return env.DB;
}

function equal(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

async function passwordDigest(password: string, salt: string) {
  return new Promise<string>((resolve, reject) => {
    scrypt(password, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key.toString("hex"));
    });
  });
}

async function hasAccess(email: string) {
  return isAdminEmail(email) || Boolean(await db().prepare("SELECT 1 FROM members WHERE email=?").bind(email).first());
}

export async function sessionEmail() {
  const raw = (await cookies()).get(cookieName)?.value ?? "";
  if (!isToken(raw)) return null;
  return await db().prepare(
    "SELECT s.email FROM sessions s JOIN accounts a ON a.email=s.email AND a.revision=s.revision WHERE s.token=? AND s.expires>?",
  ).bind(digest(raw), now()).first<string>("email");
}

export async function allowedAttempt(request: Request, email: string) {
  const stamp = now();
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const emailKey = digest("email:" + email);
  const ipKey = digest("ip:" + address);
  const statement = (key: string) => db().prepare(
    "INSERT INTO auth_attempts(key,expires,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE MIN(count+1,100) END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count",
  ).bind(key, stamp + 900, stamp, stamp);
  const result = await db().batch<{ count: number }>([
    statement(emailKey), statement(ipKey),
    db().prepare("DELETE FROM auth_attempts WHERE expires<=?").bind(stamp),
  ]);
  const ipLimit = address === "unknown" ? 100 : 45;
  return result[0].results[0].count <= 12 && result[1].results[0].count <= ipLimit;
}

export async function authenticate(email: string, password: string) {
  const account = await db().prepare("SELECT password,revision FROM accounts WHERE email=?")
    .bind(email).first<{ password: string; revision: string }>();
  const [salt = saltFallback, known = ""] = account?.password.split(":") ?? [];
  const computed = await passwordDigest(password, salt);
  return account && equal(computed, known) && await hasAccess(email) ? account.revision : null;
}

export async function activate(email: string, raw: string, password: string) {
  const hash = digest(raw);
  const stamp = now();
  const salt = randomBytes(16).toString("hex");
  const revision = token();
  if (isAdminEmail(email)) {
    if (!(Number(env.ADMIN_SETUP_UNTIL) > stamp) || !equal(hash, env.ADMIN_SETUP_HASH ?? "")) return null;
    const encoded = salt + ":" + await passwordDigest(password, salt);
    const result = await db().prepare(
      "INSERT INTO accounts(email,password,revision,last_setup) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET password=excluded.password,revision=excluded.revision,last_setup=excluded.last_setup WHERE accounts.last_setup IS NULL OR accounts.last_setup<>excluded.last_setup",
    ).bind(email, encoded, revision, hash).run();
    return result.meta.changes === 1 ? revision : null;
  }

  // Recheck the invitation and membership inside the same write batch.
  const available = await db().prepare("SELECT 1 FROM invites WHERE email=? AND token=? AND expires>?")
    .bind(email, hash, stamp).first();
  if (!available) return null;
  const encoded = salt + ":" + await passwordDigest(password, salt);
  const result = await db().batch([
    db().prepare(
      "INSERT INTO accounts(email,password,revision) SELECT ?,?,? FROM invites i JOIN members m ON m.email=i.email WHERE i.email=? AND i.token=? AND i.expires>? ON CONFLICT(email) DO UPDATE SET password=excluded.password,revision=excluded.revision",
    ).bind(email, encoded, revision, email, hash, now()),
    db().prepare("DELETE FROM invites WHERE email=? AND token=?").bind(email, hash),
  ]);
  return result[0].meta.changes === 1 ? revision : null;
}

export async function createInvitation(email: string) {
  const raw = token();
  const result = await db().prepare(
    "INSERT INTO invites(email,token,expires) SELECT email,?,? FROM members WHERE email=? ON CONFLICT(email) DO UPDATE SET token=excluded.token,expires=excluded.expires",
  ).bind(digest(raw), now() + 86400, email).run();
  return result.meta.changes === 1 ? raw : null;
}

export async function revokeMember(email: string) {
  if (isAdminEmail(email)) return false;
  const results = await db().batch([
    db().prepare("DELETE FROM accounts WHERE email=? AND EXISTS (SELECT 1 FROM members WHERE email=?)").bind(email, email),
    db().prepare("DELETE FROM sessions WHERE email=? AND EXISTS (SELECT 1 FROM members WHERE email=?)").bind(email, email),
    db().prepare("DELETE FROM invites WHERE email=? AND EXISTS (SELECT 1 FROM members WHERE email=?)").bind(email, email),
    db().prepare("DELETE FROM members WHERE email=?").bind(email),
  ]);
  return results[3].meta.changes === 1;
}

export async function startSession(email: string, revision: string) {
  const raw = token();
  const stamp = now();
  await db().batch([
    db().prepare("DELETE FROM sessions WHERE expires<=?").bind(stamp),
    db().prepare("INSERT INTO sessions(token,email,revision,expires) VALUES(?,?,?,?)")
      .bind(digest(raw), email, revision, stamp + sessionSeconds),
  ]);
  (await cookies()).set(cookieName, raw, { httpOnly: true, secure: true, sameSite: "strict", maxAge: sessionSeconds, path: "/" });
}

export async function endSession() {
  const jar = await cookies();
  const raw = jar.get(cookieName)?.value ?? "";
  if (isToken(raw)) await db().prepare("DELETE FROM sessions WHERE token=?").bind(digest(raw)).run();
  jar.set(cookieName, "", { httpOnly: true, secure: true, sameSite: "strict", maxAge: 0, path: "/" });
}
