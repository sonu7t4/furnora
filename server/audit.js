/* Audit log helpers. Fail-open for non-critical logging? No: callers should await when important.
   We keep this small and dependency-free. */
const db = require("./db");

async function logAudit(clientOrDb, { actorId = null, actorRole = null, action, entityType, entityId = null, details = {} }) {
  const q = clientOrDb && typeof clientOrDb.query === "function" ? clientOrDb.query.bind(clientOrDb) : db.query;
  await q(
    `INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [actorId, actorRole, action, entityType, entityId == null ? null : String(entityId), JSON.stringify(details || {})]
  );
}

module.exports = { logAudit };
