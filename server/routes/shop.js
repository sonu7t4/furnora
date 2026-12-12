/* Authenticated cart and wishlist endpoints. Every query is scoped to req.user.id. */
const { Router } = require("express");
const db = require("../db");
const config = require("../config");
const products = require("../products");
const { ApiError } = require("../http");

const cart = Router();
const wishlist = Router();

async function productOr404(id) {
  if (typeof id !== "string") throw new ApiError(400, "VALIDATION", "A product id is required.");
  const product = await products.getById(id);
  if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that piece.");
  return product;
}

function parseQty(value) {
  const qty = Number(value);
  if (!Number.isInteger(qty) || qty < 1 || qty > config.maxCartQty) {
    throw new ApiError(400, "VALIDATION", `Quantity must be between 1 and ${config.maxCartQty}.`, { qty: "Invalid quantity." });
  }
  return qty;
}

function parseFinish(product, value) {
  if (value === undefined || value === null) return product.finishes[0] || null;
  if (!product.finishes.includes(value)) throw new ApiError(400, "VALIDATION", "That finish isn't available for this piece.", { finish: "Invalid finish." });
  return value;
}

/* ---- Cart ---- */

async function cartLines(userId) {
  const { rows } = await db.query(
    `SELECT c.qty, c.finish AS line_finish, ${products.COLUMNS}
       FROM cart_items c JOIN products p ON p.id = c.product_id LEFT JOIN users s ON s.id = p.seller_id
      WHERE c.user_id = $1 ORDER BY c.added_at, p.id`,
    [userId]
  );
  return rows.map((row) => ({ id: row.id, qty: row.qty, finish: row.line_finish, product: products.toProduct(row) }));
}

cart.get("/", async (req, res) => res.json({ items: await cartLines(req.user.id) }));

// Add (or increase) a line. Body: { productId, qty?, finish? }
cart.post("/items", async (req, res) => {
  const { productId, qty = 1, finish } = req.body || {};
  const product = await productOr404(productId);
  const addQty = parseQty(qty);
  const chosen = parseFinish(product, finish);
  await db.query(
    `INSERT INTO cart_items (user_id, product_id, qty, finish) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, product_id)
     DO UPDATE SET qty = LEAST(cart_items.qty + EXCLUDED.qty, $5), finish = COALESCE($6, cart_items.finish)`,
    [req.user.id, product.id, addQty, chosen, config.maxCartQty, finish === undefined ? null : chosen]
  );
  res.status(201).json({ items: await cartLines(req.user.id) });
});

// Set an exact quantity. Body: { qty }
cart.patch("/items/:id", async (req, res) => {
  const qty = parseQty((req.body || {}).qty);
  const { rowCount } = await db.query("UPDATE cart_items SET qty = $3 WHERE user_id = $1 AND product_id = $2", [req.user.id, req.params.id, qty]);
  if (!rowCount) throw new ApiError(404, "NOT_FOUND", "That item isn't in your cart.");
  res.json({ items: await cartLines(req.user.id) });
});

cart.delete("/items/:id", async (req, res) => {
  await db.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [req.user.id, req.params.id]);
  res.json({ items: await cartLines(req.user.id) });
});

/* ---- Wishlist ---- */

async function wishlistProducts(userId) {
  const { rows } = await db.query(
    `SELECT ${products.COLUMNS} FROM wishlist_items w JOIN products p ON p.id = w.product_id LEFT JOIN users s ON s.id = p.seller_id
      WHERE w.user_id = $1 ORDER BY w.added_at DESC, p.id`,
    [userId]
  );
  return rows.map(products.toProduct);
}

wishlist.get("/", async (req, res) => res.json({ items: await wishlistProducts(req.user.id) }));

wishlist.put("/:id", async (req, res) => {
  const product = await productOr404(req.params.id);
  await db.query("INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [req.user.id, product.id]);
  res.json({ items: await wishlistProducts(req.user.id) });
});

wishlist.delete("/:id", async (req, res) => {
  await db.query("DELETE FROM wishlist_items WHERE user_id = $1 AND product_id = $2", [req.user.id, req.params.id]);
  res.json({ items: await wishlistProducts(req.user.id) });
});

module.exports = { cart, wishlist };
