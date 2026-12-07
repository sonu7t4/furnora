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
});

module.exports = { USER_COLUMNS, userColumns, publicUser };
