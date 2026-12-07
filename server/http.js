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

/** Validate auth input. Returns { values, fields } where fields holds per-field messages. */
function validateCredentials({ name, email, password }, { requireName }) {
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
  } else if (!values.password) {
    fields.password = "Enter your password.";
  }

  return { values, fields };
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

module.exports = { ApiError, validateCredentials, parseCookies, setSessionCookie, clearSessionCookie, rateLimit };
