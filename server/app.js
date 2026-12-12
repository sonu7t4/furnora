/* Express app: JSON API under /api plus the static storefront. */
const path = require("node:path");
const express = require("express");
const { ApiError } = require("./http");
const { loadUser, requireAuth, requireAdmin, sameOriginWrites, securityHeaders } = require("./middleware");

const ROOT = path.join(__dirname, "..");

function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(securityHeaders);

  /* ---- API ---- */
  const api = express.Router();
  api.use(express.json({ limit: "10kb" }));
  api.use(sameOriginWrites);
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(loadUser);
  api.use("/auth", require("./routes/auth"));
  api.use("/catalog", require("./routes/catalog"));
  const { cart, wishlist } = require("./routes/shop");
  api.use("/cart", requireAuth, cart);
  api.use("/wishlist", requireAuth, wishlist);
  api.use("/profile", requireAuth, require("./routes/profile"));
  api.use("/notify", requireAuth, require("./routes/notify"));
  api.use("/admin", requireAdmin, require("./routes/admin"));
  api.use("/marketplace", require("./routes/marketplace"));
  api.use((req, res, next) => next(new ApiError(404, "NOT_FOUND", "Unknown API route.")));
  app.use("/api", api);

  /* ---- Static storefront (explicit allow-list: server code and config are never served) ---- */
  const staticOptions = { index: false, maxAge: require("./config").isProduction ? "1h" : 0 };
  for (const dir of ["css", "js", "assets"]) {
    app.use(`/${dir}`, express.static(path.join(ROOT, dir), staticOptions));
  }
  const pages = new Set(["index", "shop", "product", "cart", "wishlist", "ar-viewer", "login", "signup", "account", "admin", "storefront", "orders", "chat", "seller", "pricing", "add-listing"]);
  const sendPage = (page, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(ROOT, `${page}.html`));
  };
  // Backend root: API status only
app.get("/", (req, res) => {
  res.status(200).json({
    message: "Furnora API is running",
    status: "OK"
  });
});

// Frontend pages (kept for existing page routes)
app.get("/:page.html", async (req, res, next) => {
  const page = req.params.page;
  if (!pages.has(page)) return next();

  if (page === "admin") {
    // The admin page itself is owner-only, not just its API.
    await new Promise((resolve, reject) =>
      loadUser(req, res, (error) => (error ? reject(error) : resolve()))
    );

    if (!req.user)
      return res.redirect("/login.html?next=admin.html&reason=page");

    if (req.user.role !== "admin")
      return res.status(403).type("html").send(
        "<!doctype html><title>Not allowed</title><p>This area is for the store owner. <a href=\"/\">Back to Furnora</a></p>"
      );
  }

  sendPage(page, res);
});

  app.use((req, res) => {
    if (req.accepts("html")) res.status(404).sendFile(path.join(ROOT, "index.html"));
    else res.status(404).end();
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).json({ error: { code: error.code, message: error.message, fields: error.fields } });
    }
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      return res.status(400).json({ error: { code: "BAD_JSON", message: "Invalid request body." } });
    }
    console.error(error);
    res.status(500).json({ error: { code: "SERVER_ERROR", message: "Something went wrong on our side. Please try again." } });
  });

  return app;
}

module.exports = { createApp };
