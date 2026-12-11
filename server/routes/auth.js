const { Router } = require("express");
const db = require("../db");
const config = require("../config");
const { hashPassword, verifyPassword, newToken, hashToken } = require("../security");
const { USER_COLUMNS, publicUser } = require("../users");
const { logAudit } = require("../audit");
const {
  ApiError, validateCredentials, validateProfile, parseCookies, setSessionCookie, clearSessionCookie, rateLimit,
  normalizePhone, isValidPhone, normalizeCnic, isValidCnic,
} = require("../http");

const router = Router();
const SESSION_SECONDS = config.sessionDays * 86400;

// Matches the work done for a real user so response time does not reveal which emails exist.
const DUMMY_HASH_PROMISE = hashPassword("furnora-dummy-password-1");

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

function cleanText(v, max) {
  return String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

async function createBuyer(req, res) {
  const body = req.body || {};
  const { values, fields } = validateCredentials(body, { requireName: true });
  const extra = validateProfile(body);
  Object.assign(fields, extra.fields);
  // Buyer-specific requireds
  const phone = normalizePhone(body.phone);
  if (!phone) fields.phone = "Phone number is required.";
  else if (!isValidPhone(phone)) fields.phone = "Enter a valid phone number (7–15 digits).";
  const city = cleanText(body.city || body.addressCity || extra.values.addressCity, 60);
  if (!city) fields.addressCity = "City is required.";
  if (!extra.values.addressStreet) fields.addressStreet = "Street address is required.";
  if (!extra.values.addressPostal) fields.addressPostal = "Postal code is required.";
  if (!extra.values.residency) fields.residency = "Country of residence is required.";
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const hash = await hashPassword(values.password);
  const p = extra.values;
  let user;
  try {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, phone, address_street, address_city, address_postal, date_of_birth, residency, account_type, is_seller)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'buyer',false) RETURNING ${USER_COLUMNS}`,
      [values.name, values.email, hash, phone, p.addressStreet ?? null, city || p.addressCity || null, p.addressPostal ?? null, p.dateOfBirth ?? null, p.residency ?? null]
    );
    user = rows[0];
  } catch (error) {
    if (error.code === "23505") throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.", { email: "This email is already registered. Try signing in." });
    throw error;
  }
  await logAudit(db, { actorId: user.id, actorRole: "buyer", action: "buyer_registered", entityType: "user", entityId: user.id, details: { email: user.email } });
  await startSession(res, user.id);
  res.status(201).json({ user: publicUser(user) });
}

async function createSeller(req, res) {
  const body = req.body || {};
  const { values, fields } = validateCredentials(body, { requireName: true });
  const phone = normalizePhone(body.phone);
  if (!phone) fields.phone = "Phone number is required.";
  else if (!isValidPhone(phone)) fields.phone = "Enter a valid phone number (7–15 digits).";
  const cnicRaw = body.cnic;
  const cnic = normalizeCnic(cnicRaw);
  if (!String(cnicRaw ?? "").trim()) fields.cnic = "CNIC is required.";
  else if (!isValidCnic(cnic)) fields.cnic = "Enter a valid CNIC (e.g. 35201-1234567-1).";
  const residentialAddress = cleanText(body.residentialAddress, 200);
  if (!residentialAddress) fields.residentialAddress = "Residential address is required.";
  const city = cleanText(body.city, 60);
  if (!city) fields.city = "City is required.";
  const sellerType = body.sellerType === "business" ? "business" : body.sellerType === "individual" ? "individual" : "";
  if (!sellerType) fields.sellerType = "Choose Individual or Furniture Business.";

  let businessName = null, businessAddress = null, businessPhone = null, representativeName = null;
  if (sellerType === "business") {
    businessName = cleanText(body.businessName, 100);
    businessAddress = cleanText(body.businessAddress, 200);
    businessPhone = normalizePhone(body.businessPhone);
    representativeName = cleanText(body.representativeName, 60);
    if (!businessName) fields.businessName = "Business/shop name is required.";
    if (!businessAddress) fields.businessAddress = "Business address is required.";
    if (!businessPhone) fields.businessPhone = "Business phone number is required.";
    else if (!isValidPhone(businessPhone)) fields.businessPhone = "Enter a valid business phone number.";
    if (!representativeName) fields.representativeName = "Representative name is required.";
  }

  // Basic store display name defaults (can be refined in seller onboarding)
  const storeName = sellerType === "business" ? businessName : values.name;
  const storePhone = sellerType === "business" ? businessPhone : phone;

  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const hash = await hashPassword(values.password);
  let user;
  try {
    const { rows } = await db.query(
      `INSERT INTO users (
         name, email, password_hash, phone, address_city, account_type,
         is_seller, store_name, store_city, store_phone, whatsapp,
         cnic, residential_address, seller_type, business_name, business_address, business_phone, representative_name,
         seller_verification_status, verified_seller, plan
       ) VALUES (
         $1,$2,$3,$4,$5,'seller',
         true,$6,$5,$7,$8,
         $9,$10,$11,$12,$13,$14,$15,
         'pending', false, 'basic'
       ) RETURNING ${USER_COLUMNS}`,
      [values.name, values.email, hash, phone, city, storeName, storePhone, phone, cnic, residentialAddress, sellerType, businessName, businessAddress, businessPhone, representativeName]
    );
    user = rows[0];
  } catch (error) {
    if (error.code === "23505") throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.", { email: "This email is already registered. Try signing in." });
    throw error;
  }
  await logAudit(db, { actorId: user.id, actorRole: "seller", action: "seller_registered", entityType: "user", entityId: user.id, details: { email: user.email, sellerType, city } });
  await startSession(res, user.id);
  res.status(201).json({ user: publicUser(user) });
}

// Backward-compatible: old frontend posts to /register. Default to buyer unless explicitly seller.
router.post("/register", limiter, async (req, res) => {
  const body = req.body || {};
  const type = body.accountType || body.registerAs;
  if (type === "seller") return createSeller(req, res);
  return createBuyer(req, res);
});

router.post("/register/buyer", limiter, createBuyer);
router.post("/register/seller", limiter, createSeller);

router.post("/login", limiter, async (req, res) => {
  const { values, fields } = validateCredentials(req.body || {}, { requireName: false });
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);

  const { rows } = await db.query(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE lower(email) = $1`, [values.email]);
  const user = rows[0];
  const ok = await verifyPassword(values.password, user ? user.password_hash : await DUMMY_HASH_PROMISE);
  if (!user || !ok) throw new ApiError(401, "BAD_CREDENTIALS", "Incorrect email or password.");
  if (user.suspended_at) throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Please contact support.");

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
