/* Session loading, auth guard and request hardening. */
const config = require("./config");
const db = require("./db");
const { hashToken } = require("./security");
const { ApiError, parseCookies } = require("./http");
const { userColumns } = require("./users");

/** Attach req.user (or null) from the session cookie. */
async function loadUser(req, res, next) {
  req.user = null;
  const token = parseCookies(req.headers.cookie)[config.cookieName];
  if (token) {
    const { rows } = await db.query(
      `SELECT ${userColumns("u")}
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [hashToken(token)]
    );
    req.user = rows[0] || null;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return next(new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue."));
  if (req.user.suspended_at) return next(new ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Please contact support."));
  next();
}

/** Admin-only API access: 401 when signed out, 403 for customers. */
function requireAdmin(req, res, next) {
  if (!req.user) return next(new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue."));
  if (req.user.role !== "admin") return next(new ApiError(403, "FORBIDDEN", "This area is for the store owner."));
  next();
}

/** Reject cross-site state-changing requests (defence in depth on top of SameSite=Lax). */
function sameOriginWrites(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try {
      host = new URL(origin).host;
    } catch {
      return next(new ApiError(403, "BAD_ORIGIN", "Cross-site request blocked."));
    }
    if (host !== req.headers.host) return next(new ApiError(403, "BAD_ORIGIN", "Cross-site request blocked."));
  }
  next();
}

function securityHeaders(req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  });
  next();
}

module.exports = { loadUser, requireAuth, requireAdmin, sameOriginWrites, securityHeaders };
