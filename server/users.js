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
  ]
    .map((c) => p + c)
    .concat(`to_char(${p}date_of_birth, 'YYYY-MM-DD') AS date_of_birth`)
    .join(", ");
}

const USER_COLUMNS = userColumns();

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
});

module.exports = { USER_COLUMNS, userColumns, publicUser };
