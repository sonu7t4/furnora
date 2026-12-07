/* Local development: starts a throw-away-friendly embedded PostgreSQL (data in .pgdata/), migrates, seeds if empty, then runs the app.
   Use `npm start` with your own DATABASE_URL for anything that is not local development. */
const fs = require("node:fs");
const path = require("node:path");

const PG_PORT = Number(process.env.DEV_PG_PORT) || 54329;
const DATA_DIR = path.join(__dirname, "..", ".pgdata");
const DB_NAME = "lumina";

async function main() {
  let url = process.env.DATABASE_URL;
  let pg = null;

  if (!url) {
    const { default: EmbeddedPostgres } = await import("embedded-postgres");
    const fresh = !fs.existsSync(path.join(DATA_DIR, "PG_VERSION"));
    pg = new EmbeddedPostgres({ databaseDir: DATA_DIR, user: "lumina", password: "lumina-dev", port: PG_PORT, persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
    if (fresh) await pg.initialise();
    await pg.start();
    if (fresh) await pg.createDatabase(DB_NAME);
    url = `postgres://lumina:lumina-dev@localhost:${PG_PORT}/${DB_NAME}`;
    console.log(`Embedded PostgreSQL ready on port ${PG_PORT}`);
  }

  process.env.DATABASE_URL = url;
  const config = require("./config");
  config.databaseUrl = url;
  const db = require("./db");
  await db.migrate();
  await require("./seed").seed({ onlyIfEmpty: true });
  await require("./model3d").resume();

  const server = require("./app").createApp().listen(config.port, () => console.log(`LUMINA running at http://localhost:${config.port}`));

  const shutdown = async () => {
    server.close();
    await db.close();
    if (pg) await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
