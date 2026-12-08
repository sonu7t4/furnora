/* "Notify me when it's back" requests for out-of-stock pieces. Auth is enforced at mount; the email always comes from the session. */
const { Router } = require("express");
const db = require("../db");
const products = require("../products");
const { ApiError, rateLimit } = require("../http");

const router = Router();

router.post(
  "/",
  rateLimit({ windowMs: 60 * 60 * 1000, max: 30, key: (req) => `notify:${req.user.id}` }),
  async (req, res) => {
    const productId = req.body && req.body.productId;
    if (typeof productId !== "string" || !productId.trim() || productId.length > 120) {
      throw new ApiError(400, "VALIDATION", "A product id is required.");
    }
    const product = await products.getById(productId);
    if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that piece.");
    if (product.stock !== "out_of_stock") throw new ApiError(409, "IN_STOCK", "That piece is in stock, so there's nothing to wait for.");

    // Duplicate requests succeed silently (unique on product + email).
    await db.query(
      "INSERT INTO notify_requests (product_id, user_id, email) VALUES ($1,$2,$3) ON CONFLICT (product_id, email) DO NOTHING",
      [product.id, req.user.id, req.user.email]
    );
    res.status(201).json({ ok: true });
  }
);

module.exports = router;
