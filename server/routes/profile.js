/* The signed-in user's own profile. Every query is scoped to req.user.id; there is no way to name another user. */
const { Router } = require("express");
const db = require("../db");
const config = require("../config");
const { hashPassword, verifyPassword, hashToken } = require("../security");
const { ApiError, validateProfile, passwordRuleError, parseCookies, rateLimit } = require("../http");
const { USER_COLUMNS, publicUser } = require("../users");

const router = Router();

const passwordLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, key: (req) => `pw:${req.user.id}` });

const COLUMN_FOR = {
  name: "name",
  email: "email",
  phone: "phone",
  addressStreet: "address_street",
  addressCity: "address_city",
  addressPostal: "address_postal",
  dateOfBirth: "date_of_birth",
  residency: "residency",
};

router.get("/", async (req, res) => {
  const { rows } = await db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [req.user.id]);
  res.json({ user: publicUser(rows[0]) });
});

router.patch("/", async (req, res) => {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const { values, fields } = validateProfile(body, { allowAccount: true });
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const keys = Object.keys(values).filter((k) => COLUMN_FOR[k]);
  if (!keys.length) {
    const { rows } = await db.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [req.user.id]);
    return res.json({ user: publicUser(rows[0]) });
  }

  const sets = keys.map((k, i) => `${COLUMN_FOR[k]} = $${i + 2}`);
  try {
    const { rows } = await db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $1 RETURNING ${USER_COLUMNS}`, [req.user.id, ...keys.map((k) => values[k])]);
    res.json({ user: publicUser(rows[0]) });
  } catch (error) {
    if (error.code === "23505") throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.", { email: "This email is already registered to another account." });
    throw error;
  }
});

router.post("/password", passwordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const fields = {};
  if (typeof currentPassword !== "string" || !currentPassword) fields.currentPassword = "Enter your current password.";
  const ruleError = passwordRuleError(newPassword);
  if (ruleError) fields.newPassword = ruleError;
  else if (newPassword === currentPassword) fields.newPassword = "Choose a password different from your current one.";
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const { rows } = await db.query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
  if (!(await verifyPassword(currentPassword, rows[0].password_hash))) {
    throw new ApiError(401, "BAD_CREDENTIALS", "Your current password is incorrect.", { currentPassword: "That isn't your current password." });
  }

  const hash = await hashPassword(newPassword);
  const keep = hashToken(parseCookies(req.headers.cookie)[config.cookieName] || "");
  await db.query("UPDATE users SET password_hash = $2 WHERE id = $1", [req.user.id, hash]);
  // Sign out every other device; this session stays alive.
  const { rowCount } = await db.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [req.user.id, keep]);
  res.json({ ok: true, signedOutElsewhere: rowCount });
});

module.exports = router;
