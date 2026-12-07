/* LUMINA server — configuration (all values can be overridden by environment variables). */
const isProduction = process.env.NODE_ENV === "production";

module.exports = {
  isProduction,
  port: Number(process.env.PORT) || 5500,
  databaseUrl: process.env.DATABASE_URL || "",
  sessionDays: Number(process.env.SESSION_DAYS) || 30,
  cookieName: "lumina_sid",
  maxCartQty: 10,
};
