/* Furnora server — configuration (all values can be overridden by environment variables). */
const isProduction = process.env.NODE_ENV === "production";

module.exports = {
  isProduction,
  port: Number(process.env.PORT) || 5500,
  databaseUrl: process.env.DATABASE_URL || "",
  sessionDays: Number(process.env.SESSION_DAYS) || 30,
  cookieName: "furnora_sid",
  maxCartQty: 10,

  // Trusted browser origins for state-changing requests (comma-separated, e.g. the Vercel frontend).
  frontendOrigins: (process.env.FRONTEND_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean),

  // Owner account, created on migrate. Defaults exist for local development only; production must set both.
  adminEmail: (process.env.ADMIN_EMAIL || (isProduction ? "" : "owner@furnora.local")).trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || (isProduction ? "" : "Owner-dev-123"),

  // Admin uploads (served from /assets/uploads and /assets/models).
  maxImageBytes: 5 * 1024 * 1024,
  maxModelBytes: 40 * 1024 * 1024,

  // Optional photo-to-3D provider. "Convert to 3D" is enabled only when both provider and key are set.
  model3d: {
    provider: (process.env.MODEL3D_PROVIDER || "").trim().toLowerCase(),
    apiKey: process.env.MODEL3D_API_KEY || "",
    apiBase: process.env.MODEL3D_API_BASE || "",
    pollMs: Number(process.env.MODEL3D_POLL_MS) || 5000,
    timeoutMs: Number(process.env.MODEL3D_TIMEOUT_MS) || 15 * 60 * 1000,
  },
};
