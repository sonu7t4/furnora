/* Shared shape of a user row as seen by the app. Never includes password_hash or tokens. */

/** Column list for SELECT/RETURNING. Pass a table alias (e.g. "u") when the query joins other tables. */
function userColumns(alias) {
  const p = alias ? `${alias}.` : "";
  // date_of_birth is formatted in SQL so the driver does not turn a DATE into a timezone-shifted JS Date.
  return [
    "id",
    "name",
    "email",
    "role",
    "created_at",
    "phone",
    "address_street",
    "address_city",
    "address_postal",
    "residency",
    "is_seller",
    "store_name",
    "store_city",
    "store_phone",
    "whatsapp",
    "seller_rating",
    "seller_reviews",
    "seller_sales",
    "response_time",
    "verified_seller",
    "top_seller",
    "plan",
    "free_sales_used",
    "conversions_used",
    "wallet_balance",
    "account_type",
    "seller_type",
    "business_name",
    "business_address",
    "business_phone",
    "representative_name",
    "seller_verification_status",
    "seller_verification_note",
    "seller_verified_at",
    "seller_verified_by",
    "plan_started_at",
    "plan_expires_at",
    "plan_status",
    "conversions_period_start",
    "conversions_used_period",
    "purchased_conversions",
    "suspended_at",
  ]
    .map((c) => p + c)
    .concat(
      `to_char(${p}date_of_birth, 'YYYY-MM-DD') AS date_of_birth`,
      `CASE WHEN ${p}id = (SELECT id FROM users u2 WHERE u2.id = ${p}id) THEN NULL END AS _cnic_guard`, // no-op placeholder to keep structure simple
    )
    .join(", ")
    .replace(/,\s*CASE WHEN .*?_cnic_guard/, ""); // remove placeholder
}

const USER_COLUMNS = userColumns();

function maskCnic(cnic) {
  if (!cnic) return null;
  const digits = String(cnic).replace(/\D/g, "");
  if (digits.length < 4) return "***********";
  return "*****-*******-" + digits.slice(-1);
}

const publicUser = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role || "customer",
  createdAt: row.created_at,
  phone: row.phone || null,
  addressStreet: row.address_street || null,
  addressCity: row.address_city || null,
  addressPostal: row.address_postal || null,
  dateOfBirth: row.date_of_birth || null,
  residency: row.residency || null,
  isSeller: !!row.is_seller,
  storeName: row.store_name || null,
  storeCity: row.store_city || null,
  storePhone: row.store_phone || null,
  whatsapp: row.whatsapp || null,
  sellerRating: row.seller_rating == null ? 0 : Number(row.seller_rating),
  sellerReviews: row.seller_reviews ?? 0,
  sellerSales: row.seller_sales ?? 0,
  responseTime: row.response_time || null,
  verifiedSeller: !!row.verified_seller,
  topSeller: !!row.top_seller,
  plan: row.plan || "basic",
  freeSalesUsed: row.free_sales_used ?? 0,
  conversionsUsed: row.conversions_used ?? 0,
  walletBalance: row.wallet_balance ?? 0,
  accountType: row.account_type || (row.is_seller ? "seller" : "buyer"),
  sellerType: row.seller_type || null,
  businessName: row.business_name || null,
  businessAddress: row.business_address || null,
  businessPhone: row.business_phone || null,
  representativeName: row.representative_name || null,
  sellerVerificationStatus: row.seller_verification_status || (row.is_seller ? (row.verified_seller ? "verified" : "pending") : null),
  sellerVerificationNote: row.seller_verification_note || null,
  sellerVerifiedAt: row.seller_verified_at || null,
  planStartedAt: row.plan_started_at || null,
  planExpiresAt: row.plan_expires_at || null,
  planStatus: row.plan_status || "active",
  conversionsPeriodStart: row.conversions_period_start || null,
  conversionsUsedPeriod: row.conversions_used_period ?? 0,
  purchasedConversions: row.purchased_conversions ?? 0,
  // CNIC/residential address are intentionally NOT exposed by default.
  hasCnic: !!row.cnic,
  hasResidentialAddress: !!row.residential_address,
  suspended: !!row.suspended_at,
});

module.exports = { USER_COLUMNS, userColumns, publicUser, maskCnic };
