/* Photo-to-3D generation. Jobs run server-side: start() stores a model_jobs row and returns at once; the worker submits
   the product photo to the configured provider, polls it, downloads the resulting GLB into assets/models/ and attaches it
   to the product. Core catalogue CRUD never waits on any of this. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const db = require("./db");
const config = require("./config");
const { ApiError } = require("./http");

const ROOT = path.join(__dirname, "..");
const MODELS_DIR = path.join(ROOT, "assets", "models");
const IMAGE_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" }; // what providers accept
const running = new Set();

/* ---- Providers: start(image) -> external id, poll(id) -> { state, progress, glbUrl, error } ---- */
const PROVIDERS = {
  meshy: {
    label: "Meshy",
    defaultBase: "https://api.meshy.ai/openapi/v1",
    async start({ base, key, dataUri }) {
      const data = await call(`${base}/image-to-3d`, key, { method: "POST", body: { image_url: dataUri, enable_pbr: true, should_texture: true } });
      if (!data.result) throw new Error("The provider did not return a task id.");
      return String(data.result);
    },
    async poll({ base, key, id }) {
      const data = await call(`${base}/image-to-3d/${encodeURIComponent(id)}`, key);
      const state = { SUCCEEDED: "succeeded", FAILED: "failed", CANCELED: "failed" }[data.status] || "running";
      return {
        state,
        progress: Number(data.progress) || 0,
        glbUrl: data.model_urls && data.model_urls.glb,
        error: (data.task_error && data.task_error.message) || (state === "failed" ? "The provider could not build a model from this photo." : ""),
      };
    },
  },
};

async function call(url, key, { method = "GET", body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON */
  }
  if (!response.ok) throw new Error((data && (data.message || (data.error && data.error.message))) || `Provider responded with HTTP ${response.status}.`);
  return data || {};
}

/** Whether "Convert to 3D" can run, and the message to show when it can't. Never includes the key. */
function status() {
  const { provider, apiKey } = config.model3d;
  if (!provider || !apiKey) return { available: false, provider: provider || null, message: "3D provider not configured. Upload a .glb model manually instead." };
  if (!PROVIDERS[provider]) return { available: false, provider, message: `Unknown 3D provider "${provider}". Upload a .glb model manually instead.` };
  return { available: true, provider, message: `Photos are converted with ${PROVIDERS[provider].label}. Review the result before publishing.` };
}

const toJob = (row) => ({
  id: row.id,
  productId: row.product_id,
  provider: row.provider,
  status: row.status,
  progress: row.progress,
  error: row.error,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

async function getJob(id) {
  const { rows } = await db.query("SELECT * FROM model_jobs WHERE id = $1", [id]);
  return rows[0] ? toJob(rows[0]) : null;
}

async function latestJob(productId) {
  const { rows } = await db.query("SELECT * FROM model_jobs WHERE product_id = $1 ORDER BY id DESC LIMIT 1", [productId]);
  return rows[0] ? toJob(rows[0]) : null;
}

const update = (id, fields) => {
  const keys = Object.keys(fields);
  return db.query(`UPDATE model_jobs SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => fields[k])]);
};

async function recentJobs(limit) {
  const { rows } = await db.query("SELECT j.*, p.name AS product_name FROM model_jobs j JOIN products p ON p.id = j.product_id ORDER BY j.id DESC LIMIT $1", [limit]);
  return rows.map((row) => ({ ...toJob(row), productName: row.product_name }));
}

/** Validate and enqueue. Throws ApiError for anything the admin can fix. */
async function start(product, userId) {
  const info = status();
  if (!info.available) throw new ApiError(409, "MODEL3D_DISABLED", info.message);
  const ext = path.extname(product.image || "").toLowerCase();
  if (!IMAGE_TYPES[ext]) throw new ApiError(422, "BAD_PHOTO", "The 3D provider needs a JPG or PNG photo. Upload the product photo as JPG or PNG, save, and try again.");
  if (!fs.existsSync(path.join(ROOT, product.image))) throw new ApiError(422, "BAD_PHOTO", "The product photo file is missing on the server.");
  const active = await db.query("SELECT id FROM model_jobs WHERE product_id = $1 AND status IN ('queued','running') LIMIT 1", [product.id]);
  if (active.rows[0]) throw new ApiError(409, "JOB_ACTIVE", "A 3D conversion is already running for this product.");

  const { rows } = await db.query("INSERT INTO model_jobs (product_id, provider, status, created_by) VALUES ($1,$2,'queued',$3) RETURNING *", [product.id, info.provider, userId]);
  const job = toJob(rows[0]);
  setImmediate(() => run(job.id).catch((error) => console.error("3D job crashed:", error)));
  return job;
}

async function run(jobId) {
  if (running.has(jobId)) return;
  running.add(jobId);
  try {
    const { rows } = await db.query("SELECT j.*, p.image AS photo, p.id AS pid, p.seller_id AS seller_id FROM model_jobs j JOIN products p ON p.id = j.product_id WHERE j.id = $1", [jobId]);
    const job = rows[0];
    if (!job || !["queued", "running"].includes(job.status)) return;

    const provider = PROVIDERS[job.provider];
    const key = config.model3d.apiKey;
    const base = (config.model3d.apiBase || provider.defaultBase).replace(/\/$/, "");
    try {
      let externalId = job.external_id;
      if (!externalId) {
        const ext = path.extname(job.photo).toLowerCase();
        const bytes = fs.readFileSync(path.join(ROOT, job.photo));
        externalId = await provider.start({ base, key, dataUri: `data:${IMAGE_TYPES[ext]};base64,${bytes.toString("base64")}` });
        await update(jobId, { external_id: externalId, status: "running" });
      }

      const deadline = Date.now() + config.model3d.timeoutMs;
      for (;;) {
        const result = await provider.poll({ base, key, id: externalId });
        await update(jobId, { progress: Math.min(100, Math.max(0, result.progress)) });
        if (result.state === "failed") throw new Error(result.error);
        if (result.state === "succeeded") {
          if (!result.glbUrl) throw new Error("The provider finished but returned no GLB file.");
          const src = await downloadGlb(result.glbUrl, job.pid);
          await db.query("UPDATE products SET model = $2 WHERE id = $1", [
            job.pid,
            JSON.stringify({ src, ar: true, source: "generated", provider: job.provider, jobId: Number(jobId), approximate: true, credit: `Generated from the product photo with ${provider.label}`, generatedAt: new Date().toISOString() }),
          ]);
          // Deduct credits/charges only on success.
          if (job.seller_id && !job.credit_deducted) {
            const client = await db.getPool().connect();
            try {
              await client.query('BEGIN');
              const jr = await client.query('SELECT credit_deducted, credit_source, charged_pkr, product_id FROM model_jobs WHERE id=$1 FOR UPDATE', [jobId]);
              const jrow = jr.rows[0];
              if (jrow && !jrow.credit_deducted) {
                if (jrow.credit_source === 'monthly') {
                  await client.query("UPDATE users SET conversions_used_period = conversions_used_period + 1, conversions_used = conversions_used + 1, conversions_period_start = COALESCE(conversions_period_start, CURRENT_DATE) WHERE id=$1", [job.seller_id]);
                } else if (jrow.credit_source === 'purchased') {
                  await client.query("UPDATE users SET purchased_conversions = GREATEST(0, purchased_conversions - 1), conversions_used = conversions_used + 1 WHERE id=$1", [job.seller_id]);
                } else if (jrow.credit_source === 'unlimited') {
                  await client.query("UPDATE users SET conversions_used = conversions_used + 1 WHERE id=$1", [job.seller_id]);
                } else if (jrow.credit_source === 'paid') {
                  const charged = Number(jrow.charged_pkr || 0);
                  if (charged > 0) {
                    const bal = await client.query('SELECT wallet_balance FROM users WHERE id=$1 FOR UPDATE', [job.seller_id]);
                    const wb = Number((bal.rows[0]||{}).wallet_balance || 0);
                    if (wb < charged) throw new Error('Insufficient wallet balance at completion; conversion not charged.');
                    await client.query('UPDATE users SET wallet_balance = wallet_balance - $2, conversions_used = conversions_used + 1 WHERE id=$1', [job.seller_id, charged]);
                    await client.query("INSERT INTO wallet_transactions (user_id, kind, amount, description) VALUES ($1,'conversion',$2,$3)", [job.seller_id, -charged, `Photo-to-3D conversion (job #${jobId})`]);
                  } else {
                    await client.query("UPDATE users SET conversions_used = conversions_used + 1 WHERE id=$1", [job.seller_id]);
                  }
                }
                await client.query('UPDATE model_jobs SET credit_deducted=true WHERE id=$1', [jobId]);
              }
              await client.query('COMMIT');
            } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
          }
          await update(jobId, { status: "succeeded", progress: 100, error: null });
          return;
        }
        if (Date.now() > deadline) throw new Error("Timed out waiting for the provider.");
        await new Promise((resolve) => setTimeout(resolve, config.model3d.pollMs));
      }
    } catch (error) {
      await update(jobId, { status: "failed", error: String(error.message || error).slice(0, 300) });
      // no credit deduction on failure
    }
  } finally {
    running.delete(jobId);
  }
}

async function runExistingJob(jobId) { return run(jobId); }

async function downloadGlb(url, productId) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Could not download the model (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > config.maxModelBytes) throw new Error("The generated model is larger than the allowed size.");
  if (bytes.slice(0, 4).toString("latin1") !== "glTF") throw new Error("The downloaded file is not a valid GLB.");
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const name = `${productId}-3d-${crypto.randomBytes(4).toString("hex")}.glb`;
  fs.writeFileSync(path.join(MODELS_DIR, name), bytes);
  return `assets/models/${name}`;
}

/** After a restart, pick up jobs that were queued or running. */
async function resume() {
  const { rows } = await db.query("SELECT id FROM model_jobs WHERE status IN ('queued','running')");
  rows.forEach((row) => run(row.id).catch((error) => console.error("3D job crashed:", error)));
}

module.exports = { status, start, getJob, latestJob, recentJobs, resume, runExistingJob };
