/* Owner-only catalogue management: products, categories, rooms, uploads and 3D jobs.
   Mounted behind requireAdmin. Every query is parameterised and every input is validated here, not trusted from the form. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Router } = require("express");
const db = require("../db");
const config = require("../config");
const products = require("../products");
const model3d = require("../model3d");
const { searchText } = require("../seed");
const { readSingleFile } = require("../multipart");
const { ApiError } = require("../http");

const router = Router();
const ROOT = path.join(__dirname, "..", "..");
const UPLOADS_DIR = path.join(ROOT, "assets", "uploads");
const MODELS_DIR = path.join(ROOT, "assets", "models");

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_PATH = /^assets\/(?:images|uploads)\/[A-Za-z0-9][A-Za-z0-9_\-/.]*\.(?:jpe?g|png|webp)$/i;
const MODEL_PATH = /^assets\/models\/[A-Za-z0-9][A-Za-z0-9_.-]*\.glb$/;
const FINISH_KEYS = ["oatmeal", "taupe", "olive", "natural"];
const ORBIT = /^-?\d+(?:\.\d+)?deg -?\d+(?:\.\d+)?deg (?:auto|\d+(?:\.\d+)?%?)$/;

/* ---------------------------------------------------------------------------
   Validation helpers: each collects per-field messages, then throws once.
   --------------------------------------------------------------------------- */

function validation(fields) {
  if (Object.keys(fields).length) throw new ApiError(400, "VALIDATION", "Please check the highlighted fields.", fields);
}

function text(body, name, label, { min = 1, max, fields, optional = false }) {
  const raw = body[name];
  const value = raw === undefined || raw === null ? "" : typeof raw === "string" ? raw.trim().replace(/[ \t]+/g, " ") : null;
  if (value === null) fields[name] = `${label} must be text.`;
  else if (!value && optional) return "";
  else if (value.length < min || value.length > max) fields[name] = min <= 1 ? `${label} is required (up to ${max} characters).` : `${label} must be ${min}–${max} characters.`;
  return value;
}

function integer(body, name, label, { min, max, fields }) {
  const value = typeof body[name] === "string" && body[name].trim() !== "" ? Number(body[name]) : body[name];
  if (!Number.isInteger(value) || value < min || value > max) {
    fields[name] = `${label} must be a whole number between ${min} and ${max}.`;
    return null;
  }
  return value;
}

function imagePath(body, name, label, fields, { optional = false } = {}) {
  const value = typeof body[name] === "string" ? body[name].trim() : "";
  if (!value) {
    if (!optional) fields[name] = `${label} is required.`;
    return "";
  }
  if (!IMAGE_PATH.test(value) || value.includes("..")) fields[name] = `${label} must be an uploaded image or an existing catalogue image.`;
  else if (!fs.existsSync(path.join(ROOT, value))) fields[name] = `${label} file was not found on the server.`;
  return value;
}

function parseModel(raw, fields) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    fields.model = "Model settings are invalid.";
    return null;
  }
  const model = {};
  if (typeof raw.src !== "string" || !MODEL_PATH.test(raw.src) || !fs.existsSync(path.join(ROOT, raw.src))) {
    fields.model = "Model file must be an uploaded .glb that exists on the server.";
    return null;
  }
  model.src = raw.src;
  if (raw.ar !== undefined) model.ar = Boolean(raw.ar);
  if (raw.approximate !== undefined) model.approximate = Boolean(raw.approximate);
  if (raw.placement !== undefined) {
    if (!["floor", "wall"].includes(raw.placement)) fields.model = "Placement must be floor or wall.";
    else model.placement = raw.placement;
  }
  if (raw.source !== undefined) {
    if (!["manual", "generated"].includes(raw.source)) fields.model = "Unknown model source.";
    else model.source = raw.source;
  }
  for (const key of ["uploadedAt", "generatedAt"]) {
    if (raw[key] === undefined || raw[key] === "") continue;
    if (typeof raw[key] !== "string" || Number.isNaN(Date.parse(raw[key]))) fields.model = "Model dates are invalid.";
    else model[key] = new Date(raw[key]).toISOString();
  }
  if (typeof raw.provider === "string" && /^[a-z0-9_-]{1,40}$/.test(raw.provider)) model.provider = raw.provider;
  if (Number.isInteger(raw.jobId)) model.jobId = raw.jobId;
  if (model.source === "manual" && !model.uploadedAt) model.uploadedAt = new Date().toISOString();
  if (raw.credit !== undefined && raw.credit !== "") {
    if (typeof raw.credit !== "string" || raw.credit.length > 160) fields.model = "Credit must be text up to 160 characters.";
    else model.credit = raw.credit.trim();
  }
  if (raw.cameraOrbit !== undefined && raw.cameraOrbit !== "") {
    if (typeof raw.cameraOrbit !== "string" || !ORBIT.test(raw.cameraOrbit)) fields.model = "Camera orbit looks like “-35deg 76deg auto”.";
    else model.cameraOrbit = raw.cameraOrbit;
  }
  return model;
}

async function lookups() {
  const [rooms, categories] = await Promise.all([db.query("SELECT id, label, image FROM rooms"), db.query("SELECT id, label FROM categories")]);
  return { rooms: new Map(rooms.rows.map((r) => [r.id, r])), categories: new Map(categories.rows.map((c) => [c.id, c])) };
}

/** Validate a product body against the real schema. `id` is fixed on update and derived from the name on create. */
async function parseProduct(body, id) {
  const b = body && typeof body === "object" ? body : {};
  const fields = {};
  const { rooms, categories } = await lookups();

  const name = text(b, "name", "Name", { min: 2, max: 80, fields });
  const shortName = text(b, "shortName", "Short name", { max: 40, fields, optional: true }) || name.split(" ")[0] || "";
  const type = text(b, "type", "Type", { max: 40, fields });
  const finish = text(b, "finish", "Finish", { max: 80, fields });
  const description = text(b, "description", "Description", { min: 10, max: 1000, fields });
  const dimensions = text(b, "dimensions", "Dimensions", { max: 80, fields });
  const materials = text(b, "materials", "Materials", { max: 80, fields });
  const price = integer(b, "price", "Price", { min: 1, max: 1000000, fields });
  const stockQty = integer(b, "stockQty", "Stock", { min: 0, max: 100000, fields });

  const room = rooms.get(b.room);
  if (!room) fields.room = "Choose a room.";
  const category = categories.get(b.category);
  if (!category) fields.category = "Choose a category.";

  const image = imagePath(b, "image", "Photo", fields);
  const roomImage = imagePath(b, "roomImage", "Room photo", fields, { optional: true }) || (room ? room.image : "");

  let finishes = Array.isArray(b.finishes) ? [...new Set(b.finishes)] : [];
  if (!finishes.length || finishes.some((key) => !FINISH_KEYS.includes(key))) {
    fields.finishes = "Pick at least one finish swatch.";
    finishes = [];
  }

  let specs = [];
  if (b.specs !== undefined) {
    const ok = Array.isArray(b.specs) && b.specs.length <= 12 && b.specs.every((row) => Array.isArray(row) && row.length === 2 && row.every((cell) => typeof cell === "string" && cell.trim() && cell.length <= 120));
    if (!ok) fields.specs = "Specs are “Label: value” lines (up to 12, each part up to 120 characters).";
    else specs = b.specs.map(([label, value]) => [label.trim(), value.trim()]);
  }

  let keywords = [];
  if (b.keywords !== undefined) {
    const ok = Array.isArray(b.keywords) && b.keywords.length <= 15 && b.keywords.every((word) => typeof word === "string" && word.trim() && word.length <= 30);
    if (!ok) fields.keywords = "Keywords are up to 15 short words or phrases.";
    else keywords = [...new Set(b.keywords.map((word) => word.trim().toLowerCase()))];
  }

  // Rating, review count and date added are optional; new products start at 0 / 0 / today.
  let rating = 0;
  if (b.rating !== undefined && b.rating !== "" && b.rating !== null) {
    rating = Number(b.rating);
    if (!(rating >= 0 && rating <= 5)) fields.rating = "Rating must be between 0 and 5.";
    rating = Math.round(rating * 10) / 10;
  }
  const reviews = b.reviews === undefined || b.reviews === "" || b.reviews === null ? 0 : integer(b, "reviews", "Reviews", { min: 0, max: 1000000, fields });
  let added = new Date().toISOString().slice(0, 10);
  if (b.added !== undefined && b.added !== "" && b.added !== null) {
    const date = String(b.added).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) fields.added = "Use a date like 2026-12-31.";
    else added = date;
  }

  const model = parseModel(b.model, fields);

  let slug = id;
  if (!slug) {
    slug = typeof b.id === "string" && b.id.trim() ? b.id.trim().toLowerCase() : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!SLUG.test(slug) || slug.length > 60) fields.id = "Use lowercase letters, numbers and dashes (up to 60 characters).";
  }

  validation(fields);
  const product = { id: slug, rating, reviews, added, name, shortName, room: room.id, category: category.id, type, finish, price, stockQty, image, roomImage, description, dimensions, materials, finishes, specs, keywords, model };
  product.searchText = searchText(product, room, category);
  return product;
}

const withStatus = (product) => ({ ...product, modelStatus: !product.model ? "none" : product.model.source === "generated" ? "generated" : "manual" });

/* ---------------------------------------------------------------------------
   Config + products
   --------------------------------------------------------------------------- */

router.get("/config", (req, res) => {
  res.json({ model3d: model3d.status(), finishes: FINISH_KEYS, limits: { imageBytes: config.maxImageBytes, modelBytes: config.maxModelBytes } });
});

router.get("/products", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : "";
  const list = await products.search({ q, sort: "newest", limit: 200 });
  res.json({ products: list.map(withStatus), total: list.length });
});

router.get("/products/:id", async (req, res) => {
  const product = await products.getById(req.params.id);
  if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  res.json({ product: withStatus(product), job: await model3d.latestJob(product.id) });
});

const PRODUCT_COLUMNS = "name,short_name,room_id,category_id,type,finish,price,image,room_image,description,dimensions,materials,finishes,specs,keywords,model,search_text,stock_qty,rating,reviews,added";
const productValues = (p) => [p.name, p.shortName, p.room, p.category, p.type, p.finish, p.price, p.image, p.roomImage, p.description, p.dimensions, p.materials, p.finishes, JSON.stringify(p.specs), p.keywords, p.model ? JSON.stringify(p.model) : null, p.searchText, p.stockQty, p.rating, p.reviews, p.added];

router.post("/products", async (req, res) => {
  const product = await parseProduct(req.body);
  try {
    await db.query(
      `INSERT INTO products (id, ${PRODUCT_COLUMNS}, origin)
       VALUES ($1, ${productValues(product).map((_, i) => `$${i + 2}`).join(",")}, 'admin')`,
      [product.id, ...productValues(product)]
    );
  } catch (error) {
    if (error.code === "23505") throw new ApiError(409, "ID_TAKEN", "A product with this id already exists.", { id: "Pick a different id." });
    throw error;
  }
  res.status(201).json({ product: withStatus(await products.getById(product.id)) });
});

router.put("/products/:id", async (req, res) => {
  const existing = await products.getById(req.params.id);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  const product = await parseProduct(req.body, existing.id);
  const columns = PRODUCT_COLUMNS.split(",");
  await db.query(`UPDATE products SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")}, origin = 'admin' WHERE id = $1`, [existing.id, ...productValues(product)]);
  res.json({ product: withStatus(await products.getById(existing.id)) });
});

/** Partial update: the stored product with the sent fields applied (used for quick stock edits and model changes). */
router.patch("/products/:id", async (req, res) => {
  const existing = await products.getById(req.params.id);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const product = await parseProduct({ ...existing, ...body }, existing.id);
  const columns = PRODUCT_COLUMNS.split(",");
  await db.query(`UPDATE products SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(", ")}, origin = 'admin' WHERE id = $1`, [existing.id, ...productValues(product)]);
  res.json({ product: withStatus(await products.getById(existing.id)) });
});

router.delete("/products/:id", async (req, res) => {
  const { rows } = await db.query("DELETE FROM products WHERE id = $1 RETURNING image", [req.params.id]);
  if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  await removeUploadIfUnused(rows[0].image);
  res.json({ ok: true });
});

/** Uploaded photos are deleted with their product unless something else still points at them. */
async function removeUploadIfUnused(relative) {
  if (!relative || !relative.startsWith("assets/uploads/")) return;
  const { rows } = await db.query("SELECT 1 FROM products WHERE image = $1 OR room_image = $1 UNION SELECT 1 FROM rooms WHERE image = $1 LIMIT 1", [relative]);
  if (!rows.length) fs.promises.unlink(path.join(ROOT, relative)).catch(() => {});
}

/* ---------------------------------------------------------------------------
   Uploads (multipart, single file in the "file" field)
   --------------------------------------------------------------------------- */

function sniffImage(data) {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpg";
  if (data.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (data.slice(0, 4).toString("latin1") === "RIFF" && data.slice(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

const safeBase = (filename) => path.basename(filename || "", path.extname(filename || "")).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "file";

router.post("/uploads", async (req, res) => {
  const file = await readSingleFile(req, "file", config.maxImageBytes);
  const ext = sniffImage(file.data); // trust the bytes, not the filename or declared type
  if (!ext) throw new ApiError(415, "BAD_FILE", "Upload a JPG, PNG or WebP image.");
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const name = `${safeBase(file.name)}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
  await fs.promises.writeFile(path.join(UPLOADS_DIR, name), file.data);
  res.status(201).json({ path: `assets/uploads/${name}`, bytes: file.data.length });
});

router.post("/uploads/model", async (req, res) => {
  const file = await readSingleFile(req, "file", config.maxModelBytes);
  if (file.data.slice(0, 4).toString("latin1") !== "glTF" || file.data.readUInt32LE(4) !== 2) throw new ApiError(415, "BAD_FILE", "Upload a binary glTF 2.0 file (.glb).");
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const name = `${safeBase(file.name)}-${crypto.randomBytes(4).toString("hex")}.glb`;
  await fs.promises.writeFile(path.join(MODELS_DIR, name), file.data);
  res.status(201).json({ path: `assets/models/${name}`, bytes: file.data.length });
});

/* ---------------------------------------------------------------------------
   3D generation jobs
   --------------------------------------------------------------------------- */

router.post("/products/:id/generate-3d", async (req, res) => {
  const product = await products.getById(req.params.id);
  if (!product) throw new ApiError(404, "NOT_FOUND", "We couldn't find that product.");
  res.status(202).json({ job: await model3d.start(product, req.user.id) });
});

router.get("/jobs", async (req, res) => {
  res.json({ jobs: await model3d.recentJobs(20) });
});

router.get("/jobs/:id", async (req, res) => {
  const job = /^\d+$/.test(req.params.id) ? await model3d.getJob(req.params.id) : null;
  if (!job) throw new ApiError(404, "NOT_FOUND", "We couldn't find that job.");
  const product = job.status === "succeeded" ? await products.getById(job.productId) : null;
  res.json({ job, product: product ? withStatus(product) : null });
});

/* ---------------------------------------------------------------------------
   Rooms and categories share one implementation.
   --------------------------------------------------------------------------- */

function taxonomy({ table, column, label: noun, extra }) {
  const sub = Router();

  const parse = (body, creating) => {
    const b = body && typeof body === "object" ? body : {};
    const fields = {};
    const value = { label: text(b, "label", "Name", { min: 2, max: 40, fields }) };
    if (extra === "image") value.image = imagePath(b, "image", "Image", fields);
    else value.description = text(b, "description", "Description", { max: 200, fields, optional: true });
    if (creating) {
      const slug = typeof b.id === "string" && b.id.trim() ? b.id.trim().toLowerCase() : value.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!SLUG.test(slug) || slug.length > 40) fields.id = "Use lowercase letters, numbers and dashes (up to 40 characters).";
      value.id = slug;
    }
    validation(fields);
    return value;
  };

  /** Label changes feed each product's search text. */
  const refreshSearch = async (id) => {
    const { rooms, categories } = await lookups();
    const { rows } = await db.query(`SELECT id FROM products WHERE ${column} = $1`, [id]);
    for (const row of rows) {
      const product = await products.getById(row.id);
      await db.query("UPDATE products SET search_text = $2 WHERE id = $1", [row.id, searchText(product, rooms.get(product.room), categories.get(product.category))]);
    }
  };

  sub.get("/", async (req, res) => {
    const { rows } = await db.query(`SELECT t.*, (SELECT count(*)::int FROM products WHERE ${column} = t.id) AS count FROM ${table} t ORDER BY t.sort_order, t.id`);
    res.json({ items: rows.map(({ origin, sort_order, ...row }) => ({ ...row, sortOrder: sort_order })) });
  });

  sub.post("/", async (req, res) => {
    const v = parse(req.body, true);
    const next = (await db.query(`SELECT coalesce(max(sort_order), -1) + 1 AS n FROM ${table}`)).rows[0].n;
    try {
      if (extra === "image") await db.query("INSERT INTO rooms (id, label, image, sort_order, origin) VALUES ($1,$2,$3,$4,'admin')", [v.id, v.label, v.image, next]);
      else await db.query("INSERT INTO categories (id, label, description, sort_order, origin) VALUES ($1,$2,$3,$4,'admin')", [v.id, v.label, v.description, next]);
    } catch (error) {
      if (error.code === "23505") throw new ApiError(409, "ID_TAKEN", `A ${noun} with this id already exists.`, { id: "Pick a different id." });
      throw error;
    }
    res.status(201).json({ ok: true, id: v.id });
  });

  sub.patch("/:id", async (req, res) => {
    const v = parse(req.body, false);
    const result =
      extra === "image"
        ? await db.query("UPDATE rooms SET label = $2, image = $3, origin = 'admin' WHERE id = $1", [req.params.id, v.label, v.image])
        : await db.query("UPDATE categories SET label = $2, description = $3, origin = 'admin' WHERE id = $1", [req.params.id, v.label, v.description]);
    if (!result.rowCount) throw new ApiError(404, "NOT_FOUND", `We couldn't find that ${noun}.`);
    await refreshSearch(req.params.id);
    res.json({ ok: true });
  });

  /** Refuses to orphan products: either nothing uses it, or `reassignTo` names where its products go. */
  sub.delete("/:id", async (req, res) => {
    const id = req.params.id;
    const found = await db.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id]);
    if (!found.rowCount) throw new ApiError(404, "NOT_FOUND", `We couldn't find that ${noun}.`);
    const count = (await db.query(`SELECT count(*)::int AS n FROM products WHERE ${column} = $1`, [id])).rows[0].n;
    const target = typeof req.query.reassignTo === "string" ? req.query.reassignTo : "";

    if (count && !target) {
      throw new ApiError(409, "IN_USE", `${count} product${count === 1 ? " uses" : "s use"} this ${noun}. Reassign them to another ${noun} to delete it.`, { count: String(count) });
    }
    const client = await db.getPool().connect();
    try {
      await client.query("BEGIN");
      if (count) {
        if (target === id || !(await client.query(`SELECT 1 FROM ${table} WHERE id = $1`, [target])).rowCount) throw new ApiError(400, "VALIDATION", `Choose a different ${noun} to move the products to.`);
        await client.query(`UPDATE products SET ${column} = $2 WHERE ${column} = $1`, [id, target]);
      }
      await client.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (count) await refreshSearch(target);
    res.json({ ok: true, moved: count });
  });

  return sub;
}

router.use("/rooms", taxonomy({ table: "rooms", column: "room_id", label: "room", extra: "image" }));
router.use("/categories", taxonomy({ table: "categories", column: "category_id", label: "category", extra: "description" }));

module.exports = router;
