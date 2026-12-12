/* Production entry: requires DATABASE_URL. */
const config = require("./config");
const db = require("./db");
const { createApp } = require("./app");

async function main() {
  await db.migrate();
  await require("./model3d").resume();
  createApp().listen(config.port, () => console.log(`Furnora listening on http://localhost:${config.port}`));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
