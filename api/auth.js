import {
  ADMIN_USERNAME,
  HttpError,
  MEMBER_USERNAME,
  createSession,
  db,
  deleteSession,
  eq,
  getAccount,
  handle,
  hashSecret,
  isAdmin,
  json,
  newSalt,
  readBody,
  verifySecret,
} from "./_lib/core.js";

const MAX_FAILURES = 5;
const LOCK_MS = 30000;

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function insertAccount(row, takenMessage) {
  try {
    await db("app_accounts", { method: "POST", body: row, prefer: "return=minimal" });
  } catch (error) {
    if (error.dbStatus === 409 || error.dbCode === "23505") throw new HttpError(409, takenMessage);
    if (error.dbCode === "23514") throw new HttpError(400, "That username is not allowed.");
    throw error;
  }
}

async function signUp(body) {
  const firstName = text(body.firstName, 40), lastName = text(body.lastName, 40);
  const username = text(body.username, 40).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const pin = text(body.pin, 6);
  const requestedRole = body.requestedRole === "coach" ? "coach" : "member";
  if (!firstName) throw new HttpError(400, "Enter your first name.");
  if (!lastName) throw new HttpError(400, "Enter your last name.");
  if (!MEMBER_USERNAME.test(username)) throw new HttpError(400, "Username must be 3\u201340 characters, start with a letter, number or underscore, and use only letters, numbers, spaces, dots, underscores or hyphens.");
  if (password.length < 6 || password.length > 200) throw new HttpError(400, "Password must be at least 6 characters.");
  if (!/^\d{4,6}$/.test(pin)) throw new HttpError(400, "PIN must be 4 to 6 digits.");

  const salt1 = newSalt(), salt2 = newSalt();
  const [hash1, hash2] = await Promise.all([hashSecret(password, salt1), hashSecret(pin, salt2)]);
  await insertAccount({
    username,
    display: `${firstName} ${lastName}`,
    salt1, hash1, salt2, hash2,
    role: "member",
    requested_role: requestedRole,
    approval_status: requestedRole === "coach" ? "pending" : "approved",
    separate_admin: false,
    created_at: Date.now(),
  }, "That username is taken.");

  if (requestedRole === "coach") return json(201, { pendingCoach: true });
  return json(201, { token: await createSession(username) });
}

async function recordFailure(account) {
  const failures = (account.failed_attempts || 0) + 1;
  const patch = failures >= MAX_FAILURES
    ? { failed_attempts: 0, locked_until: new Date(Date.now() + LOCK_MS).toISOString() }
    : { failed_attempts: failures };
  await db(`app_accounts?username=${eq(account.username)}`, { method: "PATCH", body: patch, prefer: "return=minimal" });
  if (failures >= MAX_FAILURES) throw new HttpError(429, "Too many tries. Wait 30 seconds.");
  throw new HttpError(401, "Wrong username or password.");
}

async function signIn(body) {
  const username = text(body.username, 40).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const pin = text(body.pin, 6);
  const account = MEMBER_USERNAME.test(username) || ADMIN_USERNAME.test(username) ? await getAccount(username) : null;
  if (!account) throw new HttpError(401, "Wrong username or password.");

  const lockedFor = account.locked_until ? new Date(account.locked_until).getTime() - Date.now() : 0;
  if (lockedFor > 0) throw new HttpError(429, `Too many tries. Wait ${Math.ceil(lockedFor / 1000)} seconds.`);

  let valid = await verifySecret(password, account.salt1, account.hash1);
  if (valid && !isAdmin(account)) valid = /^\d{4,6}$/.test(pin) && await verifySecret(pin, account.salt2, account.hash2);
  if (!valid) return recordFailure(account);

  if (account.failed_attempts || account.locked_until) {
    await db(`app_accounts?username=${eq(account.username)}`, {
      method: "PATCH", body: { failed_attempts: 0, locked_until: null }, prefer: "return=minimal",
    });
  }
  return json(200, { token: await createSession(account.username) });
}

async function setupAdmin(body) {
  const display = text(body.username, 40), username = display.toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!ADMIN_USERNAME.test(username)) throw new HttpError(400, "Start with a letter or number; use 3 to 40 letters, numbers, spaces, dots, underscores or hyphens.");
  if (password.length < 8 || password.length > 200) throw new HttpError(400, "Admin password must be at least 8 characters.");
  const existing = await db("app_accounts?separate_admin=eq.true&select=username");
  if (existing && existing.length) throw new HttpError(409, "An administrator account has already been set up.");

  const salt1 = newSalt();
  await insertAccount({
    username, display, salt1, hash1: await hashSecret(password, salt1),
    role: "admin", requested_role: "member", approval_status: "approved",
    separate_admin: true, created_at: Date.now(),
  }, "That username is already in use, or an administrator already exists.");
  return json(201, { token: await createSession(username) });
}

export const POST = handle(async (request) => {
  const body = await readBody(request);
  switch (body.action) {
    case "signup": return signUp(body);
    case "login": return signIn(body);
    case "admin-setup": return setupAdmin(body);
    case "logout":
      await deleteSession(request);
      return json(200, { ok: true });
    default:
      throw new HttpError(400, "Unknown action.");
  }
});
