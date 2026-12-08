/* Seeds the owner (admin) account from ADMIN_EMAIL / ADMIN_PASSWORD. It is an ordinary users row with role='admin',
   so the owner signs in through the normal login form. Nothing here is hardcoded for production. */
const db = require("./db");
const config = require("./config");
const { hashPassword } = require("./security");
const { validateCredentials } = require("./http");

async function ensureOwner() {
  const { adminEmail: email, adminPassword: password } = config;
  if (!email || !password) {
    console.warn("Owner account not seeded: set ADMIN_EMAIL and ADMIN_PASSWORD to create the admin login.");
    return;
  }
  const { rows } = await db.query("SELECT id, role FROM users WHERE lower(email) = $1", [email]);
  if (rows[0]) {
    // An existing account with this email is promoted; its password is left alone.
    if (rows[0].role !== "admin") await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [rows[0].id]);
    return;
  }
  const { fields } = validateCredentials({ name: "Owner", email, password }, { requireName: true });
  if (fields.email || fields.password) {
    console.warn(`Owner account not seeded: ${fields.email || fields.password} (check ADMIN_EMAIL / ADMIN_PASSWORD).`);
    return;
  }
  await db.query("INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', $1, $2, 'admin')", [email, await hashPassword(password)]);
  console.log(`Owner account created: ${email}`);
}

module.exports = { ensureOwner };
