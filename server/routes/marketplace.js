/* Furnora marketplace API: sellers, listings, orders, chat, reviews, wallet, plans, promotions and admin.
   Mounted at /api/marketplace. Public GETs (/config, /sellers, /sellers/:id, /products/:id/reviews) need no
   session; everything else requires auth (requireAuth), admin sub-routes require role 'admin'.
   Money is PKR. A no-fee launch window is controlled by platform_settings.launch_free_until (default: 3 months
   out): until then commission, plan upgrades, promotions and extra 3D conversions are free. After it, commission
   is 7% after the first 3 free sales (rate read from platform_settings). */
const { Router } = require("express");
const db = require("../db");
const products = require("../products");
const model3d = require("../model3d");
const { ApiError } = require("../http");
const { requireAuth, requireAdmin } = require("../middleware");
const { publicUser } = require("../users");
const { logAudit } = require("../audit");

const router = Router();

/* ---------------------------------------------------------------------------
   Helpers
   --------------------------------------------------------------------------- */

function validation(fields) {
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);
}

const asText = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const asInt = (value) => (typeof value === "string" && value.trim() !== "" ? Number(value) : value);
const isIntIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function textField(body, name, label, { min = 1, max, fields, optional = false }) {
  const raw = body[name];
  if ((raw === undefined || raw === null || raw === "") && optional) return "";
  if (typeof raw !== "string") {
    fields[name] = `${label} must be text.`;
    return "";
  }
  const value = asText(raw);
  if (!value && optional) return "";
  if (value.length < min || value.length > max) fields[name] = `${label} must be ${min}–${max} characters.`;
  return value;
}

function intField(body, name, label, { min, max, fields, optional = false, fallback = undefined }) {
  const raw = body[name];
  if ((raw === undefined || raw === null || raw === "") && optional) return fallback;
  const value = asInt(raw);
  if (!isIntIn(value, min, max)) {
    fields[name] = `${label} must be a whole number between ${min} and ${max}.`;
    return null;
  }
  return value;
}

/** Platform settings with the locked defaults when a key is missing. */

async function recordOrderStatus(client, { orderId, oldStatus, newStatus, actorId=null, actorRole='system', note=null }) {
  const q = (text, params) => client ? client.query(text, params) : db.query(text, params);
  await q(
    `INSERT INTO order_status_history (order_id, old_status, new_status, changed_by, actor_role, note)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [orderId, oldStatus, newStatus, actorId, actorRole, note]
  );
}

function makeOrderNumber(id, createdAt = new Date()) {
  const year = new Date(createdAt).getUTCFullYear();
  return `ORD-${year}-${String(id).padStart(6, "0")}`;
}

function monthStartIso(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  return x.toISOString().slice(0,10);
}
async function ensureConversionPeriod(client, userId) {
  const q = (text, params) => client ? client.query(text, params) : db.query(text, params);
  const start = monthStartIso();
  const { rows } = await q("SELECT conversions_period_start, conversions_used_period, purchased_conversions FROM users WHERE id=$1 FOR UPDATE", [userId]);
  const row = rows[0];
  if (!row) return null;
  const cur = row.conversions_period_start ? String(row.conversions_period_start).slice(0,10) : null;
  if (cur !== start) {
    await q("UPDATE users SET conversions_period_start=$2, conversions_used_period=0 WHERE id=$1", [userId, start]);
    return { ...row, conversions_period_start: start, conversions_used_period: 0 };
  }
  return row;
}
const SETTING_DEFAULTS = {
  commission_rate: "0.07",
  free_sales: "3",
  free_listings: "3",
  free_conversions: "3",
  conversion_price: "1000",
  boosted_price: "1500",
  featured_price: "3000",
};

/** Default end of the no-fee launch window: 3 months from today (YYYY-MM-DD). */
function defaultLaunchFreeUntil() {
  const d = new Date();
  d.setMonth(d.getMonth() + 3);
  return d.toISOString().slice(0, 10);
}

/** True while we are still inside the launch window (no commission/fees charged). */
function isLaunchFree(until) {
  const raw = until || defaultLaunchFreeUntil();
  const t = Date.parse(`${String(raw).slice(0, 10)}T23:59:59.999Z`);
  if (!Number.isFinite(t)) return true; // unknown date: stay free rather than overcharge
  return Date.now() <= t;
}

/** Plans with effective pricing — during launch every tier is free (regular price kept for reference). */
function plansForDisplay(storedPlans, launchFree) {
  return plansWithOverrides(storedPlans).map((p) => ({
    ...p,
    regularPrice: p.price,
    price: launchFree ? 0 : p.price,
  }));
}

async function getSettings(client) {
  const q = (text, params) => (client ? client.query(text, params) : db.query(text, params));
  let rows = [];
  try {
    ({ rows } = await q("SELECT key, value FROM platform_settings"));
  } catch {
    rows = []; // table not migrated yet: fall back to defaults
  }
  const map = { ...SETTING_DEFAULTS };
  for (const row of rows) map[row.key] = row.value;
  const num = (key, fallback) => {
    const n = Number(map[key]);
    return Number.isFinite(n) ? n : fallback;
  };
  let plans = null;
  if (map.plans) {
    try {
      const parsed = JSON.parse(map.plans);
      if (parsed && typeof parsed === "object") plans = parsed;
    } catch {
      plans = null;
    }
  }
  const launchFreeUntil = (map.launch_free_until && String(map.launch_free_until).slice(0, 10)) || defaultLaunchFreeUntil();
  const launchFree = isLaunchFree(launchFreeUntil);
  const commissionRate = num("commission_rate", 0.07);
  return {
    commissionRate,
    effectiveCommissionRate: launchFree ? 0 : commissionRate,
    launchFree,
    launchFreeUntil,
    freeSales: Math.trunc(num("free_sales", 3)),
    freeListings: Math.trunc(num("free_listings", 3)),
    freeConversions: Math.trunc(num("free_conversions", 3)),
    conversionPrice: Math.trunc(num("conversion_price", 1000)),
    boostedPrice: Math.trunc(num("boosted_price", 1500)),
    featuredPrice: Math.trunc(num("featured_price", 3000)),
    plans,
  };
}

const PLANS = [
  { id: "basic", name: "Basic", price: 0, listings: null, conversions: 3, ar: false, api: false, visibility: "Standard" },
  { id: "pro", name: "Pro", price: 3000, listings: null, conversions: 10, ar: true, api: false, visibility: "Boosted" },
  { id: "premium", name: "Premium", price: 8000, listings: null, conversions: null, ar: true, api: true, visibility: "Highest + Featured" },
];
const planById = (id) => PLANS.find((p) => p.id === id) || PLANS[0];

/** Admin-edited plan overrides (stored as JSON in platform_settings.plans) merged over the locked defaults. */
function plansWithOverrides(stored) {
  if (!stored || typeof stored !== "object") return PLANS;
  return PLANS.map((p) => {
    const o = stored[p.id];
    if (!o || typeof o !== "object") return p;
    return {
      ...p,
      price: o.price !== undefined && Number.isFinite(Number(o.price)) ? Number(o.price) : p.price,
      listings: o.listings !== undefined && o.listings !== "" ? o.listings : p.listings,
      conversions: o.conversions !== undefined && o.conversions !== "" ? o.conversions : p.conversions,
      ar: o.ar !== undefined ? Boolean(o.ar) : p.ar,
      api: o.api !== undefined ? Boolean(o.api) : p.api,
      visibility: o.visibility || p.visibility,
    };
  });
}

function sellerPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    storeName: row.store_name || null,
    city: row.store_city || "Lahore",
    rating: row.seller_rating != null ? Number(row.seller_rating) : 0,
    reviews: row.seller_reviews || 0,
    sales: row.seller_sales || 0,
    responseTime: row.response_time || null,
    verified: Boolean(row.verified_seller),
    topSeller: Boolean(row.top_seller),
  };
}

function userPublic(row) {
  return {
    ...publicUser(row),
    isSeller: Boolean(row.is_seller),
    storeName: row.store_name || null,
    storeCity: row.store_city || "Lahore",
    storePhone: row.store_phone || null,
    whatsapp: row.whatsapp || null,
    sellerRating: row.seller_rating != null ? Number(row.seller_rating) : 0,
    sellerReviews: row.seller_reviews || 0,
    sellerSales: row.seller_sales || 0,
    responseTime: row.response_time || null,
    verifiedSeller: Boolean(row.verified_seller),
    topSeller: Boolean(row.top_seller),
    plan: row.plan || "basic",
    freeSalesUsed: row.free_sales_used || 0,
    conversionsUsed: row.conversions_used || 0,
    walletBalance: row.wallet_balance != null ? Number(row.wallet_balance) : 0,
    status: row.suspended_at ? "suspended" : "active",
    suspended: Boolean(row.suspended_at),
    suspendedAt: row.suspended_at || null,
    sellerVerificationStatus: row.seller_verification_status || null,
  };
}

async function getUserRow(id, client) {
  const q = (text, params) => (client ? client.query(text, params) : db.query(text, params));
  const { rows } = await q("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0] || null;
}

async function requireSeller(req, { requireVerified = false } = {}) {
  const row = await getUserRow(req.user.id);
  if (!row) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue.");
  if (!row.is_seller) throw new ApiError(403, "NOT_SELLER", "Set up your seller store first.");
  if (requireVerified) {
    const status = row.seller_verification_status || (row.verified_seller ? 'verified' : 'pending');
    if (status === 'rejected') throw new ApiError(403, "SELLER_REJECTED", "Your seller account was rejected. Please contact support or check the admin note.");
    if (status !== 'verified') throw new ApiError(403, "SELLER_PENDING", "Your seller account is pending admin verification.");
  }
  return row;
}

function requireWalletNonNegative(sellerRow) {
  if (Number(sellerRow.wallet_balance || 0) < 0) {
    throw new ApiError(403, "WALLET_NEGATIVE", "Your wallet balance is negative. Top up your wallet to list or promote again.");
  }
}

/** Product row (with marketplace columns + seller join) -> API shape. Builds on products.toProduct(). */
const PRODUCT_EXTRA = `p.seller_id, p.condition, p.city, p.delivery_charge, p.delivery_days,
  p.moderation, p.promoted, p.promotion_type,
  s.store_name AS seller_store_name, s.store_city AS seller_store_city,
  s.seller_rating AS seller_rating, s.seller_reviews AS seller_reviews, s.seller_sales AS seller_sales,
  s.response_time AS seller_response_time, s.verified_seller AS seller_verified, s.top_seller AS seller_top_seller,
  (SELECT status FROM model_jobs j WHERE j.product_id = p.id ORDER BY j.id DESC LIMIT 1) AS latest_job_status`;

function toMarketProduct(row) {
  const base = products.toProduct(row);
  const model = row.model || base.model || null;
  return {
    ...base,
    seller: row.seller_id
      ? {
          id: row.seller_id,
          storeName: row.seller_store_name || null,
          city: row.seller_store_city || "Lahore",
          rating: row.seller_rating != null ? Number(row.seller_rating) : 0,
          reviews: row.seller_reviews || 0,
          sales: row.seller_sales || 0,
          responseTime: row.seller_response_time || null,
          verified: Boolean(row.seller_verified),
          topSeller: Boolean(row.seller_top_seller),
        }
      : null,
    condition: row.condition || "new",
    city: row.city || null,
    deliveryCharge: row.delivery_charge != null ? Number(row.delivery_charge) : 1500,
    deliveryDays: row.delivery_days || null,
    moderation: row.moderation || "live",
    promoted: Boolean(row.promoted),
    promotionType: row.promotion_type || null,
    modelStatus: !model ? "none" : model.source === "generated" ? "generated" : "manual",
    latestJobStatus: row.latest_job_status || null,
  };
}

async function productRowById(id) {
  const { rows } = await db.query(
    `SELECT ${products.COLUMNS}, ${PRODUCT_EXTRA} FROM products p LEFT JOIN users s ON s.id = p.seller_id WHERE p.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function sellerUsage(sellerRow, settings) {
  const plan = planById(sellerRow.plan || "basic");
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM products WHERE seller_id = $1 AND moderation IN ('live','pending')",
    [sellerRow.id]
  );
  const start = monthStartIso();
  const periodStart = sellerRow.conversions_period_start ? String(sellerRow.conversions_period_start).slice(0,10) : null;
  const conversionsUsedPeriod = periodStart === start ? (sellerRow.conversions_used_period || 0) : 0;
  const allowance = plan.conversions;
  const freeSalesTotal = settings ? settings.freeSales : 3;
  return {
    listingsUsed: rows[0].n,
    listingsLimit: plan.listings, // null = unlimited
    conversionsUsed: conversionsUsedPeriod,
    conversionsLimit: allowance,
    conversionsFreeLeft: allowance == null ? null : Math.max(0, allowance - conversionsUsedPeriod),
    purchasedConversions: sellerRow.purchased_conversions || 0,
    freeSalesLeft: Math.max(0, freeSalesTotal - (sellerRow.free_sales_used || 0)),
    freeSalesTotal,
    planStatus: sellerRow.plan_status || 'active',
    planExpiresAt: sellerRow.plan_expires_at || null,
  };
}

const ORDER_STATUSES = ["placed", "confirmed", "processing", "dispatched", "out_for_delivery", "delivered", "review_requested", "cancelled"];
const NEXT_STATUS = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["dispatched", "cancelled"],
  dispatched: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: ["review_requested"],
  review_requested: [],
  cancelled: [],
};

function orderPublic(row) {
  return {
    id: row.id,
    number: row.number,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status || null,
    deliveryMethod: row.delivery_method,
    subtotal: Number(row.subtotal),
    deliveryCharge: Number(row.delivery_charge),
    total: Number(row.total),
    commission: Number(row.commission),
    netPayout: Number(row.net_payout),
    addressStreet: row.address_street,
    addressCity: row.address_city,
    addressPhone: row.address_phone,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    cancelledAt: row.cancelled_at || null,
    cancelledBy: row.cancelled_by || null,
    cancelReason: row.cancel_reason || null,
  };
}

async function orderWithItems(orderRow, { includeHistory=false } = {}) {
  const { rows } = await db.query(
    `SELECT oi.*, p.name AS product_name, p.image AS product_image
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1 ORDER BY oi.product_id`,
    [orderRow.id]
  );
  let history = undefined;
  if (includeHistory) {
    const h = await db.query(
      `SELECT h.*, u.name AS actor_name FROM order_status_history h LEFT JOIN users u ON u.id = h.changed_by
        WHERE h.order_id = $1 ORDER BY h.created_at ASC, h.id ASC`, [orderRow.id]
    );
    history = h.rows.map((r)=>({ id:r.id, oldStatus:r.old_status, newStatus:r.new_status, changedBy:r.changed_by, actorName:r.actor_name||null, actorRole:r.actor_role, note:r.note||null, createdAt:r.created_at }));
  }
  return {
    ...orderPublic(orderRow),
    items: rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name || null,
      productImage: r.product_image || null,
      qty: r.qty,
      price: Number(r.price),
      finish: r.finish || null,
    })),
    ...(includeHistory ? { history } : {}),
  };
}

const chatPublic = (row) => ({
  id: row.id,
  productId: row.product_id,
  buyerId: row.buyer_id,
  sellerId: row.seller_id,
  createdAt: row.created_at,
});

const messagePublic = (row) => ({
  id: row.id,
  chatId: row.chat_id,
  senderId: row.sender_id,
  text: row.text,
  imageUrl: row.image_url || null,
  read: Boolean(row.read),
  createdAt: row.created_at,
});

/* ---------------------------------------------------------------------------
   Public
   --------------------------------------------------------------------------- */

router.get("/config", async (req, res) => {
  const s = await getSettings();
  res.json({
    commissionRate: s.effectiveCommissionRate,
    configuredCommissionRate: s.commissionRate,
    launchFree: s.launchFree,
    launchFreeUntil: s.launchFreeUntil,
    freeSales: s.freeSales,
    freeListings: s.freeListings,
    freeConversions: s.freeConversions,
    conversionPrice: s.launchFree ? 0 : s.conversionPrice,
    boostedPrice: s.launchFree ? 0 : s.boostedPrice,
    featuredPrice: s.launchFree ? 0 : s.featuredPrice,
    plans: plansForDisplay(s.plans, s.launchFree),
  });
});

router.get("/sellers", async (req, res) => {
  const { rows } = await db.query(
    "SELECT * FROM users WHERE is_seller = true ORDER BY seller_sales DESC NULLS LAST, id LIMIT 200"
  );
  res.json({ sellers: rows.map(sellerPublic) });
});

router.get("/sellers/:id", async (req, res) => {
  const sellerId = Number(req.params.id);
  if (!Number.isInteger(sellerId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that seller.");
  const row = await getUserRow(sellerId);
  if (!row || !row.is_seller) throw new ApiError(404, "NOT_FOUND", "We couldn't find that seller.");
  const { rows } = await db.query(
    `SELECT ${products.COLUMNS}, ${PRODUCT_EXTRA} FROM products p LEFT JOIN users s ON s.id = p.seller_id
      WHERE p.seller_id = $1 AND p.moderation = 'live' ORDER BY p.added DESC, p.id`,
    [sellerId]
  );
  res.json({ seller: sellerPublic(row), products: rows.map(toMarketProduct) });
});

router.get("/products/:id/reviews", async (req, res) => {
  const row = await productRowById(req.params.id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  const { rows } = await db.query(
    `SELECT r.*, u.name AS buyer_name FROM reviews r JOIN users u ON u.id = r.buyer_id
      WHERE r.product_id = $1 ORDER BY r.created_at DESC, r.id DESC`,
    [req.params.id]
  );
  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const r of rows) {
    if (breakdown[r.rating] !== undefined) breakdown[r.rating] += 1;
    sum += r.rating;
  }
  res.json({
    average: rows.length ? Math.round((sum / rows.length) * 10) / 10 : 0,
    total: rows.length,
    breakdown,
    reviews: rows.map((r) => ({
      id: r.id,
      buyerName: r.buyer_name,
      rating: r.rating,
      text: r.text,
      photos: r.photos || [],
      sellerReply: r.seller_reply || null,
      verified: Boolean(r.verified),
      createdAt: r.created_at,
    })),
  });
});

/* ---- Everything below needs a signed-in user ---- */
router.use(requireAuth);

/* ---------------------------------------------------------------------------
   Seller onboarding + dashboard
   --------------------------------------------------------------------------- */

router.post("/seller/onboard", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const storeName = textField(body, "storeName", "Store name", { min: 2, max: 60, fields });
  const city = textField(body, "city", "City", { min: 2, max: 60, fields, optional: true }) || "Lahore";
  const phone = textField(body, "phone", "Phone", { min: 7, max: 20, fields, optional: true }) || null;
  const whatsapp = textField(body, "whatsapp", "WhatsApp", { min: 7, max: 20, fields, optional: true }) || null;
  const deliveryCharge = intField(body, "deliveryCharge", "Delivery charge", { min: 0, max: 100000, fields, optional: true, fallback: 1500 });
  const deliveryDays = textField(body, "deliveryDays", "Delivery time", { min: 1, max: 60, fields, optional: true }) || null;
  const payoutMethod = typeof body.payoutMethod === "string" ? asText(body.payoutMethod).slice(0, 40) : null;
  const payoutDetail = typeof body.payoutDetail === "string" ? asText(body.payoutDetail).slice(0, 120) : null;
  validation(fields);
  // Existing accounts can become sellers; preserve verification status if already set.
  const { rows } = await db.query(
    `UPDATE users SET is_seller = true, account_type = 'seller', store_name = $2, store_city = $3, store_phone = $4, whatsapp = $5,
       seller_verification_status = COALESCE(NULLIF(seller_verification_status,''), 'pending')
      WHERE id = $1 RETURNING *`,
    [req.user.id, storeName, city, phone, whatsapp]
  );
  await logAudit(db, { actorId: req.user.id, actorRole: 'seller', action: 'seller_onboarded', entityType: 'user', entityId: req.user.id, details: { storeName, city } });
  res.status(201).json({
    user: publicUser(rows[0]),
    defaults: { deliveryCharge, deliveryDays, payoutMethod, payoutDetail },
  });
});

router.get("/seller/me", async (req, res) => {
  const row = await getUserRow(req.user.id);
  if (!row || !row.is_seller) throw new ApiError(403, "NOT_SELLER", "Set up your seller store first.");
  const settings = await getSettings();
  const plan = planById(row.plan || "basic");
  res.json({
    seller: userPublic(row),
    plan,
    usage: await sellerUsage(row, settings),
    wallet: { balance: Number(row.wallet_balance || 0) },
  });
});

/* ---------------------------------------------------------------------------
   Listings
   --------------------------------------------------------------------------- */

const slugify = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "listing";

router.post("/listings", async (req, res) => {
  const seller = await requireSeller(req, { requireVerified: true });
  requireWalletNonNegative(seller);
  const settings = await getSettings();
  const plan = planById(seller.plan || "basic");
  const usage = await sellerUsage(seller, settings);
  if (plan.listings != null && usage.listingsUsed >= plan.listings) {
    throw new ApiError(403, "LIMIT_REACHED", `Your ${plan.name} plan allows ${plan.listings} active listings. Upgrade your plan to list more.`);
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const title = textField(body, "title", "Title", { min: 2, max: 80, fields });
  const category = textField(body, "category", "Category", { min: 1, max: 40, fields });
  const room = textField(body, "room", "Room", { min: 1, max: 40, fields });
  const price = intField(body, "price", "Price", { min: 1, max: 100000000, fields });
  const condition = body.condition === undefined || body.condition === null ? "new" : String(body.condition);
  if (!["new", "used"].includes(condition)) fields.condition = "Condition must be 'new' or 'used'.";
  const city = textField(body, "city", "City", { min: 2, max: 60, fields, optional: true }) || seller.store_city || "Lahore";
  const material = textField(body, "material", "Material", { min: 1, max: 80, fields, optional: true }) || "";
  const dimensions = textField(body, "dimensions", "Dimensions", { min: 1, max: 80, fields, optional: true }) || "";
  const description = textField(body, "description", "Description", { min: 10, max: 1000, fields, optional: true }) || title;
  const stockQty = intField(body, "stockQty", "Stock", { min: 0, max: 100000, fields, optional: true, fallback: 1 });
  const deliveryCharge = intField(body, "deliveryCharge", "Delivery charge", { min: 0, max: 100000, fields, optional: true, fallback: 1500 });
  const deliveryDays = textField(body, "deliveryDays", "Delivery time", { min: 1, max: 60, fields, optional: true }) || null;
  const image = typeof body.image === "string" && body.image.startsWith("assets/") ? body.image : "assets/images/products/castello-sofa.webp";
  const roomImage = typeof body.roomImage === "string" && body.roomImage.startsWith("assets/") ? body.roomImage : "";
  validation(fields);

  const { rows: rooms } = await db.query("SELECT id, label, image FROM rooms WHERE id = $1", [room]);
  if (!rooms[0]) throw new ApiError(400, "VALIDATION", "Choose a valid room.", { room: "Choose a valid room." });
  const { rows: cats } = await db.query("SELECT id, label FROM categories WHERE id = $1", [category]);
  if (!cats[0]) throw new ApiError(400, "VALIDATION", "Choose a valid category.", { category: "Choose a valid category." });

  let slug = slugify(title);
  let attempt = 0;
  for (;;) {
    const candidate = attempt === 0 ? slug : `${slug}-${attempt + 1}`;
    const { rows } = await db.query("SELECT 1 FROM products WHERE id = $1", [candidate]);
    if (!rows[0]) {
      slug = candidate;
      break;
    }
    attempt += 1;
    if (attempt > 20) throw new ApiError(409, "ID_TAKEN", "A listing with this title already exists. Change the title slightly.");
  }

  const shortName = title.split(" ")[0] || title;
  const type = cats[0].label;
  const finish = "natural";
  const keywords = [...new Set(title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))].slice(0, 15);
  const searchText = [title, shortName, finish, type, material, description, rooms[0].label, cats[0].label, ...keywords].join(" ").toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  await db.query(
    `INSERT INTO products (id, name, short_name, room_id, category_id, type, finish, price, rating, reviews, added,
       image, room_image, description, dimensions, materials, finishes, specs, keywords, model, search_text, stock_qty,
       origin, seller_id, condition, city, delivery_charge, delivery_days, moderation, promoted)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,0,$9,$10,$11,$12,$13,$14,'{}','[]',$15,NULL,$16,$17,'seller',$18,$19,$20,$21,$22,'pending',false)`,
    [
      slug, title, shortName, room, category, type, finish, price, today,
      image, roomImage || rooms[0].image, description, dimensions, material, keywords, searchText, stockQty,
      seller.id, condition, city, deliveryCharge, deliveryDays,
    ]
  );
  const created = await productRowById(slug);
  res.status(201).json({ product: toMarketProduct(created) });
});

router.get("/seller/listings", async (req, res) => {
  const seller = await requireSeller(req);
  const { rows } = await db.query(
    `SELECT ${products.COLUMNS}, ${PRODUCT_EXTRA} FROM products p LEFT JOIN users s ON s.id = p.seller_id
      WHERE p.seller_id = $1 ORDER BY p.added DESC, p.id`,
    [seller.id]
  );
  res.json({ products: rows.map(toMarketProduct) });
});

router.patch("/listings/:id", async (req, res) => {
  const seller = await requireSeller(req);
  const row = await productRowById(req.params.id);
  if (!row || row.seller_id !== seller.id) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (body.paused !== undefined) {
    throw new ApiError(400, "VALIDATION", "Pausing isn't available yet — delete the listing to take it down.", {
      paused: "Pausing isn't available yet. Delete the listing to take it down.",
    });
  }
  const fields = {};
  const updates = [];
  const params = [];
  const set = (column, value) => {
    params.push(value);
    updates.push(`${column} = $${params.length}`);
  };
  if (body.price !== undefined) {
    const price = intField(body, "price", "Price", { min: 1, max: 100000000, fields });
    if (price !== null) set("price", price);
  }
  if (body.stockQty !== undefined) {
    const stockQty = intField(body, "stockQty", "Stock", { min: 0, max: 100000, fields });
    if (stockQty !== null) set("stock_qty", stockQty);
  }
  if (body.deliveryCharge !== undefined) {
    const deliveryCharge = intField(body, "deliveryCharge", "Delivery charge", { min: 0, max: 100000, fields });
    if (deliveryCharge !== null) set("delivery_charge", deliveryCharge);
  }
  if (body.deliveryDays !== undefined) {
    const deliveryDays = textField(body, "deliveryDays", "Delivery time", { min: 1, max: 60, fields, optional: true });
    set("delivery_days", deliveryDays || null);
  }
  validation(fields);
  if (!updates.length) throw new ApiError(400, "VALIDATION", "Nothing to update.", { body: "Send price, stockQty, deliveryCharge or deliveryDays." });
  params.push(req.params.id);
  await db.query(`UPDATE products SET ${updates.join(", ")} WHERE id = $${params.length}`, params);
  res.json({ product: toMarketProduct(await productRowById(req.params.id)) });
});

router.delete("/listings/:id", async (req, res) => {
  const seller = await requireSeller(req);
  const { rowCount } = await db.query("DELETE FROM products WHERE id = $1 AND seller_id = $2", [req.params.id, seller.id]);
  if (!rowCount) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  res.json({ ok: true });
});

/* ---- Photo-to-3D for a listing ---- */
router.post("/listings/:id/generate-3d", async (req, res) => {
  const seller = await requireSeller(req, { requireVerified: true });
  const row = await productRowById(req.params.id);
  if (!row || row.seller_id !== seller.id) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  const info = model3d.status();
  if (!info.available) {
    throw new ApiError(503, "MODEL3D_UNAVAILABLE", "Image-to-3D conversion is unavailable right now because the AI provider is not configured. You can upload an existing .glb file instead.");
  }
  const settings = await getSettings();
  const plan = planById(seller.plan || "basic");
  const allowance = plan.conversions; // null = unlimited (Premium)
  const client = await db.getPool().connect();
  try {
    await client.query("BEGIN");
    const fresh = (await client.query("SELECT * FROM users WHERE id=$1 FOR UPDATE", [seller.id])).rows[0];
    const period = await ensureConversionPeriod(client, seller.id);
    const used = period.conversions_used_period || 0;
    const purchased = fresh.purchased_conversions || 0;
    let charged = 0;
    let creditSource = "monthly";
    if (allowance == null) {
      creditSource = "unlimited";
    } else if (used < allowance) {
      creditSource = "monthly";
    } else if (purchased > 0) {
      creditSource = "purchased";
    } else if (settings.launchFree) {
      // Launch window: extra conversions are free for everyone.
      charged = 0;
      creditSource = "launch_free";
    } else {
      charged = settings.conversionPrice;
      creditSource = "paid";
      if (Number(fresh.wallet_balance || 0) < charged) {
        throw new ApiError(403, "WALLET_LOW", `Photo-to-3D costs PKR ${charged.toLocaleString("en-PK")} after your plan credits. Top up your wallet or buy extra conversions.`);
      }
    }
    // Prevent duplicate active job
    const active = await client.query("SELECT id FROM model_jobs WHERE product_id=$1 AND status IN ('queued','running') LIMIT 1", [row.id]);
    if (active.rows[0]) throw new ApiError(409, "JOB_ACTIVE", "A 3D conversion is already running for this product.");

    const { rows: jobRows } = await client.query(
      "INSERT INTO model_jobs (product_id, provider, status, progress, created_by, charged_pkr, credit_deducted, credit_source) VALUES ($1,$2,'queued',0,$3,$4,false,$5) RETURNING *",
      [row.id, info.provider, seller.id, charged, creditSource]
    );
    const job = { id: jobRows[0].id, productId: row.id, status: "queued", progress: 0, error: null, createdAt: jobRows[0].created_at, updatedAt: jobRows[0].updated_at };

    // Do not deduct credits/money on failure. We only deduct on successful completion (worker handles this).
    await logAudit(client, { actorId: seller.id, actorRole: 'seller', action: 'conversion_requested', entityType: 'model_job', entityId: job.id, details: { productId: row.id, chargedPkr: charged, creditSource } });
    await client.query("COMMIT");

    // Start async work after commit.
    model3d.runExistingJob(job.id).catch((e) => console.error("3D job start failed:", e));
    const freeLeft = allowance == null ? null : Math.max(0, allowance - used - (creditSource === 'monthly' ? 1 : 0));
    res.status(202).json({ job, usage: { freeLeft, charged, creditSource, note: "Credits/charges are applied only after a successful conversion." } });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

/* ---- Seller uploads an existing GLB (no conversion credits) ---- */
router.post("/listings/:id/model", async (req, res) => {
  const seller = await requireSeller(req, { requireVerified: true });
  const row = await productRowById(req.params.id);
  if (!row || row.seller_id !== seller.id) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  const { readSingleFile } = require("../multipart");
  const fs = require("node:fs");
  const path = require("node:path");
  const crypto = require("node:crypto");
  const config = require("../config");
  const ROOT = path.join(__dirname, "..", "..");
  const MODELS_DIR = path.join(ROOT, "assets", "models");
  const file = await readSingleFile(req, "file", config.maxModelBytes);
  if (file.data.slice(0, 4).toString("latin1") !== "glTF" || file.data.readUInt32LE(4) !== 2) throw new ApiError(415, "BAD_FILE", "Upload a binary glTF 2.0 file (.glb).");
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const safeBase = path.basename(file.name || "model", path.extname(file.name || "")).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "model";
  const name = `${row.id}-${safeBase}-${crypto.randomBytes(4).toString("hex")}.glb`;
  await fs.promises.writeFile(path.join(MODELS_DIR, name), file.data);
  const model = { src: `assets/models/${name}`, ar: true, source: "manual", uploadedAt: new Date().toISOString(), credit: "Seller-uploaded GLB model" };
  await db.query("UPDATE products SET model = $2::jsonb WHERE id=$1", [row.id, JSON.stringify(model)]);
  await logAudit(db, { actorId: seller.id, actorRole: 'seller', action: 'listing_model_uploaded', entityType: 'product', entityId: row.id, details: { path: model.src, bytes: file.data.length } });
  res.status(201).json({ model, product: toMarketProduct(await productRowById(row.id)) });
});

/* ---- Promote a listing ---- */
router.post("/listings/:id/promote", async (req, res) => {
  const seller = await requireSeller(req, { requireVerified: true });
  const settings = await getSettings();
  if (!settings.launchFree) requireWalletNonNegative(seller);
  const row = await productRowById(req.params.id);
  if (!row || row.seller_id !== seller.id) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const type = body.type;
  if (!["boosted", "featured"].includes(type)) {
    throw new ApiError(400, "VALIDATION", "Promotion type must be 'boosted' or 'featured'.", { type: "Choose boosted or featured." });
  }
  const price = settings.launchFree ? 0 : type === "boosted" ? settings.boostedPrice : settings.featuredPrice;
  if (price > 0 && Number(seller.wallet_balance || 0) < price) {
    throw new ApiError(403, "WALLET_LOW", `A ${type} promotion costs PKR ${price.toLocaleString("en-PK")}. Top up your wallet first.`);
  }
  const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const client = await db.getPool().connect();
  try {
    await client.query("BEGIN");
    if (price > 0) {
      await client.query("UPDATE users SET wallet_balance = wallet_balance - $2 WHERE id = $1", [seller.id, price]);
      await client.query("INSERT INTO wallet_transactions (user_id, kind, amount, description) VALUES ($1,'promotion',$2,$3)", [
        seller.id,
        -price,
        `${type} promotion for ${row.name}`,
      ]);
    }
    const { rows } = await client.query(
      "INSERT INTO promotions (product_id, seller_id, type, price, ends_at) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [row.id, seller.id, type, price, endsAt]
    );
    await client.query("UPDATE products SET promoted = true, promotion_type = $2 WHERE id = $1", [row.id, type]);
    await client.query("COMMIT");
    res.status(201).json({
      promotion: { id: rows[0].id, productId: rows[0].product_id, type: rows[0].type, price: Number(rows[0].price), endsAt: rows[0].ends_at },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

/* ---------------------------------------------------------------------------
   Seller orders
   --------------------------------------------------------------------------- */

router.get("/seller/orders", async (req, res) => {
  const seller = await requireSeller(req);
  const { rows } = await db.query("SELECT * FROM orders WHERE seller_id = $1 ORDER BY created_at DESC, id DESC", [seller.id]);
  const orders = [];
  for (const row of rows) orders.push(await orderWithItems(row));
  res.json({ orders });
});

router.patch("/seller/orders/:id", async (req, res) => {
  const seller = await requireSeller(req);
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const { rows } = await db.query("SELECT * FROM orders WHERE id = $1 AND seller_id = $2", [orderId, seller.id]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const order = rows[0];
  const status = (req.body || {}).status;
  const note = typeof (req.body||{}).note === 'string' ? (req.body.note.trim().slice(0,300) || null) : null;
  if (!ORDER_STATUSES.includes(status)) {
    throw new ApiError(400, "VALIDATION", "Unknown order status.", { status: "Choose a valid order status." });
  }
  if (!(NEXT_STATUS[order.status] || []).includes(status)) {
    throw new ApiError(400, "VALIDATION", `An order can't move from ${order.status} to ${status}.`, {
      status: `An order can't move from ${order.status} to ${status}.`,
    });
  }
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const { rows: updated } = await client.query("UPDATE orders SET status = $2, updated_at = now(), cancelled_at = CASE WHEN $2='cancelled' THEN now() ELSE cancelled_at END, cancelled_by = CASE WHEN $2='cancelled' THEN $3 ELSE cancelled_by END, cancel_reason = CASE WHEN $2='cancelled' THEN $4 ELSE cancel_reason END WHERE id = $1 RETURNING *", [orderId, status, seller.id, note]);
    await recordOrderStatus(client, { orderId, oldStatus: order.status, newStatus: status, actorId: seller.id, actorRole: 'seller', note });
    await logAudit(client, { actorId: seller.id, actorRole: 'seller', action: 'order_status_changed', entityType: 'order', entityId: orderId, details: { from: order.status, to: status, note } });
    await client.query('COMMIT');
    res.json({ order: await orderWithItems(updated[0], { includeHistory: true }) });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});

/* ---------------------------------------------------------------------------
   Checkout / buyer orders
   --------------------------------------------------------------------------- */

const PAYMENT_METHODS = ["cod", "jazzcash", "easypaisa", "card", "bank"];

router.post("/orders", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const address = body.address && typeof body.address === "object" ? body.address : {};
  const name = textField(address, "name", "Name", { min: 2, max: 60, fields });
  const phone = textField(address, "phone", "Phone", { min: 7, max: 20, fields });
  const street = textField(address, "street", "Street address", { min: 3, max: 120, fields });
  const city = textField(address, "city", "City", { min: 2, max: 60, fields });
  textField(address, "postal", "Postal code", { min: 1, max: 12, fields, optional: true });
  const paymentMethod = body.paymentMethod;
  if (!PAYMENT_METHODS.includes(paymentMethod)) fields.paymentMethod = "Choose a payment method (COD, JazzCash, EasyPaisa, card or bank).";
  const deliveryMethod = body.deliveryMethod === undefined ? "self" : body.deliveryMethod;
  if (deliveryMethod === "partner") {
    throw new ApiError(400, "PARTNER_COMING_SOON", "Partner delivery is coming soon. Please choose seller self-delivery for now.");
  }
  if (deliveryMethod !== "self") fields.deliveryMethod = "Delivery method must be 'self'.";
  validation(fields);

  const settings = await getSettings();
  const { rows: lines } = await db.query(
    `SELECT c.qty, c.finish, ${products.COLUMNS}, p.seller_id, p.delivery_charge AS line_delivery_charge
       FROM cart_items c JOIN products p ON p.id = c.product_id LEFT JOIN users s ON s.id = p.seller_id
      WHERE c.user_id = $1 ORDER BY p.seller_id NULLS LAST, p.id`,
    [req.user.id]
  );
  if (!lines.length) throw new ApiError(400, "VALIDATION", "Your cart is empty.", { cart: "Add something to your cart first." });

  // Group lines by seller (catalogue pieces have no seller: one order with seller_id NULL).
  const groups = new Map();
  for (const line of lines) {
    const key = line.seller_id == null ? "store" : String(line.seller_id);
    if (!groups.has(key)) groups.set(key, { sellerId: line.seller_id, lines: [] });
    groups.get(key).lines.push(line);
  }

  const client = await db.getPool().connect();
  const created = [];
  try {
    await client.query("BEGIN");
    for (const group of groups.values()) {
      const subtotal = group.lines.reduce((sum, l) => sum + Number(l.price) * l.qty, 0);
      const deliveryCharge = group.lines.reduce((sum, l) => sum + Number(l.line_delivery_charge || 1500), 0);
      const total = subtotal + deliveryCharge;
      let commission = 0;
      let sellerRow = null;
      if (group.sellerId != null) {
        sellerRow = (await client.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [group.sellerId])).rows[0];
      }
      if (sellerRow && !settings.launchFree) {
        if ((sellerRow.free_sales_used || 0) < settings.freeSales) {
          commission = 0;
          await client.query("UPDATE users SET free_sales_used = free_sales_used + 1 WHERE id = $1", [group.sellerId]);
        } else {
          commission = Math.round(subtotal * settings.commissionRate);
        }
      }
      const netPayout = subtotal - commission;
      const { rows: orderRows } = await client.query(
        `INSERT INTO orders (number, buyer_id, seller_id, status, payment_method, delivery_method,
           subtotal, delivery_charge, total, commission, net_payout, address_street, address_city, address_phone, payment_status)
         VALUES ('PENDING', $1, $2, 'placed', $3, 'self', $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
        [req.user.id, group.sellerId, paymentMethod, subtotal, deliveryCharge, total, commission, netPayout, street, city, phone, paymentMethod === 'cod' ? 'cod_pending' : 'pending']
      );
      const order = orderRows[0];
      const number = makeOrderNumber(order.id, order.created_at);
      await client.query("UPDATE orders SET number = $2 WHERE id = $1", [order.id, number]);
      for (const line of group.lines) {
        await client.query("INSERT INTO order_items (order_id, product_id, qty, price, finish) VALUES ($1,$2,$3,$4,$5)", [
          order.id,
          line.id,
          line.qty,
          line.price,
          line.finish || null,
        ]);
      }
      await recordOrderStatus(client, { orderId: order.id, oldStatus: null, newStatus: 'placed', actorId: req.user.id, actorRole: 'buyer', note: 'Order placed' });
      await logAudit(client, { actorId: req.user.id, actorRole: 'buyer', action: 'order_created', entityType: 'order', entityId: order.id, details: { number, sellerId: group.sellerId, total, paymentMethod } });
      // COD: seller collects the cash, so the commission is debited from the seller wallet now.
      if (sellerRow && paymentMethod === "cod" && commission > 0) {
        await client.query("UPDATE users SET wallet_balance = wallet_balance - $2 WHERE id = $1", [group.sellerId, commission]);
        await client.query("INSERT INTO wallet_transactions (user_id, kind, amount, description) VALUES ($1,'commission',$2,$3)", [
          group.sellerId,
          -commission,
          `Commission on order ${number}`,
        ]);
      }
      created.push({ id: order.id, number, status: "placed", total, commission, netPayout, paymentMethod });
    }
    await client.query("DELETE FROM cart_items WHERE user_id = $1", [req.user.id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  void name;
  res.status(201).json({ orders: created });
});

router.get("/orders", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM orders WHERE buyer_id = $1 ORDER BY created_at DESC, id DESC", [req.user.id]);
  const orders = [];
  for (const row of rows) orders.push(await orderWithItems(row, { includeHistory: true }));
  res.json({ orders });
});

router.get("/orders/:id", async (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const { rows } = await db.query("SELECT * FROM orders WHERE id = $1", [orderId]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const order = rows[0];
  const isAdmin = req.user.role === "admin";
  if (order.buyer_id !== req.user.id && order.seller_id !== req.user.id && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "That order isn't yours.");
  }
  res.json({ order: await orderWithItems(order, { includeHistory: true }) });
});

/* ---------------------------------------------------------------------------
   Chat
   --------------------------------------------------------------------------- */

router.get("/chat", async (req, res) => {
  const { rows } = await db.query(
    `SELECT c.*, p.name AS product_name, p.image AS product_image,
            bu.name AS buyer_name, su.store_name AS seller_store_name, su.name AS seller_name,
            (SELECT m.text FROM chat_messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_text,
            (SELECT m.created_at FROM chat_messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_at,
            (SELECT count(*)::int FROM chat_messages m WHERE m.chat_id = c.id AND m.sender_id <> $1 AND m."read" = false) AS unread
       FROM chats c JOIN products p ON p.id = c.product_id
       JOIN users bu ON bu.id = c.buyer_id JOIN users su ON su.id = c.seller_id
      WHERE c.buyer_id = $1 OR c.seller_id = $1 ORDER BY last_at DESC NULLS LAST, c.id DESC`,
    [req.user.id]
  );
  res.json({
    chats: rows.map((r) => ({
      ...chatPublic(r),
      product: { id: r.product_id, name: r.product_name, image: r.product_image },
      otherParty: { name: r.buyer_id === req.user.id ? r.seller_store_name || r.seller_name : r.buyer_name },
      lastMessage: r.last_text || null,
      lastAt: r.last_at || null,
      unread: r.unread,
    })),
  });
});

router.post("/chat", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const productId = typeof body.productId === "string" ? body.productId : "";
  if (!productId) fields.productId = "A product id is required.";
  const message = textField(body, "message", "Message", { min: 1, max: 1000, fields });
  validation(fields);
  const row = await productRowById(productId);
  if (!row) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  if (!row.seller_id) throw new ApiError(400, "VALIDATION", "This piece has no seller to chat with.", { productId: "This piece has no seller to chat with." });
  if (row.seller_id === req.user.id) throw new ApiError(400, "VALIDATION", "You can't chat with yourself about your own listing.", { productId: "That's your own listing." });
  let chat = (await db.query("SELECT * FROM chats WHERE product_id = $1 AND buyer_id = $2", [productId, req.user.id])).rows[0];
  if (!chat) {
    chat = (await db.query("INSERT INTO chats (product_id, buyer_id, seller_id) VALUES ($1,$2,$3) RETURNING *", [productId, req.user.id, row.seller_id])).rows[0];
  }
  const { rows: msgRows } = await db.query(
    'INSERT INTO chat_messages (chat_id, sender_id, text, "read") VALUES ($1,$2,$3,false) RETURNING *',
    [chat.id, req.user.id, message]
  );
  res.status(201).json({ chat: chatPublic(chat), message: messagePublic(msgRows[0]) });
});

async function chatOr404(chatId, userId) {
  if (!Number.isInteger(chatId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that chat.");
  const { rows } = await db.query("SELECT * FROM chats WHERE id = $1", [chatId]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that chat.");
  if (rows[0].buyer_id !== userId && rows[0].seller_id !== userId) throw new ApiError(403, "FORBIDDEN", "That chat isn't yours.");
  return rows[0];
}

router.get("/chat/:id", async (req, res) => {
  const chat = await chatOr404(Number(req.params.id), req.user.id);
  await db.query('UPDATE chat_messages SET "read" = true WHERE chat_id = $1 AND sender_id <> $2', [chat.id, req.user.id]);
  const { rows } = await db.query("SELECT * FROM chat_messages WHERE chat_id = $1 ORDER BY created_at, id", [chat.id]);
  res.json({ chat: chatPublic(chat), messages: rows.map(messagePublic) });
});

router.post("/chat/:id/messages", async (req, res) => {
  const chat = await chatOr404(Number(req.params.id), req.user.id);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const text = body.text === undefined || body.text === null ? "" : typeof body.text === "string" ? body.text.trim() : null;
  if (text === null) fields.text = "Message must be text.";
  else if (text.length > 1000) fields.text = "Message must be 1000 characters at most.";
  const imageUrl = body.imageUrl === undefined || body.imageUrl === null ? null : typeof body.imageUrl === "string" ? body.imageUrl.trim() : null;
  if (body.imageUrl !== undefined && body.imageUrl !== null && imageUrl === null) fields.imageUrl = "Image URL must be text.";
  else if (imageUrl && !imageUrl.startsWith("http") && !imageUrl.startsWith("/assets/")) {
    fields.imageUrl = "Image URL must start with http or /assets/.";
  }
  if (!text && !imageUrl) fields.text = "Send a message or an image.";
  validation(fields);
  const { rows } = await db.query(
    'INSERT INTO chat_messages (chat_id, sender_id, text, image_url, "read") VALUES ($1,$2,$3,$4,false) RETURNING *',
    [chat.id, req.user.id, text || "", imageUrl]
  );
  res.status(201).json({ message: messagePublic(rows[0]) });
});

/* ---------------------------------------------------------------------------
   Reviews
   --------------------------------------------------------------------------- */

router.post("/products/:id/reviews", async (req, res) => {
  const row = await productRowById(req.params.id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const rating = asInt(body.rating);
  if (!isIntIn(rating, 1, 5)) fields.rating = "Rating must be 1–5.";
  const text = textField(body, "text", "Review", { min: 1, max: 1000, fields });
  let photos = [];
  if (body.photos !== undefined && body.photos !== null) {
    if (!Array.isArray(body.photos) || body.photos.length > 5 || body.photos.some((p) => typeof p !== "string" || !(p.startsWith("http") || p.startsWith("/assets/")))) {
      fields.photos = "Photos must be up to 5 image URLs starting with http or /assets/.";
    } else photos = body.photos;
  }
  validation(fields);
  const { rows: bought } = await db.query(
    `SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE o.buyer_id = $1 AND o.status = 'delivered' AND oi.product_id = $2 LIMIT 1`,
    [req.user.id, req.params.id]
  );
  if (!bought[0]) throw new ApiError(403, "NOT_VERIFIED", "Only buyers with a delivered order for this piece can review it.");
  const { rows: existing } = await db.query("SELECT 1 FROM reviews WHERE product_id = $1 AND buyer_id = $2", [req.params.id, req.user.id]);
  if (existing[0]) throw new ApiError(409, "REVIEW_EXISTS", "You've already reviewed this piece.");
  const { rows } = await db.query(
    "INSERT INTO reviews (product_id, buyer_id, order_id, rating, text, photos, verified) VALUES ($1,$2,(SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.buyer_id = $2 AND o.status = 'delivered' AND oi.product_id = $1 ORDER BY o.id DESC LIMIT 1),$3,$4,$5,true) RETURNING *",
    [req.params.id, req.user.id, rating, text, JSON.stringify(photos)]
  );
  // Keep the product and seller aggregates in step with the new review.
  const agg = await db.query("SELECT coalesce(avg(rating),0)::float AS avg, count(*)::int AS n FROM reviews WHERE product_id = $1", [req.params.id]);
  await db.query("UPDATE products SET rating = $2, reviews = $3 WHERE id = $1", [req.params.id, Math.round(agg.rows[0].avg * 10) / 10, agg.rows[0].n]);
  if (row.seller_id) {
    const sagg = await db.query(
      "SELECT coalesce(avg(r.rating),0)::float AS avg, count(*)::int AS n FROM reviews r JOIN products p ON p.id = r.product_id WHERE p.seller_id = $1",
      [row.seller_id]
    );
    await db.query("UPDATE users SET seller_rating = $2, seller_reviews = $3 WHERE id = $1", [
      row.seller_id,
      Math.round(sagg.rows[0].avg * 10) / 10,
      sagg.rows[0].n,
    ]);
  }
  const r = rows[0];
  res.status(201).json({
    review: { id: r.id, buyerName: req.user.name, rating: r.rating, text: r.text, photos: r.photos || [], sellerReply: null, verified: true, createdAt: r.created_at },
  });
});

router.post("/reviews/:id/reply", async (req, res) => {
  const reviewId = Number(req.params.id);
  if (!Number.isInteger(reviewId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that review.");
  const { rows } = await db.query(
    "SELECT r.*, p.seller_id FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.id = $1",
    [reviewId]
  );
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that review.");
  if (rows[0].seller_id !== req.user.id) throw new ApiError(403, "FORBIDDEN", "Only the seller of that piece can reply.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const text = textField(body, "text", "Reply", { min: 1, max: 1000, fields });
  validation(fields);
  const { rows: updated } = await db.query("UPDATE reviews SET seller_reply = $2 WHERE id = $1 RETURNING *", [reviewId, text]);
  res.json({
    review: {
      id: updated[0].id,
      rating: updated[0].rating,
      text: updated[0].text,
      photos: updated[0].photos || [],
      sellerReply: updated[0].seller_reply,
      verified: Boolean(updated[0].verified),
      createdAt: updated[0].created_at,
    },
  });
});

/* ---------------------------------------------------------------------------
   Wallet + plans
   --------------------------------------------------------------------------- */

router.get("/wallet", async (req, res) => {
  const row = await getUserRow(req.user.id);
  const { rows } = await db.query("SELECT * FROM wallet_transactions WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100", [req.user.id]);
  res.json({
    balance: Number(row.wallet_balance || 0),
    transactions: rows.map((t) => ({ id: t.id, kind: t.kind, amount: Number(t.amount), description: t.description, createdAt: t.created_at })),
  });
});

router.post("/wallet/topup", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const amount = asInt(body.amount);
  if (!isIntIn(amount, 500, 500000)) fields.amount = "Top-up must be PKR 500–500,000.";
  const method = body.method;
  if (!["jazzcash", "easypaisa", "bank", "card"].includes(method)) fields.method = "Choose JazzCash, EasyPaisa, bank or card.";
  validation(fields);
  const client = await db.getPool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("UPDATE users SET wallet_balance = wallet_balance + $2 WHERE id = $1 RETURNING wallet_balance", [req.user.id, amount]);
    const { rows: tx } = await client.query("INSERT INTO wallet_transactions (user_id, kind, amount, description) VALUES ($1,'topup',$2,$3) RETURNING *", [
      req.user.id,
      amount,
      `Wallet top-up via ${method}`,
    ]);
    await client.query("COMMIT");
    res.status(201).json({
      balance: Number(rows[0].wallet_balance),
      transaction: { id: tx[0].id, kind: tx[0].kind, amount: Number(tx[0].amount), description: tx[0].description, createdAt: tx[0].created_at },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

router.get("/plans", async (req, res) => {
  const row = await getUserRow(req.user.id);
  const s = await getSettings();
  res.json({ plans: plansForDisplay(s.plans, s.launchFree), current: row.plan || "basic", launchFree: s.launchFree, launchFreeUntil: s.launchFreeUntil });
});

router.post("/plans/upgrade", async (req, res) => {
  const planId = (req.body || {}).plan;
  if (!["pro", "premium"].includes(planId)) {
    throw new ApiError(400, "VALIDATION", "Choose the Pro or Premium plan.", { plan: "Choose pro or premium." });
  }
  const settings0 = await getSettings();
  const plan = plansWithOverrides(settings0.plans).find((p) => p.id === planId) || planById(planId);
  const price = settings0.launchFree ? 0 : plan.price;
  const row = await getUserRow(req.user.id);
  if ((row.plan || "basic") === planId) throw new ApiError(400, "VALIDATION", `You're already on the ${plan.name} plan.`, { plan: "Already on this plan." });
  if (price > 0 && Number(row.wallet_balance || 0) < price) {
    throw new ApiError(403, "WALLET_LOW", `The ${plan.name} plan costs PKR ${price.toLocaleString("en-PK")} per month. Top up your wallet first.`);
  }
  const client = await db.getPool().connect();
  try {
    await client.query("BEGIN");
    if (settings0.launchFree) {
      // Launch window: subscriptions are free but still tracked. The plan lasts until fees begin.
      await client.query(
        "UPDATE users SET plan = $2, plan_status = 'active', plan_started_at = now(), plan_expires_at = ($3::date + interval '1 day') WHERE id = $1",
        [req.user.id, planId, settings0.launchFreeUntil]
      );
    } else {
      await client.query("UPDATE users SET plan = $2, wallet_balance = wallet_balance - $3 WHERE id = $1", [req.user.id, planId, price]);
      await client.query("INSERT INTO wallet_transactions (user_id, kind, amount, description) VALUES ($1,'plan',$2,$3)", [
        req.user.id,
        -price,
        `${plan.name} plan subscription`,
      ]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const fresh = await getUserRow(req.user.id);
  const settings = await getSettings();
  res.json({ plan: planId, usage: await sellerUsage(fresh, settings) });
});

/* ---------------------------------------------------------------------------
   Disputes (buyer)
   --------------------------------------------------------------------------- */

router.post("/disputes", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const orderId = asInt(body.orderId);
  if (!Number.isInteger(orderId)) fields.orderId = "An order id is required.";
  const reason = textField(body, "reason", "Reason", { min: 3, max: 1000, fields });
  validation(fields);
  const { rows } = await db.query("SELECT * FROM orders WHERE id = $1", [orderId]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  if (rows[0].buyer_id !== req.user.id) throw new ApiError(403, "FORBIDDEN", "Only the buyer of that order can open a dispute.");
  const { rows: open } = await db.query("SELECT 1 FROM disputes WHERE order_id = $1 AND status = 'open' LIMIT 1", [orderId]);
  if (open[0]) throw new ApiError(409, "DISPUTE_EXISTS", "There's already an open dispute for this order.");
  const { rows: created } = await db.query(
    "INSERT INTO disputes (order_id, buyer_id, seller_id, reason, status) VALUES ($1,$2,$3,$4,'open') RETURNING *",
    [orderId, req.user.id, rows[0].seller_id, reason]
  );
  const d = created[0];
  res.status(201).json({ dispute: { id: d.id, orderId: d.order_id, buyerId: d.buyer_id, sellerId: d.seller_id, reason: d.reason, status: d.status, resolution: d.resolution || null } });
});

/* ---------------------------------------------------------------------------
   Admin (role 'admin' only)
   --------------------------------------------------------------------------- */
router.use("/admin", requireAdmin);

router.get("/admin/users", async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const params = []; const where = ['1=1'];
  if (q) { params.push(`%${q}%`); where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length} OR store_name ILIKE $${params.length})`); }
  if (role === 'seller') where.push("is_seller = true");
  if (role === 'buyer') where.push("is_seller = false AND role <> 'admin'");
  const { rows } = await db.query(`SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 300`, params);
  res.json({ users: rows.map(userPublic) });
});

router.get("/admin/sellers/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(404,'NOT_FOUND','Seller not found.');
  const { rows } = await db.query("SELECT * FROM users WHERE id=$1 AND is_seller=true", [id]);
  if (!rows[0]) throw new ApiError(404,'NOT_FOUND','Seller not found.');
  const row = rows[0];
  // CNIC/residential address are protected through access control and never shown publicly.
  // Masked by default; the full CNIC is only returned on an explicit, audited reveal.
  const { maskCnic } = require('../users');
  const reveal = req.query.reveal === '1';
  if (reveal && row.cnic) {
    await logAudit(db, { actorId: req.user.id, actorRole: 'admin', action: 'seller_cnic_revealed', entityType: 'user', entityId: id, details: {} });
  }
  res.json({
    seller: {
      ...userPublic(row),
      cnicMasked: maskCnic(row.cnic),
      cnic: reveal ? (row.cnic || null) : null,
      residentialAddress: row.residential_address || null,
      sellerVerificationNote: row.seller_verification_note || null,
      suspendedAt: row.suspended_at || null,
      suspensionReason: row.suspension_reason || null,
    },
  });
});

router.patch("/admin/sellers/:id/verification", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(404,'NOT_FOUND','Seller not found.');
  const body = req.body || {};
  const status = body.status;
  if (!['pending','verified','rejected'].includes(status)) throw new ApiError(400,'VALIDATION','Status must be pending, verified, or rejected.', { status: 'Choose pending, verified, or rejected.' });
  const note = typeof body.note === 'string' ? body.note.trim().slice(0,500) : null;
  const { rows } = await db.query("SELECT * FROM users WHERE id=$1 AND is_seller=true", [id]);
  if (!rows[0]) throw new ApiError(404,'NOT_FOUND','Seller not found.');
  const before = rows[0];
  const { rows: updated } = await db.query(
    `UPDATE users SET seller_verification_status=$2, seller_verification_note=$3, verified_seller=($2='verified'),
      seller_verified_at=CASE WHEN $2='verified' THEN now() ELSE NULL END, seller_verified_by=CASE WHEN $2='verified' THEN $4 ELSE NULL END
     WHERE id=$1 RETURNING *`,
    [id, status, note, req.user.id]
  );
  await logAudit(db, { actorId: req.user.id, actorRole: 'admin', action: 'seller_verification_changed', entityType: 'user', entityId: id, details: { from: before.seller_verification_status, to: status, note } });
  res.json({ seller: publicUser(updated[0]) });
});

router.patch("/admin/users/:id/suspend", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(404,'NOT_FOUND','User not found.');
  const { rows } = await db.query("SELECT * FROM users WHERE id=$1", [id]);
  if (!rows[0]) throw new ApiError(404,'NOT_FOUND','User not found.');
  const before = rows[0];
  if (before.role === 'admin') throw new ApiError(403, 'FORBIDDEN', 'Admin accounts cannot be suspended here.');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const suspend = body.suspended !== false; // default: suspend
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : null;
  const { rows: updated } = await db.query(
    `UPDATE users SET suspended_at = CASE WHEN $2 THEN now() ELSE NULL END,
       suspension_reason = CASE WHEN $2 THEN $3 ELSE NULL END WHERE id = $1 RETURNING *`,
    [id, suspend, reason]
  );
  await logAudit(db, {
    actorId: req.user.id, actorRole: 'admin', action: suspend ? 'user_suspended' : 'user_reinstated',
    entityType: 'user', entityId: id, details: { reason },
  });
  res.json({ user: userPublic(updated[0]) });
});

router.get("/admin/listings", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const where = ["1=1"];
  const params = [];
  if (status) {
    if (!["pending", "live", "rejected"].includes(status)) throw new ApiError(400, "VALIDATION", "Unknown moderation status.", { status: "Use pending, live or rejected." });
    params.push(status);
    where.push(`p.moderation = $${params.length}`);
  }
  const { rows } = await db.query(
    `SELECT ${products.COLUMNS}, ${PRODUCT_EXTRA} FROM products p LEFT JOIN users s ON s.id = p.seller_id
      WHERE ${where.join(" AND ")} ORDER BY p.added DESC, p.id`,
    params
  );
  res.json({ products: rows.map(toMarketProduct) });
});

router.patch("/admin/listings/:id/moderate", async (req, res) => {
  const row = await productRowById(req.params.id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "We couldn't find that listing.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const status = body.status;
  if (!["live", "rejected"].includes(status)) {
    throw new ApiError(400, "VALIDATION", "Status must be 'live' or 'rejected'.", { status: "Choose live or rejected." });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : null;
  await db.query("UPDATE products SET moderation = $2, promoted = CASE WHEN $2 = 'rejected' THEN false ELSE promoted END WHERE id = $1", [req.params.id, status]);
  await logAudit(db, { actorId: req.user.id, actorRole: 'admin', action: status === 'live' ? 'listing_approved' : 'listing_rejected', entityType: 'product', entityId: req.params.id, details: { from: row.moderation || null, to: status, reason } });
  res.json({ product: toMarketProduct(await productRowById(req.params.id)), reason });
});

router.get("/admin/orders", async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const buyer = typeof req.query.buyer === 'string' ? req.query.buyer.trim() : '';
  const seller = typeof req.query.seller === 'string' ? req.query.seller.trim() : '';
  const product = typeof req.query.product === 'string' ? req.query.product.trim() : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(req.query.pageSize, 10) || 50));

  const where = ["1=1"]; const params = [];
  const add = (sql, val) => { params.push(val); where.push(sql.replaceAll('$n', `$${params.length}`)); };
  if (q) { params.push(`%${q}%`, q); where.push(`(o.number ILIKE $${params.length-1} OR CAST(o.id AS TEXT) = $${params.length} OR bu.name ILIKE $${params.length-1} OR bu.email ILIKE $${params.length-1} OR su.store_name ILIKE $${params.length-1})`); }
  if (status) add('o.status = $n', status);
  if (buyer) add("(bu.name ILIKE $n OR bu.email ILIKE $n)", `%${buyer}%`);
  if (seller) add("(su.store_name ILIKE $n OR su.name ILIKE $n OR su.email ILIKE $n)", `%${seller}%`);
  if (dateFrom) add('o.created_at >= $n::timestamptz', dateFrom);
  if (dateTo) add("o.created_at <= ($n::date + interval '1 day')", dateTo);
  if (product) {
    params.push(`%${product}%`);
    where.push(`EXISTS (SELECT 1 FROM order_items oi2 JOIN products p2 ON p2.id = oi2.product_id WHERE oi2.order_id = o.id AND (p2.name ILIKE $${params.length} OR p2.id ILIKE $${params.length}))`);
  }

  const from = `FROM orders o
      LEFT JOIN users bu ON bu.id = o.buyer_id
      LEFT JOIN users su ON su.id = o.seller_id
     WHERE ${where.join(' AND ')}`;

  const total = (await db.query(`SELECT count(DISTINCT o.id)::int AS n ${from}`, params)).rows[0].n;

  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT o.id, o.number, o.buyer_id, o.seller_id, o.status, o.payment_method, o.payment_status,
            o.total, o.commission, o.net_payout, o.created_at, o.updated_at,
            bu.name AS buyer_name, bu.email AS buyer_email,
            su.store_name AS seller_store_name, su.name AS seller_name,
            (SELECT coalesce(sum(oi.qty), 0)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
       ${from}
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  const orders = rows.map((row) => ({
    ...orderPublic(row),
    buyerName: row.buyer_name || null,
    buyerEmail: row.buyer_email || null,
    sellerStoreName: row.seller_store_name || row.seller_name || null,
    itemCount: row.item_count || 0,
  }));
  res.json({ orders, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
});

router.get("/admin/orders/:id", async (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const { rows } = await db.query(
    `SELECT o.*, bu.name AS buyer_name, bu.email AS buyer_email, su.store_name AS seller_store_name, su.name AS seller_name
       FROM orders o LEFT JOIN users bu ON bu.id = o.buyer_id LEFT JOIN users su ON su.id = o.seller_id WHERE o.id=$1`, [orderId]
  );
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const row = rows[0];
  const order = await orderWithItems(row, { includeHistory: true });
  res.json({ order: { ...order, buyerName: row.buyer_name||null, buyerEmail: row.buyer_email||null, sellerStoreName: row.seller_store_name||row.seller_name||null } });
});

router.patch("/admin/orders/:id/status", async (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const { rows } = await db.query("SELECT * FROM orders WHERE id=$1", [orderId]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that order.");
  const order = rows[0];
  const status = (req.body||{}).status;
  const note = typeof (req.body||{}).note === 'string' ? (req.body.note.trim().slice(0,300)||null) : null;
  if (!ORDER_STATUSES.includes(status)) throw new ApiError(400, "VALIDATION", "Unknown order status.", { status: "Choose a valid order status." });
  if (status === order.status) return res.json({ order: await orderWithItems(order, { includeHistory: true }) });
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const { rows: updated } = await client.query("UPDATE orders SET status=$2, updated_at=now(), cancelled_at=CASE WHEN $2='cancelled' THEN now() ELSE cancelled_at END, cancelled_by=CASE WHEN $2='cancelled' THEN $3 ELSE cancelled_by END, cancel_reason=CASE WHEN $2='cancelled' THEN $4 ELSE cancel_reason END WHERE id=$1 RETURNING *", [orderId, status, req.user.id, note]);
    await recordOrderStatus(client, { orderId, oldStatus: order.status, newStatus: status, actorId: req.user.id, actorRole: 'admin', note });
    await logAudit(client, { actorId: req.user.id, actorRole: 'admin', action: 'order_status_changed_admin', entityType: 'order', entityId: orderId, details: { from: order.status, to: status, note } });
    await client.query('COMMIT');
    res.json({ order: await orderWithItems(updated[0], { includeHistory: true }) });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
});

router.get("/admin/disputes", async (req, res) => {
  const { rows } = await db.query(
    `SELECT d.*, o.number AS order_number, bu.name AS buyer_name, su.store_name AS seller_store_name
       FROM disputes d LEFT JOIN orders o ON o.id = d.order_id
       LEFT JOIN users bu ON bu.id = d.buyer_id LEFT JOIN users su ON su.id = d.seller_id
      ORDER BY d.id DESC`
  );
  res.json({
    disputes: rows.map((d) => ({
      id: d.id,
      orderId: d.order_id,
      orderNumber: d.order_number || null,
      buyerId: d.buyer_id,
      buyerName: d.buyer_name || null,
      sellerId: d.seller_id,
      sellerStoreName: d.seller_store_name || null,
      reason: d.reason,
      status: d.status,
      resolution: d.resolution || null,
    })),
  });
});

router.post("/admin/disputes/:id/resolve", async (req, res) => {
  const disputeId = Number(req.params.id);
  if (!Number.isInteger(disputeId)) throw new ApiError(404, "NOT_FOUND", "We couldn't find that dispute.");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const action = body.action;
  if (!["refund", "release", "partial", "message"].includes(action)) {
    throw new ApiError(400, "VALIDATION", "Action must be refund, release, partial or message.", { action: "Choose refund, release, partial or message." });
  }
  const resolution = typeof body.resolution === "string" && body.resolution.trim() ? body.resolution.trim().slice(0, 1000) : action;
  const { rows } = await db.query("UPDATE disputes SET status = 'resolved', resolution = $2 WHERE id = $1 RETURNING *", [disputeId, resolution]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that dispute.");
  const d = rows[0];
  await logAudit(db, { actorId: req.user.id, actorRole: 'admin', action: 'dispute_resolved', entityType: 'dispute', entityId: disputeId, details: { action, resolution, orderId: d.order_id } });
  res.json({ dispute: { id: d.id, orderId: d.order_id, buyerId: d.buyer_id, sellerId: d.seller_id, reason: d.reason, status: d.status, resolution: d.resolution, action } });
});

router.get("/admin/settings", async (req, res) => {
  res.json({ settings: await getSettings() });
});

router.put("/admin/settings", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const fields = {};
  const map = {
    commissionRate: "commission_rate",
    freeSales: "free_sales",
    freeListings: "free_listings",
    freeConversions: "free_conversions",
    conversionPrice: "conversion_price",
    boostedPrice: "boosted_price",
    featuredPrice: "featured_price",
  };
  const updates = {};
  for (const [bodyKey, dbKey] of Object.entries(map)) {
    if (body[bodyKey] === undefined) continue;
    const value = Number(body[bodyKey]);
    if (!Number.isFinite(value) || value < 0) fields[bodyKey] = "Must be a number of 0 or more.";
    else if (dbKey === "commission_rate" && value > 1) fields[bodyKey] = "Commission rate must be 0–1.";
    else updates[dbKey] = String(value);
  }
  if (body.launchFreeUntil !== undefined) {
    const v = String(body.launchFreeUntil || "").trim().slice(0, 10);
    if (!v) {
      updates.launch_free_until = defaultLaunchFreeUntil();
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
      fields.launchFreeUntil = "Use a date in YYYY-MM-DD format.";
    } else {
      updates.launch_free_until = v;
    }
  }
  validation(fields);
  if (body.plans && typeof body.plans === "object" && !Array.isArray(body.plans)) {
    updates.plans = JSON.stringify(body.plans);
  }
  for (const [key, value] of Object.entries(updates)) {
    await db.query(
      "INSERT INTO platform_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      [key, value]
    );
  }
  if (Object.keys(updates).length) {
    await logAudit(db, { actorId: req.user.id, actorRole: 'admin', action: 'settings_changed', entityType: 'platform_settings', entityId: null, details: { keys: Object.keys(updates) } });
  }
  res.json({ settings: await getSettings() });
});

router.get("/admin/audit-logs", async (req, res) => {
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
  const params=[]; const where=['1=1'];
  if (action) { params.push(action); where.push(`action = $${params.length}`); }
  if (entityType) { params.push(entityType); where.push(`entity_type = $${params.length}`); }
  const { rows } = await db.query(
    `SELECT a.*, u.name AS actor_name, u.email AS actor_email FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
     WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT 300`, params
  );
  res.json({ logs: rows.map(r=>({ id:r.id, actorId:r.actor_id, actorName:r.actor_name||null, actorEmail:r.actor_email||null, actorRole:r.actor_role, action:r.action, entityType:r.entity_type, entityId:r.entity_id, details:r.details||{}, createdAt:r.created_at })) });
});

router.patch("/admin/users/:id/plan", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(404,'NOT_FOUND','User not found.');
  const body=req.body||{};
  const plan = body.plan;
  if (!['basic','pro','premium'].includes(plan)) throw new ApiError(400,'VALIDATION','Plan must be basic, pro, or premium.', {plan:'Choose a valid plan.'});
  const { rows } = await db.query("SELECT * FROM users WHERE id=$1", [id]);
  if (!rows[0]) throw new ApiError(404,'NOT_FOUND','User not found.');
  const before = rows[0];
  const status = ['active','expired','cancelled'].includes(body.status) ? body.status : 'active';
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : (plan === 'basic' ? null : new Date(Date.now() + 30*24*60*60*1000));
  const { rows: updated } = await db.query("UPDATE users SET plan=$2, plan_status=$3, plan_started_at=CASE WHEN $2='basic' THEN plan_started_at ELSE now() END, plan_expires_at=$4 WHERE id=$1 RETURNING *", [id, plan, status, expiresAt]);
  await logAudit(db, { actorId:req.user.id, actorRole:'admin', action:'subscription_changed', entityType:'user', entityId:id, details:{ from: before.plan, to: plan, status, expiresAt } });
  res.json({ user: publicUser(updated[0]) });
});

router.post("/admin/users/:id/conversion-credits", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(404,'NOT_FOUND','User not found.');
  const delta = Number((req.body||{}).delta);
  if (!Number.isInteger(delta) || delta < -1000 || delta > 1000) throw new ApiError(400,'VALIDATION','Delta must be an integer.', {delta:'Use an integer.'});
  const reason = typeof (req.body||{}).reason === 'string' ? (req.body.reason||'').trim().slice(0,300) : null;
  const { rows } = await db.query("SELECT * FROM users WHERE id=$1", [id]);
  if (!rows[0]) throw new ApiError(404,'NOT_FOUND','User not found.');
  const before = rows[0];
  const { rows: updated } = await db.query("UPDATE users SET purchased_conversions = GREATEST(0, COALESCE(purchased_conversions,0) + $2) WHERE id=$1 RETURNING *", [id, delta]);
  await logAudit(db, { actorId:req.user.id, actorRole:'admin', action:'conversion_credits_adjusted', entityType:'user', entityId:id, details:{ delta, reason, before: before.purchased_conversions||0, after: updated[0].purchased_conversions||0 } });
  res.json({ user: publicUser(updated[0]) });
});

/* ---------------------------------------------------------------------------
   Admin reporting: shared date-range resolution + aggregate builder.
   Both the Owner overview and the Reports tab read from buildReports().
   --------------------------------------------------------------------------- */

function resolveRange(query) {
  const key = ["today", "7d", "30d", "90d", "month", "all"].includes(query.range) ? query.range : "30d";
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1); // exclusive: start of tomorrow
  let start;
  if (key === "today") { start = new Date(end); start.setDate(start.getDate() - 1); }
  else if (key === "7d") { start = new Date(end); start.setDate(start.getDate() - 7); }
  else if (key === "30d") { start = new Date(end); start.setDate(start.getDate() - 30); }
  else if (key === "90d") { start = new Date(end); start.setDate(start.getDate() - 90); }
  else if (key === "month") { start = new Date(now.getFullYear(), now.getMonth(), 1); }
  else { start = new Date(2000, 0, 1); }

  let prevFrom = null;
  let prevTo = null;
  if (key !== "all") {
    const span = end.getTime() - start.getTime();
    prevTo = start;
    prevFrom = new Date(start.getTime() - span);
  }
  const spanDays = (end.getTime() - start.getTime()) / 86400000;
  const granularity = key === "today" ? "hour" : spanDays <= 120 ? "day" : spanDays <= 730 ? "week" : "month";
  const labels = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", month: "This month", all: "All time" };
  return { key, label: labels[key], from: start, to: end, prevFrom, prevTo, granularity };
}

const deltaPct = (current, previous) =>
  previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : current > 0 ? 100 : 0;

async function buildReports(range) {
  const { from, to, prevFrom, prevTo, granularity } = range;
  const totalsSql = `SELECT coalesce(sum(total),0)::float AS sales, coalesce(sum(commission),0)::float AS commission,
      coalesce(sum(net_payout),0)::float AS payout, count(*)::int AS orders
     FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'`;

  const [
    totalsRes, cancelledRes, prevRes,
    usersRes, sellersRes, buyersRes, liveRes, pendingListRes, pendingSellerRes,
    openDispRes, resolvedDispRes, lowStockRes, stuckRes,
    trendRes, byCatRes, topRes, payoutsRes, statusRes,
  ] = await Promise.all([
    db.query(totalsSql, [from, to]),
    db.query("SELECT count(*)::int AS n FROM orders WHERE created_at >= $1 AND created_at < $2 AND status = 'cancelled'", [from, to]),
    prevFrom ? db.query(totalsSql, [prevFrom, prevTo]) : Promise.resolve({ rows: [{ sales: 0, commission: 0, payout: 0, orders: 0 }] }),
    db.query("SELECT count(*)::int AS n FROM users WHERE role <> 'admin'"),
    db.query("SELECT count(*)::int AS n FROM users WHERE is_seller = true"),
    db.query("SELECT count(*)::int AS n FROM users WHERE is_seller = false AND role <> 'admin'"),
    db.query("SELECT count(*)::int AS n FROM products WHERE moderation = 'live'"),
    db.query("SELECT count(*)::int AS n FROM products WHERE moderation = 'pending'"),
    db.query("SELECT count(*)::int AS n FROM users WHERE is_seller = true AND seller_verification_status = 'pending'"),
    db.query("SELECT count(*)::int AS n FROM disputes WHERE status = 'open'"),
    db.query("SELECT count(*)::int AS n FROM disputes WHERE status = 'resolved'"),
    db.query("SELECT id, name, stock_qty FROM products WHERE moderation <> 'rejected' AND stock_qty <= 5 ORDER BY stock_qty ASC, name ASC LIMIT 8"),
    db.query("SELECT id, number, status, created_at FROM orders WHERE status IN ('placed','confirmed') AND created_at < now() - interval '48 hours' ORDER BY created_at ASC LIMIT 8"),
    db.query(
      `SELECT date_trunc($3::text, created_at) AS bucket, coalesce(sum(total),0)::float AS sales,
          coalesce(sum(commission),0)::float AS commission, count(*)::int AS orders
         FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'cancelled'
        GROUP BY 1 ORDER BY 1`, [from, to, granularity]),
    db.query(
      `SELECT coalesce(c.label, p.category_id) AS category, count(*)::int AS items, coalesce(sum(oi.price * oi.qty),0)::float AS sales
         FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
         LEFT JOIN categories c ON c.id = p.category_id
        WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'cancelled'
        GROUP BY 1 ORDER BY sales DESC`, [from, to]),
    db.query(
      `SELECT u.id, u.store_name, u.name, coalesce(sum(o.total),0)::float AS sales,
          coalesce(sum(o.commission),0)::float AS commission, coalesce(sum(o.net_payout),0)::float AS payout, count(*)::int AS orders
         FROM orders o JOIN users u ON u.id = o.seller_id
        WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'cancelled'
        GROUP BY u.id, u.store_name, u.name ORDER BY sales DESC LIMIT 8`, [from, to]),
    db.query(
      `SELECT u.id, u.store_name, u.name, u.seller_rating, u.seller_reviews,
          coalesce(sum(o.total),0)::float AS sales, coalesce(sum(o.commission),0)::float AS commission,
          coalesce(sum(o.net_payout),0)::float AS payout, count(*)::int AS orders
         FROM orders o JOIN users u ON u.id = o.seller_id
        WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'cancelled'
        GROUP BY u.id, u.store_name, u.name, u.seller_rating, u.seller_reviews ORDER BY payout DESC LIMIT 200`, [from, to]),
    db.query("SELECT status, count(*)::int AS n FROM orders WHERE created_at >= $1 AND created_at < $2 GROUP BY status ORDER BY n DESC", [from, to]),
  ]);

  const t = totalsRes.rows[0];
  const prev = prevRes.rows[0];
  const pendingListings = pendingListRes.rows[0].n;
  const pendingSellerVerifications = pendingSellerRes.rows[0].n;

  return {
    range: { key: range.key, label: range.label, from: from.toISOString(), to: to.toISOString(), granularity },
    salesTotal: t.sales,
    commissionTotal: t.commission,
    netPayoutTotal: t.payout,
    ordersCount: t.orders,
    cancelledCount: cancelledRes.rows[0].n,
    takeRate: t.sales > 0 ? Math.round((t.commission / t.sales) * 1000) / 10 : 0,
    prev: { salesTotal: prev.sales, commissionTotal: prev.commission, ordersCount: prev.orders },
    deltas: {
      sales: deltaPct(t.sales, prev.sales),
      commission: deltaPct(t.commission, prev.commission),
      orders: deltaPct(t.orders, prev.orders),
    },
    usersCount: usersRes.rows[0].n,
    sellersCount: sellersRes.rows[0].n,
    buyersCount: buyersRes.rows[0].n,
    liveListings: liveRes.rows[0].n,
    pendingListings,
    pendingSellerVerifications,
    pendingApprovals: pendingListings + pendingSellerVerifications,
    openDisputes: openDispRes.rows[0].n,
    resolvedDisputes: resolvedDispRes.rows[0].n,
    lowStock: lowStockRes.rows.map((r) => ({ id: r.id, name: r.name, stock: r.stock_qty })),
    stuckOrders: stuckRes.rows.map((r) => ({ id: r.id, number: r.number, status: r.status, createdAt: r.created_at })),
    trend: trendRes.rows.map((r) => ({ date: r.bucket, sales: r.sales, commission: r.commission, orders: r.orders })),
    byCategory: byCatRes.rows.map((r) => ({ category: r.category, items: r.items, sales: r.sales })),
    topSellers: topRes.rows.map((r) => ({ id: r.id, storeName: r.store_name, name: r.name, sales: r.sales, commission: r.commission, payout: r.payout, orders: r.orders })),
    payouts: payoutsRes.rows.map((r) => ({ id: r.id, storeName: r.store_name, name: r.name, rating: r.seller_rating != null ? Number(r.seller_rating) : 0, reviews: r.seller_reviews || 0, sales: r.sales, commission: r.commission, payout: r.payout, orders: r.orders })),
    orderStatusBreakdown: statusRes.rows.map((r) => ({ status: r.status, count: r.n })),
  };
}

router.get("/admin/reports", async (req, res) => {
  res.json(await buildReports(resolveRange(req.query)));
});

router.get("/admin/overview", async (req, res) => {
  const range = resolveRange(req.query);
  const reports = await buildReports(range);
  const { rows } = await db.query(
    `SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC, a.id DESC LIMIT 10`
  );
  res.json({
    reports,
    attention: {
      pendingSellerVerifications: reports.pendingSellerVerifications,
      pendingListings: reports.pendingListings,
      openDisputes: reports.openDisputes,
      stuckOrders: reports.stuckOrders.length,
      lowStock: reports.lowStock.length,
    },
    activity: rows.map((r) => ({
      id: r.id, actorName: r.actor_name || null, actorRole: r.actor_role,
      action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details || {}, createdAt: r.created_at,
    })),
  });
});

router.get("/admin/delivery-partners", (req, res) => {
  res.json({
    partners: [
      { name: "TCS", status: "coming_soon" },
      { name: "Leopards Courier", status: "coming_soon" },
      { name: "Local Lahore Movers", status: "coming_soon" },
    ],
  });
});

module.exports = router;
