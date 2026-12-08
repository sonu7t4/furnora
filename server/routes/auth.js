const { Router } = require("express");
const db = require("../db");
const config = require("../config");
const { hashPassword, verifyPassword, newToken, hashToken } = require("../security");
const { USER_COLUMNS, publicUser } = require("../users");
const { ApiError, validateCredentials, validateProfile, parseCookies, setSessionCookie, clearSessionCookie, rateLimit } = require("../http");

const router = Router();
const SESSION_SECONDS = config.sessionDays * 86400;

// Matches the work done for a real user so response time does not reveal which emails exist.
const DUMMY_HASH_PROMISE = hashPassword("lumina-dummy-password-1");

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, key: (req) => req.ip });


async function startSession(res, userId) {
  const token = newToken();
  await db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))", [
    hashToken(token),
    userId,
    SESSION_SECONDS,
  ]);
  setSessionCookie(res, token, SESSION_SECONDS);
  // Opportunistic cleanup of expired sessions.
  db.query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
}

router.get("/me", (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

router.post("/register", limiter, async (req, res) => {
  const { values, fields } = validateCredentials(req.body || {}, { requireName: true });
  // Optional profile details can be given at sign-up or added later from the account page.
  const extra = validateProfile(req.body || {});
  Object.assign(fields, extra.fields);
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const hash = await hashPassword(values.password);
  const p = extra.values;
  let user;
  try {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, phone, address_street, address_city, address_postal, date_of_birth, residency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${USER_COLUMNS}`,
      [values.name, values.email, hash, p.phone ?? null, p.addressStreet ?? null, p.addressCity ?? null, p.addressPostal ?? null, p.dateOfBirth ?? null, p.residency ?? null]
    );
    user = rows[0];
  } catch (error) {
    if (error.code === "23505") throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.", { email: "This email is already registered. Try signing in." });
    throw error;
  }
  await startSession(res, user.id);
  res.status(201).json({ user: publicUser(user) });
});

router.post("/login", limiter, async (req, res) => {
  const { values, fields } = validateCredentials(req.body || {}, { requireName: false });
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const { rows } = await db.query(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE lower(email) = $1`, [values.email]);
  const user = rows[0];
  const ok = await verifyPassword(values.password, user ? user.password_hash : await DUMMY_HASH_PROMISE);
  if (!user || !ok) throw new ApiError(401, "BAD_CREDENTIALS", "Incorrect email or password.");

  await startSession(res, user.id);
  res.json({ user: publicUser(user) });
});

router.post("/logout", async (req, res) => {
  const token = parseCookies(req.headers.cookie)[config.cookieName];
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
  clearSessionCookie(res);
  res.json({ ok: true });
});

module.exports = router;
