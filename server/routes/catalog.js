const { Router } = require("express");
const db = require("../db");
const products = require("../products");
const { ApiError } = require("../http");

const router = Router();
const num = (value) => (value === undefined || value === "" ? undefined : Number(value));

router.get("/meta", async (req, res) => {
  const [rooms, categories, range, cities, materials] = await Promise.all([
    db.query(`SELECT r.id, r.label, r.image, (SELECT count(*)::int FROM products WHERE room_id = r.id) AS count FROM rooms r ORDER BY r.sort_order`),
    db.query(`SELECT c.id, c.label, c.description, (SELECT count(*)::int FROM products WHERE category_id = c.id) AS count FROM categories c ORDER BY c.sort_order`),
    products.priceRange(),
    db.query(`SELECT DISTINCT city FROM products WHERE city IS NOT NULL AND city <> '' ORDER BY city`),
    db.query(`SELECT DISTINCT materials FROM products WHERE materials IS NOT NULL AND materials <> ''`),
  ]);
  // materials is a comma-separated string per product ("Solid oak, linen"); expose the individual materials.
  const materialList = [...new Set(materials.rows.flatMap((r) => String(r.materials).split(",").map((m) => m.trim()).filter(Boolean)))].sort((a, b) =>
    a.localeCompare(b)
  );
  res.json({
    rooms: rooms.rows,
    categories: categories.rows,
    priceRange: range,
    cities: cities.rows.map((r) => r.city),
    materials: materialList,
  });
});

router.get("/products", async (req, res) => {
  const { q, room, category, sort, city, condition, material } = req.query;
  const minPrice = num(req.query.minPrice);
  const maxPrice = num(req.query.maxPrice);
  const minRating = num(req.query.minRating);
  const sellerId = num(req.query.sellerId);
  const has3dRaw = req.query.has3d;
  const fields = {};
  if (sort !== undefined && !products.SORTS[sort]) fields.sort = "Unknown sort option.";
  if (minPrice !== undefined && !(minPrice >= 0)) fields.minPrice = "Minimum price must be a positive number.";
  if (maxPrice !== undefined && !(maxPrice >= 0)) fields.maxPrice = "Maximum price must be a positive number.";
  if (city !== undefined && (typeof city !== "string" || !city.trim() || city.length > 60)) fields.city = "City must be a non-empty name.";
  if (condition !== undefined && condition !== "new" && condition !== "used") fields.condition = "Condition must be 'new' or 'used'.";
  if (material !== undefined && (typeof material !== "string" || !material.trim() || material.length > 100)) fields.material = "Material must be a non-empty name.";
  if (minRating !== undefined && !(minRating >= 0 && minRating <= 5)) fields.minRating = "Minimum rating must be between 0 and 5.";
  if (has3dRaw !== undefined && !["true", "false", "1", "0"].includes(String(has3dRaw))) fields.has3d = "has3d must be 'true' or 'false'.";
  if (sellerId !== undefined && !Number.isInteger(sellerId)) fields.sellerId = "Seller id must be a whole number.";
  if (Object.keys(fields).length) throw new ApiError(400, "BAD_QUERY", "Invalid search options.", fields);

  const list = await products.search({
    q: typeof q === "string" ? q.slice(0, 100) : "",
    room: typeof room === "string" ? room : undefined,
    category: typeof category === "string" ? category : undefined,
    minPrice,
    maxPrice,
    sort,
    limit: num(req.query.limit) || 100,
    city: typeof city === "string" ? city.trim() : undefined,
    condition: condition === "new" || condition === "used" ? condition : undefined,
    material: typeof material === "string" ? material.trim() : undefined,
    minRating,
    has3d: has3dRaw === undefined ? undefined : has3dRaw === "true" || has3dRaw === "1",
    sellerId,
  });
  res.json({ products: list, total: list.length });
});

router.get("/products/:id", async (req, res) => {
  const product = await products.getById(req.params.id);
  if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that piece.");
  res.json({ product, related: await products.related(product) });
});

module.exports = router;
