import {
  HttpError,
  db,
  eq,
  getAccount,
  handle,
  hashSecret,
  isAdmin,
  json,
  newSalt,
  readBody,
  requireAccount,
  verifySecret,
} from "./_lib/core.js";

async function memberTarget(username) {
  const target = typeof username === "string" ? await getAccount(username) : null;
  if (!target || isAdmin(target)) throw new HttpError(404, "This member account is no longer available.");
  return target;
}

export const POST = handle(async (request) => {
  const admin = await requireAccount(request);
  if (!isAdmin(admin)) throw new HttpError(403, "Only the administrator can do that.");
  const body = await readBody(request);

  switch (body.action) {
    case "reset-password": {
      const target = await memberTarget(body.username);
      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 6 || password.length > 200) throw new HttpError(400, "Use at least 6 characters for the new password.");
      const salt1 = newSalt();
      await db(`app_accounts?username=${eq(target.username)}`, {
        method: "PATCH",
        body: { salt1, hash1: await hashSecret(password, salt1), failed_attempts: 0, locked_until: null },
        prefer: "return=minimal",
      });
      await db(`app_sessions?username=${eq(target.username)}`, { method: "DELETE", prefer: "return=minimal" });
      return json(200, { ok: true });
    }
    case "review-coach": {
      const target = await memberTarget(body.username);
      if (target.requested_role !== "coach" || !["pending", "rejected"].includes(target.approval_status)) {
        throw new HttpError(409, "This coach request is no longer available.");
      }
      const approved = body.approved === true;
      await db(`app_accounts?username=${eq(target.username)}`, {
        method: "PATCH",
        body: { role: approved ? "coach" : "member", approval_status: approved ? "approved" : "rejected" },
        prefer: "return=minimal",
      });
      return json(200, { ok: true });
    }
    case "remove-account": {
      if (body.username === admin.username) throw new HttpError(400, "You can't remove your own admin account.");
      const target = await memberTarget(body.username);
      await db(`app_accounts?username=${eq(target.username)}`, { method: "DELETE", prefer: "return=minimal" });
      return json(200, { ok: true });
    }
    case "set-clear-pin": {
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      if (!/^\d{4}$/.test(pin)) throw new HttpError(400, "Enter exactly 4 digits for the clear PIN.");
      const s = newSalt();
      await db("app_settings?on_conflict=key", {
        method: "POST",
        body: { key: "clear_pin", value: { s, h: await hashSecret(pin, s) } },
        prefer: "resolution=merge-duplicates,return=minimal",
      });
      return json(200, { ok: true });
    }
    case "clear-all": {
      const rows = await db("app_settings?key=eq.clear_pin&select=value");
      const record = rows && rows[0] && rows[0].value;
      if (!record) throw new HttpError(400, "Set a 4-digit clear PIN before clearing data.");
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      if (!/^\d{4}$/.test(pin) || !(await verifySecret(pin, record.s, record.h))) {
        throw new HttpError(403, "That clear PIN is incorrect. No data was changed.");
      }
      await db("app_accounts?separate_admin=eq.false", { method: "DELETE", prefer: "return=minimal" });
      await db(`app_records?owner=${eq(admin.username)}`, { method: "DELETE", prefer: "return=minimal" });
      return json(200, { ok: true });
    }
    default:
      throw new HttpError(400, "Unknown action.");
  }
});
