const { Router } = require("express");
const db = require("../db");
const products = require("../products");
const { ApiError } = require("../http");

const router = Router();
const num = (value) => (value === undefined || value === "" ? undefined : Number(value));

router.get("/meta", async (req, res) => {
  const [rooms, categories, range] = await Promise.all([
    db.query(`SELECT r.id, r.label, r.image, (SELECT count(*)::int FROM products WHERE room_id = r.id) AS count FROM rooms r ORDER BY r.sort_order`),
    db.query(`SELECT c.id, c.label, c.description, (SELECT count(*)::int FROM products WHERE category_id = c.id) AS count FROM categories c ORDER BY c.sort_order`),
    products.priceRange(),
  ]);
  res.json({ rooms: rooms.rows, categories: categories.rows, priceRange: range });
});

router.get("/products", async (req, res) => {
  const { q, room, category, sort } = req.query;
  const minPrice = num(req.query.minPrice);
  const maxPrice = num(req.query.maxPrice);
  const fields = {};
  if (sort !== undefined && !products.SORTS[sort]) fields.sort = "Unknown sort option.";
  if (minPrice !== undefined && !(minPrice >= 0)) fields.minPrice = "Minimum price must be a positive number.";
  if (maxPrice !== undefined && !(maxPrice >= 0)) fields.maxPrice = "Maximum price must be a positive number.";
  if (Object.keys(fields).length) throw new ApiError(400, "BAD_QUERY", "Invalid search options.", fields);

  const list = await products.search({
    q: typeof q === "string" ? q.slice(0, 100) : "",
    room: typeof room === "string" ? room : undefined,
    category: typeof category === "string" ? category : undefined,
    minPrice,
    maxPrice,
    sort,
    limit: num(req.query.limit) || 100,
  });
  res.json({ products: list, total: list.length });
});

router.get("/products/:id", async (req, res) => {
  const product = await products.getById(req.params.id);
  if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that piece.");
  res.json({ product, related: await products.related(product) });
});

module.exports = router;
