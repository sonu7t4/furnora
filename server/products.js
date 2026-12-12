/* Product queries and row → API shape mapping. */
const db = require("./db");

const COLUMNS = `p.id, p.name, p.short_name, p.room_id, p.category_id, p.type, p.finish, p.price, p.rating::float AS rating,
  p.reviews, p.added, p.image, p.room_image, p.description, p.dimensions, p.materials, p.finishes, p.specs, p.keywords, p.model, p.stock_qty,
  p.seller_id, p.condition, p.city, p.delivery_charge, p.delivery_days, p.moderation, p.promoted,
  s.id AS seller_user_id, s.store_name AS seller_store_name, s.store_city AS seller_city,
  s.seller_rating::float AS seller_rating, s.seller_reviews AS seller_reviews, s.seller_sales AS seller_sales,
  s.response_time AS seller_response_time, s.verified_seller AS seller_verified, s.top_seller AS seller_top_seller`;

/* Every product query joins the seller so toProduct() can expose the seller object. */
const SELLER_JOIN = "LEFT JOIN users s ON s.id = p.seller_id";

/** Derived availability: 0 = out_of_stock, 1-5 = low_stock, otherwise in_stock. */
function stockStatus(qty) {
  return qty <= 0 ? "out_of_stock" : qty <= 5 ? "low_stock" : "in_stock";
}

/** pg returns DATE columns as local-midnight Dates; format them locally so the day never shifts. */
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function toProduct(row) {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    room: row.room_id,
    category: row.category_id,
    type: row.type,
    finish: row.finish,
    price: row.price,
    rating: row.rating,
    reviews: row.reviews,
    added: row.added instanceof Date ? localDate(row.added) : row.added,
    image: row.image,
    roomImage: row.room_image,
    description: row.description,
    dimensions: row.dimensions,
    materials: row.materials,
    finishes: row.finishes,
    specs: row.specs,
    keywords: row.keywords,
    model: row.model,
    stockQty: row.stock_qty,
    stock: stockStatus(row.stock_qty),
    sellerId: row.seller_id || null,
    condition: row.condition || "new",
    city: row.city || "Lahore",
    deliveryCharge: row.delivery_charge,
    deliveryDays: row.delivery_days,
    moderation: row.moderation || "live",
    promoted: !!row.promoted,
    seller: row.seller_user_id
      ? {
          id: row.seller_user_id,
          storeName: row.seller_store_name,
          city: row.seller_city,
          rating: row.seller_rating,
          reviews: row.seller_reviews,
          sales: row.seller_sales,
          responseTime: row.seller_response_time,
          verified: !!row.seller_verified,
          topSeller: !!row.seller_top_seller,
        }
      : null,
  };
}

const SORTS = {
  newest: "p.added DESC, p.id",
  "price-asc": "p.price ASC, p.id",
  "price-desc": "p.price DESC, p.id",
  popular: "p.reviews DESC, p.rating DESC, p.id",
  "top-rated": "p.rating DESC, p.reviews DESC, p.id",
};

const escapeLike = (value) => value.replace(/[\\%_]/g, "\\$&");

/** Filter + sort the catalogue. Every term in `q` must appear somewhere in the product's search text. */
async function search({ q = "", room, category, minPrice, maxPrice, sort = "newest", limit = 100, city, condition, material, minRating, has3d, sellerId } = {}) {
  const where = [];
  const params = [];
  const add = (value) => params.push(value) && `$${params.length}`;

  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (terms.length) where.push(`p.search_text ILIKE ALL (${add(terms.map((t) => `%${escapeLike(t)}%`))}::text[])`);
  if (room) where.push(`p.room_id = ${add(room)}`);
  if (category) where.push(`p.category_id = ${add(category)}`);
  if (Number.isFinite(minPrice)) where.push(`p.price >= ${add(minPrice)}`);
  if (Number.isFinite(maxPrice)) where.push(`p.price <= ${add(maxPrice)}`);
  if (city) where.push(`p.city = ${add(city)}`);
  if (condition) where.push(`p.condition = ${add(condition)}`);
  if (material) where.push(`p.materials ILIKE ${add(`%${escapeLike(material)}%`)}`);
  if (Number.isFinite(minRating)) where.push(`(s.seller_rating >= ${add(minRating)} OR p.rating >= ${add(minRating)})`);
  if (has3d === true) where.push("p.model IS NOT NULL");
  if (has3d === false) where.push("p.model IS NULL");
  if (Number.isFinite(sellerId)) where.push(`p.seller_id = ${add(sellerId)}`);

  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM products p ${SELLER_JOIN}
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY ${SORTS[sort] || SORTS.newest}
      LIMIT ${add(Math.min(Math.max(Math.trunc(limit) || 100, 1), 200))}`,
    params
  );
  return rows.map(toProduct);
}

async function getById(id) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM products p ${SELLER_JOIN} WHERE p.id = $1`, [id]);
  return rows[0] ? toProduct(rows[0]) : null;
}

/** Same category first, then same room, then the most popular items. */
async function related(product, limit = 4) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM products p ${SELLER_JOIN}
      WHERE p.id <> $1
      ORDER BY (p.category_id = $2) DESC, (p.room_id = $3) DESC, p.reviews DESC, p.id
      LIMIT $4`,
    [product.id, product.category, product.room, limit]
  );
  return rows.map(toProduct);
}

async function priceRange() {
  const { rows } = await db.query("SELECT min(price)::int AS min, max(price)::int AS max FROM products");
  return rows[0];
}

module.exports = { COLUMNS, toProduct, search, getById, related, priceRange, SORTS };
