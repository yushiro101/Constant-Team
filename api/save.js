import { COLLECTIONS, HttpError, db, eq, handle, isAdmin, json, readBody, requireAccount } from "./_lib/core.js";

const MAX_ITEMS_PER_OWNER = 500;

export const POST = handle(async (request) => {
  const account = await requireAccount(request);
  const { collection, changes } = await readBody(request);
  if (!COLLECTIONS.includes(collection)) throw new HttpError(400, "Unknown data type.");
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new HttpError(400, "Nothing to save.");

  const owners = Object.keys(changes);
  const admin = isAdmin(account);
  const upserts = [], removals = [];
  for (const owner of owners) {
    if (!admin && owner !== account.username) throw new HttpError(403, "You can only change your own data.");
    const items = changes[owner];
    if (!Array.isArray(items) || items.length > MAX_ITEMS_PER_OWNER) throw new HttpError(400, "That update could not be saved.");
    if (!items.length) {
      removals.push(owner);
      continue;
    }
    const cleaned = items.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new HttpError(400, "That update could not be saved.");
      return { ...item, owner };
    });
    upserts.push({ collection, owner, items: cleaned, updated_at: new Date().toISOString() });
  }

  if (upserts.length) {
    try {
      await db("app_records?on_conflict=collection,owner", {
        method: "POST", body: upserts, prefer: "resolution=merge-duplicates,return=minimal",
      });
    } catch (error) {
      if (error.dbCode === "23503") throw new HttpError(409, "That account no longer exists.");
      throw error;
    }
  }
  for (const owner of removals) {
    await db(`app_records?collection=${eq(collection)}&owner=${eq(owner)}`, { method: "DELETE", prefer: "return=minimal" });
  }
  return json(200, { ok: true });
});
