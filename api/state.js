import { COLLECTIONS, currentAccount, db, handle, isAdmin, json, publicAccount } from "./_lib/core.js";

export const GET = handle(async (request) => {
  const viewer = await currentAccount(request);
  const [accounts, records, clearPin] = await Promise.all([
    db("app_accounts?select=username,display,role,requested_role,approval_status,separate_admin,created_at&order=created_at.asc"),
    db("app_records?select=collection,owner,items"),
    isAdmin(viewer) ? db("app_settings?key=eq.clear_pin&select=key") : Promise.resolve([]),
  ]);

  const collections = Object.fromEntries(COLLECTIONS.map((name) => [name, []]));
  for (const record of records || []) {
    if (!collections[record.collection] || !Array.isArray(record.items)) continue;
    for (const item of record.items) collections[record.collection].push({ ...item, owner: record.owner });
  }

  return json(200, {
    me: viewer ? viewer.username : null,
    users: (accounts || []).map((row) => publicAccount(row, viewer)),
    members: collections.cr_members,
    progress: collections.cr_progress,
    events: collections.cr_events,
    hasClearPin: Array.isArray(clearPin) && clearPin.length > 0,
  });
});
