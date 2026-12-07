/* PostgreSQL connection pool and schema migration. */
const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");
const config = require("./config");

let pool = null;

function getPool() {
  if (!pool) {
    if (!config.databaseUrl) throw new Error("DATABASE_URL is not set. Run `npm run dev` for a local database, or set DATABASE_URL.");
    pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
    // Idle clients can be dropped by the server (restarts, shutdown); that must not crash the process.
    pool.on("error", (error) => console.error("PostgreSQL pool error:", error.message));
  }
  return pool;
}

const query = (text, params) => getPool().query(text, params);

async function migrate() {
  await query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  await require("./owner").ensureOwner();
}

async function close() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { query, migrate, close, getPool };
