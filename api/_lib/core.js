import { createHash, pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const pbkdf2Async = promisify(pbkdf2);
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 4 * 1024 * 1024;

export const COLLECTIONS = ["cr_members", "cr_progress", "cr_events"];
export const MEMBER_USERNAME = /^[a-z0-9_][a-z0-9_. -]{2,39}$/;
export const ADMIN_USERNAME = /^[a-z0-9][a-z0-9_. -]{2,39}$/;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function handle(fn) {
  return async (request) => {
    try {
      return await fn(request);
    } catch (error) {
      if (error instanceof HttpError) return json(error.status, { error: error.message });
      console.error("[api]", error);
      return json(500, { error: "Something went wrong on the server. Try again." });
    }
  };
}

export async function readBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "That update is too large to save.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "That update is too large to save.");
  try {
    const body = JSON.parse(text || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad body");
    return body;
  } catch {
    throw new HttpError(400, "The request could not be read.");
  }
}

function storageConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError(500, "Server storage is not configured.");
  return { url: url.replace(/\/$/, ""), key };
}

export async function db(path, { method = "GET", body, prefer } = {}) {
  const { url, key } = storageConfig();
  const headers = { apikey: key, "Content-Type": "application/json" };
  // Legacy service-role keys are JWTs and must also be sent as a bearer token; new sb_secret keys only use apikey.
  if (key.split(".").length === 3) headers.Authorization = `Bearer ${key}`;
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const error = new Error(`Database request failed (${response.status}): ${data && data.message ? data.message : text}`);
    error.dbStatus = response.status;
    error.dbCode = data && data.code;
    throw error;
  }
  return data;
}

export function eq(value) {
  return `eq.${encodeURIComponent(value)}`;
}

export function hashSecret(secret, salt) {
  return pbkdf2Async(secret, salt, 100000, 32, "sha256").then((buffer) => buffer.toString("base64"));
}

export function newSalt() {
  return randomBytes(16).toString("base64");
}

export async function verifySecret(secret, salt, expected) {
  if (typeof secret !== "string" || typeof salt !== "string" || typeof expected !== "string") return false;
  const actual = Buffer.from(await hashSecret(secret, salt));
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(username) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db("app_sessions", {
    method: "POST",
    body: { token_hash: tokenHash(token), username, expires_at: expiresAt },
    prefer: "return=minimal",
  });
  return token;
}

function bearer(request) {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export async function deleteSession(request) {
  const token = bearer(request);
  if (token) await db(`app_sessions?token_hash=${eq(tokenHash(token))}`, { method: "DELETE", prefer: "return=minimal" });
}

export async function getAccount(username) {
  const rows = await db(`app_accounts?username=${eq(username)}&select=*`);
  return rows && rows[0] ? rows[0] : null;
}

export async function currentAccount(request) {
  const token = bearer(request);
  if (!token || token.length > 200) return null;
  const rows = await db(`app_sessions?token_hash=${eq(tokenHash(token))}&select=username,expires_at`);
  const session = rows && rows[0];
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await deleteSession(request);
    return null;
  }
  return getAccount(session.username);
}

export async function requireAccount(request) {
  const account = await currentAccount(request);
  if (!account) throw new HttpError(401, "Your session has ended. Sign in again.");
  return account;
}

export function isAdmin(account) {
  return !!account && account.role === "admin" && account.separate_admin === true;
}

export function publicAccount(row, viewer) {
  const coachRequest = row.requested_role === "coach";
  const account = {
    u: row.username,
    display: row.display,
    role: row.role,
    separateAdmin: row.separate_admin === true,
  };
  if (isAdmin(viewer) || (viewer && viewer.username === row.username)) {
    account.createdAt = Number(row.created_at);
    account.requestedRole = coachRequest ? "coach" : null;
    account.approvalStatus = coachRequest ? row.approval_status : null;
  }
  return account;
}
