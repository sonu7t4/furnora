/* Small HTTP helpers: errors, validation, cookies, rate limiting. */
const config = require("./config");

class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CNIC_RE = /^\d{5}-?\d{7}-?\d$/;
const PHONE_RE = /^\+?[\d\s().-]+$/;

/** Validate auth input. Returns { values, fields } where fields holds per-field messages. */
function validateCredentials({ name, email, password, passwordConfirm }, { requireName }) {
  const fields = {};
  const values = {};

  if (requireName) {
    values.name = String(name ?? "").trim().replace(/\s+/g, " ");
    if (values.name.length < 2 || values.name.length > 60) fields.name = "Enter your name (2–60 characters).";
  }

  values.email = String(email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(values.email) || values.email.length > 254) fields.email = "Enter a valid email address.";

  values.password = typeof password === "string" ? password : "";
  if (requireName) {
    if (values.password.length < 8 || values.password.length > 128) fields.password = "Use 8–128 characters.";
    else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) fields.password = "Include at least one letter and one number.";
    if (passwordConfirm !== undefined) {
      const confirm = typeof passwordConfirm === "string" ? passwordConfirm : "";
      if (!confirm) fields.passwordConfirm = "Confirm your password.";
      else if (confirm !== values.password) fields.passwordConfirm = "Passwords do not match.";
    }
  } else if (!values.password) {
    fields.password = "Enter your password.";
  }

  return { values, fields };
}

function normalizePhone(value) { return String(value ?? "").trim(); }
function isValidPhone(value) { const v = normalizePhone(value); const digits = v.replace(/\D/g, ""); return PHONE_RE.test(v) && digits.length >= 7 && digits.length <= 15; }
function normalizeCnic(value) { const digits = String(value ?? "").replace(/\D/g, ""); if (digits.length !== 13) return String(value ?? "").trim(); return digits.slice(0,5)+'-'+digits.slice(5,12)+'-'+digits.slice(12); }
function isValidCnic(value) { return CNIC_RE.test(String(value ?? "").trim()); }

const TEXT_LIMITS = { phone: 20, addressStreet: 120, addressCity: 60, addressPostal: 12, residency: 60 };

/** Today as YYYY-MM-DD in local time. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Validate the optional profile fields. Only keys present in `body` are checked, so the same function serves
 * registration (a few optional extras) and PATCH /api/profile (partial updates). Empty text clears a field (null).
 * Name and email are checked too when present, because a profile can never be left without them.
 */
function validateProfile(body, { allowAccount = false } = {}) {
  const fields = {};
  const values = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
  const text = (key, label, max) => {
    if (!has(key)) return;
    if (body[key] !== null && typeof body[key] !== "string") {
      fields[key] = `${label} must be text.`;
      return;
    }
    const v = String(body[key] ?? "").trim().replace(/\s+/g, " ");
    if (v.length > max) fields[key] = `${label} is too long (${max} characters at most).`;
    else values[key] = v || null;
  };

  if (allowAccount && has("name")) {
    const v = String(body.name ?? "").trim().replace(/\s+/g, " ");
    if (v.length < 2 || v.length > 60) fields.name = "Enter your name (2–60 characters).";
    else values.name = v;
  }
  if (allowAccount && has("email")) {
    const v = String(body.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(v) || v.length > 254) fields.email = "Enter a valid email address.";
    else values.email = v;
  }

  text("phone", "Phone number", TEXT_LIMITS.phone);
  if (values.phone && !(/^\+?[\d\s().-]+$/.test(values.phone) && values.phone.replace(/\D/g, "").length >= 7 && values.phone.replace(/\D/g, "").length <= 15)) {
    fields.phone = "Enter a valid phone number (7–15 digits).";
  }
  text("addressStreet", "Street address", TEXT_LIMITS.addressStreet);
  text("addressCity", "City", TEXT_LIMITS.addressCity);
  text("addressPostal", "Postal code", TEXT_LIMITS.addressPostal);
  if (values.addressPostal && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(values.addressPostal)) fields.addressPostal = "Use letters, numbers, spaces or dashes only.";
  text("residency", "Country of residence", TEXT_LIMITS.residency);

  if (has("dateOfBirth")) {
    const raw = body.dateOfBirth === null ? "" : body.dateOfBirth;
    if (typeof raw !== "string") fields.dateOfBirth = "Use a date like 1990-04-23.";
    else if (!raw.trim()) values.dateOfBirth = null;
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) fields.dateOfBirth = "Use a date like 1990-04-23.";
    else {
      const v = raw.trim();
      const [y, m, d] = v.split("-").map(Number);
      const real = new Date(Date.UTC(y, m - 1, d));
      if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) fields.dateOfBirth = "That date doesn't exist.";
      else {
        const now = today().split("-").map(Number);
        let age = now[0] - y;
        if (now[1] < m || (now[1] === m && now[2] < d)) age -= 1;
        if (v > today()) fields.dateOfBirth = "Date of birth can't be in the future.";
        else if (age < 13) fields.dateOfBirth = "You must be at least 13 years old.";
        else if (age > 120) fields.dateOfBirth = "Enter a realistic date of birth.";
        else values.dateOfBirth = v;
      }
    }
  }
  return { values, fields };
}

/** New-password rule shared by register and change-password (same 8–128 chars, letter + number). */
function passwordRuleError(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) return "Use 8–128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Include at least one letter and one number.";
  return "";
}

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token, maxAgeSeconds) {
  const flags = [`${config.cookieName}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (config.isProduction) flags.push("Secure");
  res.append("Set-Cookie", flags.join("; "));
}

function clearSessionCookie(res) {
  setSessionCookie(res, "", 0);
}

/** Fixed-window in-memory limiter (per process). Fine for a single instance. */
function rateLimit({ windowMs, max, key }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();

  return (req, res, next) => {
    const id = key(req);
    const now = Date.now();
    const entry = hits.get(id) && hits.get(id).reset > now ? hits.get(id) : { count: 0, reset: now + windowMs };
    entry.count += 1;
    hits.set(id, entry);
    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.reset - now) / 1000)));
      return next(new ApiError(429, "RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again."));
    }
    next();
  };
}

module.exports = { ApiError, validateCredentials, validateProfile, passwordRuleError, parseCookies, setSessionCookie, clearSessionCookie, rateLimit, normalizePhone, isValidPhone, normalizeCnic, isValidCnic };
