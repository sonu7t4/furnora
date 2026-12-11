/* ==========================================================================
   Furnora — Admin panel (owner only)
   Products, categories and rooms, photo + GLB uploads, and the optional photo-to-3D job.
   The server enforces everything here (role, validation, file checks); this page only makes it pleasant.
   ========================================================================== */

const AdminPage = (() => {
  const state = {
    tab: "products",
    config: { model3d: { available: false, message: "" }, finishes: [], limits: {} },
    rooms: [],
    categories: [],
    products: [],
    jobs: [],
    filters: { q: "", show: "all" },
    editor: null, // { product, isNew, dirty, ... } while the product form is open
    /* Marketplace admin (separate backend, /api/marketplace/admin/*). Loaded lazily per tab. */
    mp: {
      users: [], listings: [], orders: [], disputes: [], partners: [], reports: null, overview: null, settings: null,
      userQuery: "", userDetail: null, listingStatus: "pending", overviewLoaded: false,
      reportsRange: "30d", ordersTotal: 0, ordersPage: 1, ordersPageSize: 50,
    },
  };
  let root;
  let pollTimer = null;

  const FINISH_LABELS = { oatmeal: "Oatmeal", taupe: "Warm taupe", olive: "Olive", natural: "Natural" };
  const esc = (value) => escapeHtml(String(value ?? ""));
  const $ = (selector, scope = root) => scope.querySelector(selector);
  const slugify = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  const stockOf = (qty) => (qty <= 0 ? "out_of_stock" : qty <= 5 ? "low_stock" : "in_stock");
  const stockText = (qty) => (qty <= 0 ? "Out of stock" : qty <= 5 ? `Low (${qty})` : `In stock (${qty})`);
  const modelStatus = (model) => (!model ? "none" : model.source === "generated" ? "generated" : "manual");
  const modelText = { none: "No 3D", manual: "Manual GLB", generated: "Generated" };

  /* ---- Data ---- */

  async function loadTaxonomy() {
    const [rooms, categories] = await Promise.all([Api.get("/admin/rooms"), Api.get("/admin/categories")]);
    state.rooms = rooms.items;
    state.categories = categories.items;
  }

  async function loadProducts() {
    state.products = (await Api.get("/admin/products")).products;
  }

  async function loadJobs() {
    try {
      state.jobs = (await Api.get("/admin/jobs")).jobs;
    } catch (error) {
      state.jobs = [];
    }
  }

  function fail(error, fallback = "Something went wrong. Please try again.") {
    UI.notify(error && error.message ? error.message : fallback, "error");
  }

  /* ---- Shell ---- */

  async function init() {
    root = document.querySelector("[data-admin-page]");
    state.config = await Api.get("/admin/config");
    await Promise.all([loadTaxonomy(), loadProducts(), loadJobs()]);

    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    root.addEventListener("submit", onSubmit);
    root.addEventListener("paste", onPaste);
    root.addEventListener("dragover", (event) => event.target.closest("[data-dropzone]") && event.preventDefault());
    root.addEventListener("dragenter", (event) => event.target.closest("[data-dropzone]")?.classList.add("is-over"));
    root.addEventListener("dragleave", (event) => event.target.closest("[data-dropzone]")?.classList.remove("is-over"));
    root.addEventListener("drop", onDrop);
    document.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", (event) => {
      if (state.editor && state.editor.dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
    render();
  }

  const MP_TABS = ["overview", "users", "listings", "orders", "commission", "disputes", "delivery", "reports"];
  const isMpTab = (tab) => MP_TABS.includes(tab);

  function render() {
    root.querySelectorAll("[data-admin-tab]").forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.adminTab === state.tab)));
    const view = $("[data-admin-view]");
    if (isMpTab(state.tab)) return renderMpTab(view, state.tab);
    if (state.tab === "products") state.editor ? renderEditor(view) : renderProducts(view);
    else renderTaxonomy(view, state.tab);
  }

  /** Leaving the editor (or the page) with unsaved edits asks first. */
  const canLeave = () => !state.editor || !state.editor.dirty || window.confirm("You have unsaved changes. Leave without saving?");

  /* ======================================================================
     Products list
     ====================================================================== */

  function filteredProducts() {
    const q = state.filters.q.trim().toLowerCase();
    return state.products.filter((p) => {
      if (q && !`${p.name} ${p.id} ${p.type}`.toLowerCase().includes(q)) return false;
      if (state.filters.show === "low") return p.stock === "low_stock";
      if (state.filters.show === "out") return p.stock === "out_of_stock";
      if (state.filters.show === "nomodel") return !p.model;
      return true;
    });
  }

  function productRows() {
    const list = filteredProducts();
    if (!list.length) return `<tr><td colspan="7" class="admin-empty">No products match. Clear the search or filter, or add a new product.</td></tr>`;
    return list
      .map((p) => {
        const room = state.rooms.find((r) => r.id === p.room);
        const category = state.categories.find((c) => c.id === p.category);
        const status = modelStatus(p.model);
        return `
        <tr data-product-row="${esc(p.id)}">
          <td><img class="admin-table__thumb" src="${esc(p.image)}" alt="" loading="lazy" width="48" height="48" /></td>
          <td><span class="admin-table__name">${esc(p.name)}</span><span class="admin-table__id">${esc(p.id)}</span></td>
          <td>${esc(category ? category.label : p.category)}<span class="admin-table__id">${esc(room ? room.label : p.room)}</span></td>
          <td>${formatPrice(p.price)}</td>
          <td>
            <label class="visually-hidden" for="stock-${esc(p.id)}">Stock for ${esc(p.name)}</label>
            <input class="input input--sm admin-stock" id="stock-${esc(p.id)}" type="number" min="0" max="100000" step="1" value="${p.stockQty}" data-stock-input="${esc(p.id)}" data-original="${p.stockQty}" />
            <span class="chip chip--${p.stock}">${stockText(p.stockQty)}</span>
          </td>
          <td><span class="chip chip--${status}">${modelText[status]}</span></td>
          <td class="admin-table__actions">
            <button class="btn btn--secondary btn--sm" type="button" data-edit="${esc(p.id)}">Edit</button>
            <button class="btn btn--secondary btn--sm" type="button" data-duplicate="${esc(p.id)}">Duplicate</button>
            <button class="btn btn--secondary btn--sm btn--danger" type="button" data-delete-product="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">${Icons.svg("trash", "icon--sm")}Delete</button>
          </td>
        </tr>`;
      })
      .join("");
  }

  function jobsPanel() {
    const providerOn = state.config.model3d.available;
    if (!state.jobs.length) return "";
    return `
      <section class="admin-card" aria-labelledby="jobs-title">
        <h2 class="admin-card__title" id="jobs-title">3D conversion activity</h2>
        ${state.jobs
          .map(
            (job) => `
          <div class="admin-job${job.status === "failed" ? " admin-job--failed" : ""}">
            <strong>${esc(job.productName)}</strong> · ${esc(job.status)}${job.status === "failed" && job.error ? ` — ${esc(job.error)}` : ""}
            <span class="admin-table__id">${esc(job.provider)} · ${new Date(job.updatedAt).toLocaleString()}</span>
            ${["queued", "running"].includes(job.status) ? `<div class="admin-bar-progress"><span style="width:${job.progress}%"></span></div>` : ""}
            ${job.status === "failed" && providerOn ? `<button class="btn btn--secondary btn--sm" type="button" data-retry-job="${esc(job.productId)}">Retry</button>` : ""}
          </div>`
          )
          .join("")}
      </section>`;
  }

  function renderProducts(view) {
    view.innerHTML = `
      <div class="admin__bar">
        <div class="admin-inline">
          <label class="visually-hidden" for="admin-q">Search products</label>
          <input class="input" id="admin-q" type="search" placeholder="Search name, id or type" value="${esc(state.filters.q)}" data-filter-q />
          <label class="visually-hidden" for="admin-show">Show</label>
          <select class="select" id="admin-show" data-filter-show>
            ${[["all", "All products"], ["low", "Low stock"], ["out", "Out of stock"], ["nomodel", "Missing 3D model"]]
              .map(([value, label]) => `<option value="${value}"${state.filters.show === value ? " selected" : ""}>${label}</option>`)
              .join("")}
          </select>
        </div>
        <div class="admin-inline">
          <button class="btn btn--secondary btn--sm" type="button" data-save-stock hidden>Save stock changes</button>
          <button class="btn btn--primary btn--sm" type="button" data-new-product>${Icons.svg("plus", "icon--sm")}New product</button>
        </div>
      </div>
      <p class="admin__note">${state.products.length} products. Edit the stock number in a row, then use “Save stock changes” to update several at once.</p>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th><span class="visually-hidden">Photo</span></th><th>Product</th><th>Category / room</th><th>Price</th><th>Stock</th><th>3D model</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody data-product-rows>${productRows()}</tbody>
        </table>
      </div>
      ${jobsPanel()}`;
  }

  function refreshRows() {
    const body = $("[data-product-rows]");
    if (body) body.innerHTML = productRows();
    syncStockButton();
  }

  function syncStockButton() {
    const button = $("[data-save-stock]");
    if (!button) return;
    const dirty = [...root.querySelectorAll("[data-stock-input]")].filter((input) => input.value !== input.dataset.original);
    button.hidden = !dirty.length;
    button.textContent = `Save ${dirty.length} stock change${dirty.length === 1 ? "" : "s"}`;
  }

  async function saveStock() {
    const dirty = [...root.querySelectorAll("[data-stock-input]")].filter((input) => input.value !== input.dataset.original);
    let saved = 0;
    for (const input of dirty) {
      try {
        await Api.patch(`/admin/products/${encodeURIComponent(input.dataset.stockInput)}`, { stockQty: input.value });
        saved += 1;
      } catch (error) {
        fail(error, `Couldn't update stock for ${input.dataset.stockInput}.`);
      }
    }
    await loadProducts();
    refreshRows();
    if (saved) UI.notify(`Stock updated for ${saved} product${saved === 1 ? "" : "s"}.`, "success");
  }

  /* ======================================================================
     Product editor
     ====================================================================== */

  const blankProduct = () => ({
    id: "", name: "", shortName: "", room: state.rooms[0] ? state.rooms[0].id : "", category: state.categories[0] ? state.categories[0].id : "",
    type: "", finish: "", price: "", stockQty: 12, image: "", roomImage: "", description: "", dimensions: "", materials: "",
    finishes: ["natural"], specs: [], keywords: [], model: null, rating: 0, reviews: 0, added: new Date().toISOString().slice(0, 10),
  });

  function openEditor(product, { isNew = false, idTouched = false } = {}) {
    state.editor = { product: structuredClone(product), isNew, dirty: false, idTouched: idTouched || !isNew, job: null };
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (!isNew) resumeJob(product.id);
  }

  function closeEditor() {
    stopPolling();
    state.editor = null;
    render();
  }

  const options = (items, selected) => items.map((item) => `<option value="${esc(item.id)}"${item.id === selected ? " selected" : ""}>${esc(item.label)}</option>`).join("");

  function fieldHtml(name, label, value, { type = "text", wide = false, hint = "", attrs = "", area = false } = {}) {
    const control = area
      ? `<textarea class="input" id="f-${name}" name="${name}" rows="4" ${attrs}>${esc(value)}</textarea>`
      : `<input class="input" id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${attrs} />`;
    return `
      <div class="field${wide ? " field--wide" : ""}">
        <label class="field__label" for="f-${name}">${label}</label>
        <div class="field__control">${control}</div>
        ${hint ? `<p class="field__hint">${hint}</p>` : ""}
        <p class="field__error" data-error-for="${name}" role="alert"></p>
      </div>`;
  }

  function renderEditor(view) {
    const { product: p, isNew } = state.editor;
    const finishes = state.config.finishes.length ? state.config.finishes : Object.keys(FINISH_LABELS);
    view.innerHTML = `
      <div class="admin__bar">
        <button class="btn btn--secondary btn--sm" type="button" data-close-editor>${Icons.svg("arrow-left", "icon--sm")}All products</button>
        <span class="admin__note" data-dirty-note aria-live="polite"></span>
      </div>
      <form class="admin-form" data-product-form novalidate>
        <section class="admin-card" aria-labelledby="basics-title">
          <h2 class="admin-card__title" id="basics-title">${isNew ? "New product" : `Edit ${esc(p.name)}`}</h2>
          <div class="admin-grid">
            ${fieldHtml("name", "Name", p.name, { attrs: 'maxlength="80" required autocomplete="off"' })}
            ${fieldHtml("id", "Product id (URL)", p.id, { attrs: `maxlength="60" ${isNew ? "" : "readonly"}`, hint: isNew ? "Made from the name. Lowercase letters, numbers and dashes." : "The id can't change after creation." })}
            ${fieldHtml("shortName", "Short name", p.shortName, { attrs: 'maxlength="40"', hint: "Used in small spaces; defaults to the first word of the name." })}
            ${fieldHtml("type", "Type", p.type, { attrs: 'maxlength="40" required', hint: "For example Seating, Tables, Lighting." })}
            <div class="field">
              <label class="field__label" for="f-room">Room</label>
              <div class="field__control"><select class="select" id="f-room" name="room">${options(state.rooms, p.room)}</select></div>
              <p class="field__error" data-error-for="room" role="alert"></p>
            </div>
            <div class="field">
              <label class="field__label" for="f-category">Category</label>
              <div class="field__control"><select class="select" id="f-category" name="category">${options(state.categories, p.category)}</select></div>
              <p class="field__error" data-error-for="category" role="alert"></p>
            </div>
            ${fieldHtml("price", "Price (PKR)", p.price, { type: "number", attrs: 'min="1" max="1000000" step="1" inputmode="numeric" required' })}
            ${fieldHtml("stockQty", "Stock quantity", p.stockQty, { type: "number", attrs: 'min="0" max="100000" step="1" inputmode="numeric" required', hint: "0 = out of stock, 1–5 = low stock." })}
            ${fieldHtml("finish", "Finish (shown on cards)", p.finish, { attrs: 'maxlength="80" required', wide: true })}
            ${fieldHtml("description", "Description", p.description, { area: true, wide: true, attrs: 'maxlength="1000" required' })}
            ${fieldHtml("dimensions", "Dimensions", p.dimensions, { attrs: 'maxlength="80" required', hint: "For example W 180 × D 90 × H 75 cm." })}
            ${fieldHtml("materials", "Materials", p.materials, { attrs: 'maxlength="80" required' })}
            ${fieldHtml("rating", "Rating (0–5)", p.rating, { type: "number", attrs: 'min="0" max="5" step="0.1"' })}
            ${fieldHtml("reviews", "Review count", p.reviews, { type: "number", attrs: 'min="0" step="1"' })}
            ${fieldHtml("added", "Date added", String(p.added).slice(0, 10), { type: "date" })}
          </div>
        </section>

        <section class="admin-card" aria-labelledby="photo-title">
          <h2 class="admin-card__title" id="photo-title">Photo</h2>
          <div class="admin-photo">
            <img class="admin-photo__preview" data-photo-preview src="${esc(p.image || "assets/icons/favicon.svg")}" alt="Product photo preview" />
            <div class="admin-photo__body">
              <div class="dropzone" data-dropzone="photo" tabindex="0">
                ${Icons.svg("upload")}<span>Drop a photo here, paste one, or choose a file</span>
              </div>
              <div class="admin-actions">
                <label class="btn btn--secondary btn--sm">${Icons.svg("upload", "icon--sm")}Choose photo<input class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" data-file="photo" /></label>
                <label class="btn btn--secondary btn--sm">Take photo<input class="visually-hidden" type="file" accept="image/*" capture="environment" data-file="photo" /></label>
              </div>
              <p class="admin-path" data-photo-path>${esc(p.image || "No photo yet")}</p>
              <p class="field__hint">JPG, PNG or WebP up to ${Math.round((state.config.limits.imageBytes || 5242880) / 1048576)} MB. Large images are resized in your browser first. Use JPG or PNG if you plan to convert it to 3D.</p>
              <p class="field__error" data-error-for="image" role="alert"></p>
            </div>
          </div>
        </section>

        <section class="admin-card" aria-labelledby="details-title">
          <h2 class="admin-card__title" id="details-title">Details</h2>
          <fieldset class="field field--wide" style="border:0;padding:0;margin:0">
            <legend class="field__label">Finish swatches</legend>
            <div class="admin-checks">
              ${finishes.map((key) => `<label class="admin-check"><input type="checkbox" name="finishes" value="${key}"${p.finishes.includes(key) ? " checked" : ""} />${FINISH_LABELS[key] || key}</label>`).join("")}
            </div>
            <p class="field__error" data-error-for="finishes" role="alert"></p>
          </fieldset>
          <div class="admin-grid">
            ${fieldHtml("specs", "Specifications", p.specs.map(([label, value]) => `${label}: ${value}`).join("\n"), { area: true, wide: true, hint: "One per line as “Label: value”." })}
            ${fieldHtml("keywords", "Search keywords", p.keywords.join(", "), { wide: true, hint: "Comma separated. Customers find the product by these words too." })}
          </div>
        </section>

        <section class="admin-card" aria-labelledby="model-title">
          <h2 class="admin-card__title" id="model-title">3D model</h2>
          <div data-model-card></div>
        </section>

        <section class="admin-card" aria-labelledby="preview-title">
          <h2 class="admin-card__title" id="preview-title">Storefront preview</h2>
          <div class="admin-preview" data-preview aria-hidden="true"></div>
        </section>

        <div class="admin-actions">
          <button class="btn btn--primary" type="submit" data-save>${isNew ? "Create product" : "Save changes"}</button>
          <button class="btn btn--secondary" type="button" data-close-editor>Cancel</button>
          <span class="field__hint">Ctrl/Cmd + S saves · Esc closes</span>
        </div>
      </form>`;
    renderModelCard();
    renderPreview();
  }

  /* ---- Reading the form back into the editor's product ---- */

  function readForm() {
    const form = $("[data-product-form]");
    const p = state.editor.product;
    const value = (name) => form.elements[name].value;
    Object.assign(p, {
      name: value("name").trim(), id: value("id").trim(), shortName: value("shortName").trim(), type: value("type").trim(), room: value("room"), category: value("category"),
      price: value("price"), stockQty: value("stockQty"), finish: value("finish").trim(), description: value("description").trim(),
      dimensions: value("dimensions").trim(), materials: value("materials").trim(), rating: value("rating"), reviews: value("reviews"), added: value("added"),
      finishes: [...form.querySelectorAll('input[name="finishes"]:checked')].map((box) => box.value),
      keywords: value("keywords").split(",").map((word) => word.trim()).filter(Boolean),
    });
    const lines = value("specs").split("\n").map((line) => line.trim()).filter(Boolean);
    p.specs = lines.map((line) => {
      const index = line.indexOf(":");
      return index > 0 ? [line.slice(0, index).trim(), line.slice(index + 1).trim()] : [line, ""];
    });
    return p;
  }

  function setError(name, message) {
    const error = $(`[data-error-for="${name}"]`);
    if (!error) return;
    error.textContent = message || "";
    error.closest(".field, .admin-photo__body")?.classList.toggle("has-error", Boolean(message));
  }

  /** Mirrors the server's rules so most mistakes are caught before a request is sent. */
  function validate(p) {
    const errors = {};
    if (p.name.length < 2 || p.name.length > 80) errors.name = "Name is required (2–80 characters).";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.id) || p.id.length > 60) errors.id = "Use lowercase letters, numbers and dashes.";
    else if (state.editor.isNew && state.products.some((other) => other.id === p.id)) errors.id = "That id is already used. Pick another.";
    if (!p.type) errors.type = "Type is required.";
    if (!p.finish) errors.finish = "Finish is required.";
    if (p.description.length < 10) errors.description = "Describe the product (at least 10 characters).";
    if (!p.dimensions) errors.dimensions = "Dimensions are required.";
    if (!p.materials) errors.materials = "Materials are required.";
    if (!Number.isInteger(Number(p.price)) || Number(p.price) < 1 || p.price === "") errors.price = "Price must be a whole number of at least 1.";
    if (!Number.isInteger(Number(p.stockQty)) || Number(p.stockQty) < 0 || p.stockQty === "") errors.stockQty = "Stock must be a whole number, 0 or more.";
    if (!p.room) errors.room = "Choose a room.";
    if (!p.category) errors.category = "Choose a category.";
    if (!p.image) errors.image = "Add a product photo.";
    if (!p.finishes.length) errors.finishes = "Pick at least one finish swatch.";
    if (p.specs.some(([label, value]) => !label || !value)) errors.specs = "Each specification needs a label and a value, like “Seat height: 45 cm”.";
    return errors;
  }

  function showErrors(errors) {
    ["name", "id", "type", "room", "category", "price", "stockQty", "finish", "description", "dimensions", "materials", "rating", "reviews", "added", "image", "finishes", "specs", "keywords", "model"].forEach((name) => setError(name, errors[name]));
    const first = root.querySelector(".has-error");
    if (first) first.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function markDirty() {
    if (!state.editor) return;
    state.editor.dirty = true;
    const note = $("[data-dirty-note]");
    if (note) note.textContent = "Unsaved changes";
  }

  async function saveProduct() {
    const ed = state.editor;
    if (!ed || ed.saving) return;
    const p = readForm();
    const errors = validate(p);
    if (Object.keys(errors).length) {
      showErrors(errors);
      UI.notify("Please check the highlighted fields.", "error");
      return;
    }
    showErrors({});
    ed.saving = true;
    const button = $("[data-save]");
    button.setAttribute("aria-disabled", "true");
    const body = { ...p, price: Number(p.price), stockQty: Number(p.stockQty), rating: Number(p.rating || 0), reviews: Number(p.reviews || 0) };
    try {
      const result = ed.isNew ? await Api.post("/admin/products", body) : await Api.put(`/admin/products/${encodeURIComponent(p.id)}`, body);
      ed.dirty = false;
      await loadProducts();
      UI.notify(ed.isNew ? `Created ${result.product.name}.` : "Changes saved.", "success");
      ed.isNew = false;
      ed.product = structuredClone(result.product);
      ed.idTouched = true;
      render();
    } catch (error) {
      if (error.fields) showErrors(error.fields);
      fail(error);
    } finally {
      ed.saving = false;
    }
  }

  /* ---- Preview card (same markup as the storefront grid) ---- */

  function renderPreview() {
    const box = $("[data-preview]");
    if (!box) return;
    const p = state.editor.product;
    const card = UI.productCard(
      { ...p, id: p.id || "preview", name: p.name || "Product name", finish: p.finish || "Finish", price: Number(p.price) || 0, rating: Number(p.rating) || 0, reviews: Number(p.reviews) || 0, image: p.image || "assets/icons/favicon.svg" },
      "default",
      0
    );
    box.innerHTML = `<div class="admin-preview__card">${card.replace(" data-reveal", "")}</div>`;
    box.querySelectorAll("a, button").forEach((el) => el.setAttribute("tabindex", "-1"));
  }

  /* ---- 3D model card ---- */

  function renderModelCard() {
    const ed = state.editor;
    const card = $("[data-model-card]");
    if (!card) return;
    const p = ed.product;
    const status = modelStatus(p.model);
    const conv = state.config.model3d;
    const canConvert = conv.available && !ed.isNew && Boolean(p.image) && !(ed.job && ["queued", "running"].includes(ed.job.status));
    const convertHint = !conv.available ? conv.message || "3D provider not configured — upload a GLB manually instead." : ed.isNew ? "Save the product first, then convert its photo." : conv.message;

    card.innerHTML = `
      <p>Status: <span class="chip chip--${status}">${modelText[status]}</span>${p.model && p.model.uploadedAt ? ` <span class="field__hint">uploaded ${new Date(p.model.uploadedAt).toLocaleDateString()}</span>` : ""}</p>
      ${p.model ? `<div class="admin-model-preview" data-model-preview></div><p class="admin-path">${esc(p.model.src)}</p>` : `<p class="field__hint">No 3D model: the storefront shows the photo instead. That's fine.</p>`}
      <div class="dropzone" data-dropzone="model" tabindex="0">${Icons.svg("box")}<span>Drop a .glb here, or choose a file. This always works, no AI needed.</span></div>
      <div class="admin-actions">
        <label class="btn btn--secondary btn--sm">${Icons.svg("upload", "icon--sm")}${p.model ? "Replace .glb" : "Upload .glb"}<input class="visually-hidden" type="file" accept=".glb,model/gltf-binary" data-file="model" /></label>
        ${p.model ? `<button class="btn btn--secondary btn--sm btn--danger" type="button" data-remove-model>${Icons.svg("trash", "icon--sm")}Remove 3D model</button>` : ""}
        <button class="btn btn--secondary btn--sm" type="button" data-convert aria-disabled="${canConvert ? "false" : "true"}">Convert to 3D</button>
      </div>
      <p class="field__hint" data-convert-hint>${esc(convertHint)}</p>
      ${p.model ? `
        <div class="admin-grid">
          ${fieldHtml("cameraOrbit", "Camera angle", p.model.cameraOrbit || "", { attrs: 'placeholder="-35deg 76deg auto"', hint: "Optional starting view: “azimuth elevation distance”." })}
          ${fieldHtml("credit", "Model credit", p.model.credit || "", { attrs: 'maxlength="160"', hint: "Shown on the product page, for example the author and licence." })}
        </div>
        <div class="admin-checks">
          <label class="admin-check"><input type="checkbox" data-model-flag="ar"${p.model.ar === false ? "" : " checked"} />Offer “View in AR”</label>
          <label class="admin-check"><input type="checkbox" data-model-flag="wall"${p.model.placement === "wall" ? " checked" : ""} />Wall-mounted piece</label>
        </div>
        <p class="field__error" data-error-for="model" role="alert"></p>` : ""}
      <div data-job-status aria-live="polite">${jobHtml(ed.job)}</div>`;
    if (p.model) mountModelPreview(p.model.src);
  }

  async function mountModelPreview(src) {
    const holder = $("[data-model-preview]");
    if (!holder) return;
    try {
      await ModelViewer.mount(holder, { id: "admin-preview", name: "3D preview", image: state.editor.product.image, model: { src, ar: false } }, { badge: "Preview" });
    } catch (error) {
      holder.textContent = "The preview couldn't load. The file may still be fine; save and check the product page.";
    }
  }

  const jobHtml = (job) =>
    !job
      ? ""
      : `<div class="admin-job${job.status === "failed" ? " admin-job--failed" : ""}">
          ${job.status === "succeeded" ? "3D model generated and attached. Review it above." : job.status === "failed" ? `Conversion failed: ${esc(job.error || "unknown error")}` : `Converting your photo to 3D (${esc(job.status)})…`}
          ${["queued", "running"].includes(job.status) ? `<div class="admin-bar-progress"><span style="width:${job.progress}%"></span></div>` : ""}
        </div>`;

  /* ---- Uploads ---- */

  /** Shrinks very large photos in the browser. PNG stays PNG; everything else becomes JPEG. */
  async function prepareImage(file) {
    if (file.size < 1.5 * 1048576 || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size < 4 * 1048576) return file;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const type = file.type === "image/png" ? "image/png" : "image/jpeg";
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, type === "image/png" ? ".png" : ".jpg"), { type }) : file;
    } catch (error) {
      return file;
    }
  }

  async function uploadPhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return setError("image", "Choose an image file (JPG, PNG or WebP).");
    setError("image", "");
    try {
      const { path } = await Api.upload("/admin/uploads", await prepareImage(file));
      state.editor.product.image = path;
      $("[data-photo-preview]").src = path;
      $("[data-photo-path]").textContent = path;
      markDirty();
      renderPreview();
      renderModelCard();
      UI.notify("Photo uploaded.", "success");
    } catch (error) {
      setError("image", error.message);
      fail(error);
    }
  }

  async function uploadModel(file) {
    if (!file) return;
    if (!/\.glb$/i.test(file.name)) return UI.notify("Choose a .glb file (binary glTF).", "error");
    UI.notify("Uploading model…");
    try {
      const { path } = await Api.upload("/admin/uploads/model", file);
      const previous = state.editor.product.model || {};
      state.editor.product.model = { ...previous, src: path, ar: previous.ar !== false, source: "manual", uploadedAt: new Date().toISOString(), generatedAt: undefined, provider: undefined, jobId: undefined };
      delete state.editor.product.model.generatedAt;
      delete state.editor.product.model.provider;
      delete state.editor.product.model.jobId;
      markDirty();
      renderModelCard();
      UI.notify("Model uploaded. Save the product to publish it.", "success");
    } catch (error) {
      fail(error);
    }
  }

  const handleFiles = (kind, files) => (kind === "model" ? uploadModel(files[0]) : uploadPhoto(files[0]));

  function onDrop(event) {
    const zone = event.target.closest("[data-dropzone]");
    if (!zone || !state.editor) return;
    event.preventDefault();
    zone.classList.remove("is-over");
    handleFiles(zone.dataset.dropzone, event.dataTransfer.files);
  }

  function onPaste(event) {
    if (!state.editor) return;
    const items = [...(event.clipboardData ? event.clipboardData.files : [])];
    if (!items.length) return;
    event.preventDefault();
    const glb = items.find((file) => /\.glb$/i.test(file.name));
    if (glb) uploadModel(glb);
    else uploadPhoto(items.find((file) => /^image\//.test(file.type)));
  }

  /* ---- Model actions ---- */

  function applyModelFields() {
    const ed = state.editor;
    const model = ed.product.model;
    if (!model) return;
    const orbit = $("#f-cameraOrbit");
    const credit = $("#f-credit");
    const ar = $('[data-model-flag="ar"]');
    const wall = $('[data-model-flag="wall"]');
    if (orbit) orbit.value.trim() ? (model.cameraOrbit = orbit.value.trim()) : delete model.cameraOrbit;
    if (credit) credit.value.trim() ? (model.credit = credit.value.trim()) : delete model.credit;
    if (ar) model.ar = ar.checked;
    if (wall) wall.checked ? (model.placement = "wall") : delete model.placement;
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = null;
  }

  async function startConversion(productId) {
    const ed = state.editor;
    if (ed && ed.dirty && !window.confirm("Convert uses the saved photo. Unsaved edits stay in the form. Continue?")) return;
    try {
      const { job } = await Api.post(`/admin/products/${encodeURIComponent(productId)}/generate-3d`);
      if (ed) {
        ed.job = job;
        renderModelCard();
      }
      UI.notify("Conversion started. You can keep editing.", "success");
      pollJob(job.id, productId);
    } catch (error) {
      fail(error);
    }
  }

  function pollJob(jobId, productId) {
    stopPolling();
    const tick = async () => {
      try {
        const { job, product } = await Api.get(`/admin/jobs/${jobId}`);
        const ed = state.editor;
        if (ed && ed.product.id === productId) {
          ed.job = job;
          if (job.status === "succeeded" && product) {
            // Take only the new model; leave the rest of the form as the owner left it.
            ed.product.model = product.model;
            await loadProducts();
          }
          renderModelCard();
        }
        if (["queued", "running"].includes(job.status)) pollTimer = setTimeout(tick, 3000);
        else {
          await loadJobs();
          if (job.status === "succeeded") UI.notify("3D model ready.", "success");
          else if (job.status === "failed") UI.notify("3D conversion failed.", "error");
        }
      } catch (error) {
        pollTimer = setTimeout(tick, 6000);
      }
    };
    tick();
  }

  /** Re-attach to a conversion that was already running when the editor opened. */
  async function resumeJob(productId) {
    try {
      const { job } = await Api.get(`/admin/products/${encodeURIComponent(productId)}`);
      if (state.editor && job) {
        state.editor.job = job;
        renderModelCard();
        if (["queued", "running"].includes(job.status)) pollJob(job.id, productId);
      }
    } catch (error) {
      /* the editor works without it */
    }
  }

  /* ======================================================================
     Categories and rooms
     ====================================================================== */

  function renderTaxonomy(view, tab) {
    const rooms = tab === "rooms";
    const items = rooms ? state.rooms : state.categories;
    const noun = rooms ? "room" : "category";
    view.innerHTML = `
      <form class="admin__bar" data-tax-form="${tab}" novalidate>
        <div class="admin-inline">
          <label class="visually-hidden" for="tax-label">New ${noun} name</label>
          <input class="input" id="tax-label" name="label" placeholder="New ${noun} name" maxlength="40" required />
          ${rooms ? `<label class="btn btn--secondary btn--sm">${Icons.svg("upload", "icon--sm")}<span data-tax-image-label>Choose image</span><input class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" data-tax-file /></label><input type="hidden" name="image" />` : `<label class="visually-hidden" for="tax-desc">Description</label><input class="input" id="tax-desc" name="description" placeholder="Short description (optional)" maxlength="200" />`}
          <button class="btn btn--primary btn--sm" type="submit">Add ${noun}</button>
        </div>
        <p class="field__error" data-tax-error role="alert"></p>
      </form>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr>${rooms ? '<th><span class="visually-hidden">Image</span></th>' : ""}<th>Name</th><th>Id</th><th>${rooms ? "" : "Description"}</th><th>Products</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            ${items
              .map(
                (item) => `
              <tr data-tax-row="${esc(item.id)}">
                ${rooms ? `<td><img class="admin-table__thumb" src="${esc(item.image)}" alt="" loading="lazy" width="48" height="48" /></td>` : ""}
                <td><span class="admin-table__name" data-tax-name>${esc(item.label)}</span></td>
                <td>${esc(item.id)}</td>
                <td>${rooms ? "" : esc(item.description)}</td>
                <td>${item.count}</td>
                <td class="admin-table__actions">
                  <button class="btn btn--secondary btn--sm" type="button" data-tax-rename="${esc(item.id)}">Rename</button>
                  <button class="btn btn--secondary btn--sm btn--danger" type="button" data-tax-delete="${esc(item.id)}">${Icons.svg("trash", "icon--sm")}Delete</button>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  const taxPath = () => `/admin/${state.tab}`;
  const taxItems = () => (state.tab === "rooms" ? state.rooms : state.categories);

  async function addTaxonomy(form) {
    const data = new FormData(form);
    const body = { label: String(data.get("label") || "").trim() };
    if (state.tab === "rooms") body.image = String(data.get("image") || "");
    else body.description = String(data.get("description") || "").trim();
    const error = form.querySelector("[data-tax-error]");
    error.textContent = "";
    try {
      await Api.post(taxPath(), body);
      await Promise.all([loadTaxonomy(), loadProducts()]);
      UI.notify("Added.", "success");
      render();
    } catch (err) {
      error.textContent = (err.fields && Object.values(err.fields)[0]) || err.message;
    }
  }

  async function renameTaxonomy(id) {
    const item = taxItems().find((entry) => entry.id === id);
    const label = window.prompt(`New name for “${item.label}”:`, item.label);
    if (label === null || !label.trim() || label.trim() === item.label) return;
    const body = state.tab === "rooms" ? { label: label.trim(), image: item.image } : { label: label.trim(), description: item.description };
    try {
      await Api.patch(`${taxPath()}/${encodeURIComponent(id)}`, body);
      await Promise.all([loadTaxonomy(), loadProducts()]);
      UI.notify("Renamed.", "success");
      render();
    } catch (error) {
      fail(error);
    }
  }

  async function deleteTaxonomy(id, reassignTo = "") {
    try {
      await Api.delete(`${taxPath()}/${encodeURIComponent(id)}${reassignTo ? `?reassignTo=${encodeURIComponent(reassignTo)}` : ""}`);
      await Promise.all([loadTaxonomy(), loadProducts()]);
      UI.notify("Deleted.", "success");
      render();
    } catch (error) {
      if (error.code === "IN_USE") return showReassign(id, error.message);
      fail(error);
    }
  }

  /** A room or category still in use can only be deleted by moving its products somewhere else. */
  function showReassign(id, message) {
    root.querySelectorAll(".admin-reassign").forEach((row) => row.remove());
    const row = $(`[data-tax-row="${CSS.escape(id)}"]`);
    const others = taxItems().filter((item) => item.id !== id);
    if (!others.length) return UI.notify("Add another one first, so the products have somewhere to go.", "error");
    row.insertAdjacentHTML(
      "afterend",
      `<tr class="admin-reassign"><td colspan="6">
        <div class="admin-inline">
          <span>${esc(message)}</span>
          <label class="visually-hidden" for="reassign-${esc(id)}">Move products to</label>
          <select class="select" id="reassign-${esc(id)}" data-reassign-select>${others.map((item) => `<option value="${esc(item.id)}">${esc(item.label)}</option>`).join("")}</select>
          <button class="btn btn--primary btn--sm" type="button" data-reassign-confirm="${esc(id)}">Move products and delete</button>
          <button class="btn btn--secondary btn--sm" type="button" data-reassign-cancel>Cancel</button>
        </div></td></tr>`
    );
  }

  /* ======================================================================
     Marketplace admin (/api/marketplace/admin/*)
     The marketplace backend is built separately; every call here fails
     gracefully with a friendly note when it is not available yet.
     Users are READ-ONLY: no user verify/suspend endpoint exists on the
     server (checked server/routes/admin.js), so no such action is faked.
     ====================================================================== */

  /* Prices are PKR. formatPrice is the shared helper; if it still returns a
     non-PKR figure (config.js not yet converted), fall back to Rs. here. */
  const mpPrice = (value) => {
    const amount = Number(value) || 0;
    try {
      const shown = formatPrice(amount);
      if (/Rs\.?|PKR/.test(shown)) return shown;
    } catch (error) {
      /* fall through to the local PKR format */
    }
    return `Rs. ${amount.toLocaleString("en-PK")}`;
  };

  const mpDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
  };

  const mpEmpty = (title, body) => `<div class="admin-card"><h2 class="admin-card__title">${esc(title)}</h2><p class="admin__note">${esc(body)}</p></div>`;
  const mpUnavailable = (title) =>
    mpEmpty(title, "The marketplace admin service is still being connected. This section will fill in once the marketplace backend is live — please try again later.");

  const MP_RANGES = [
    ["today", "Today"],
    ["7d", "7 days"],
    ["30d", "30 days"],
    ["90d", "90 days"],
    ["month", "This month"],
    ["all", "All time"],
  ];

  function mpRangeSelect() {
    return `<div class="mp-range">
      <label class="field__label" for="mp-range">Period</label>
      <select class="select" id="mp-range" data-mp-range>
        ${MP_RANGES.map(([value, label]) => `<option value="${value}"${state.mp.reportsRange === value ? " selected" : ""}>${label}</option>`).join("")}
      </select>
    </div>`;
  }

  function mpDelta(value) {
    const n = Number(value) || 0;
    const cls = n > 0 ? "up" : n < 0 ? "down" : "flat";
    const arrow = n > 0 ? "▲" : n < 0 ? "▼" : "◆";
    return `<span class="mp-delta mp-delta--${cls}">${arrow} ${Math.abs(n)}% vs prev</span>`;
  }

  /** Vertical bar chart of the report trend (sales per bucket). */
  function mpTrendChart(trend) {
    const rows = Array.isArray(trend) ? trend : [];
    if (!rows.length) return `<p class="admin__note">No sales in this period yet.</p>`;
    const max = Math.max(1, ...rows.map((r) => Number(r.sales) || 0));
    const step = Math.max(1, Math.ceil(rows.length / 8));
    return `<div class="mp-trend">${rows.map((r, i) => {
      const height = Math.max(2, Math.round(((Number(r.sales) || 0) / max) * 100));
      const date = new Date(r.date);
      const label = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-PK", { day: "numeric", month: "short" });
      return `<div class="mp-trend__col" title="${esc(label)} — ${esc(mpPrice(r.sales))} · ${esc(String(r.orders || 0))} orders">
        <span class="mp-trend__bar" style="height:${height}%"></span>
        <span class="mp-trend__label">${i % step === 0 ? esc(label) : ""}</span>
      </div>`;
    }).join("")}</div>`;
  }

  const VERIFY_LABEL = { pending: "Pending review", verified: "Verified", rejected: "Rejected" };

  async function mpLoad(kind) {
    const mp = state.mp;
    try {
      if (kind === "users") mp.users = (await Api.get("/marketplace/admin/users")).users || [];
      else if (kind === "listings") mp.listings = (await Api.get(`/marketplace/admin/listings?status=${encodeURIComponent(mp.listingStatus)}`)).listings || [];
      else if (kind === "orders") {
        const res = await Api.get(`/marketplace/admin/orders?page=${mp.ordersPage}&pageSize=${mp.ordersPageSize}`);
        mp.orders = res.orders || [];
        mp.ordersTotal = res.total || 0;
      }
      else if (kind === "disputes") mp.disputes = (await Api.get("/marketplace/admin/disputes")).disputes || [];
      else if (kind === "settings") mp.settings = await Api.get("/marketplace/admin/settings");
      else if (kind === "reports") mp.reports = await Api.get(`/marketplace/admin/reports?range=${encodeURIComponent(mp.reportsRange)}`);
      else if (kind === "overview") mp.overview = await Api.get(`/marketplace/admin/overview?range=${encodeURIComponent(mp.reportsRange)}`);
      else if (kind === "partners") mp.partners = (await Api.get("/marketplace/admin/delivery-partners")) || [];
      return true;
    } catch (error) {
      if (kind === "partners") mp.partners = [];
      return false;
    }
  }

  async function renderMpTab(view, tab) {
    if (tab === "overview") return renderMpOverview(view);
    if (tab === "users") return renderMpUsers(view);
    if (tab === "listings") return renderMpListings(view);
    if (tab === "orders") return renderMpOrders(view);
    if (tab === "commission") return renderMpCommission(view);
    if (tab === "disputes") return renderMpDisputes(view);
    if (tab === "delivery") return renderMpDelivery(view);
    if (tab === "reports") return renderMpReports(view);
  }

  /* ---- Overview ---- */

  async function renderMpOverview(view) {
    view.innerHTML = `<p class="admin__note">Loading marketplace overview…</p>`;
    if (!(await mpLoad("overview"))) {
      view.innerHTML = mpUnavailable("Marketplace overview");
      return;
    }
    const o = state.mp.overview || {};
    const r = o.reports || {};
    const attention = o.attention || {};
    const activity = Array.isArray(o.activity) ? o.activity : [];
    const kpis = [
      ["Gross sales", mpPrice(r.salesTotal ?? 0), mpDelta(r.deltas?.sales)],
      ["Commission earned", mpPrice(r.commissionTotal ?? 0), mpDelta(r.deltas?.commission)],
      ["Orders", String(r.ordersCount ?? 0), mpDelta(r.deltas?.orders)],
      ["Take rate", `${r.takeRate ?? 0}%`, ""],
      ["Active sellers", String(r.sellersCount ?? 0), ""],
      ["Live listings", String(r.liveListings ?? 0), ""],
      ["Pending approvals", String(r.pendingApprovals ?? 0), ""],
      ["Open disputes", String(r.openDisputes ?? 0), ""],
    ];
    const attentionItems = [
      ["Seller verifications", attention.pendingSellerVerifications ?? 0, "users"],
      ["Listings to review", attention.pendingListings ?? 0, "listings"],
      ["Open disputes", attention.openDisputes ?? 0, "disputes"],
      ["Orders stuck >48h", attention.stuckOrders ?? 0, "orders"],
      ["Low stock items", attention.lowStock ?? 0, "products"],
    ];
    view.innerHTML = `
      ${mpRangeSelect()}
      <div class="mp-stats">
        ${kpis.map(([label, value, delta]) => `<div class="mp-stat"><p class="mp-stat__value">${esc(String(value))}</p><p class="mp-stat__label">${esc(label)}</p>${delta}</div>`).join("")}
      </div>

      <section class="admin-card" aria-labelledby="mp-att-title">
        <h2 class="admin-card__title" id="mp-att-title">Needs attention</h2>
        <div class="mp-attention">
          ${attentionItems.map(([label, count, tab]) => `<button class="mp-attention__item" type="button" data-mp-goto="${tab}">
            <span>${esc(label)}<span class="admin-table__id">${count ? "Action needed" : "All clear"}</span></span>
            <span class="mp-attention__count${count ? "" : " mp-attention__count--zero"}">${esc(String(count))}</span>
          </button>`).join("")}
        </div>
      </section>

      <section class="admin-card" aria-labelledby="mp-trend-title">
        <h2 class="admin-card__title" id="mp-trend-title">Sales trend · ${esc(r.range?.label || "")}</h2>
        ${mpTrendChart(r.trend)}
      </section>

      <section class="admin-card" aria-labelledby="mp-act-title">
        <h2 class="admin-card__title" id="mp-act-title">Recent activity</h2>
        ${activity.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th></tr></thead><tbody>
            ${activity.map((a) => `<tr>
              <td>${esc(mpDate(a.createdAt))}</td>
              <td>${esc(a.actorName || a.actorRole || "System")}</td>
              <td>${esc(String(a.action || "").replaceAll("_", " "))}</td>
              <td>${esc(`${a.entityType || ""}${a.entityId ? ` #${a.entityId}` : ""}`)}</td>
            </tr>`).join("")}
            </tbody></table></div>`
          : `<p class="admin__note">No admin activity recorded yet.</p>`}
      </section>`;
  }

  /* ---- Users (read-only — no verify/suspend endpoint exists) ---- */

  function filteredMpUsers() {
    const q = state.mp.userQuery.trim().toLowerCase();
    return state.mp.users.filter((u) => {
      if (!q) return true;
      return `${u.name || ""} ${u.email || ""} ${u.storeName || ""} ${u.city || ""}`.toLowerCase().includes(q);
    });
  }

  async function renderMpUsers(view) {
    view.innerHTML = `<p class="admin__note">Loading users…</p>`;
    if (!(await mpLoad("users"))) {
      view.innerHTML = mpUnavailable("Users");
      return;
    }
    const users = filteredMpUsers();
    view.innerHTML = `
      <div class="admin__bar">
        <div class="admin-inline">
          <label class="visually-hidden" for="mp-user-q">Search users</label>
          <input class="input" id="mp-user-q" type="search" placeholder="Search name, email, store or city" value="${esc(state.mp.userQuery)}" data-mp-user-q />
        </div>
      </div>
      <p class="admin__note">${state.mp.users.length} users. Open a user to verify/reject a seller or suspend an account.</p>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Name</th><th>Role</th><th>City</th><th>Joined</th><th>Orders / sales</th><th>Status</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            ${users.length ? users.map((u) => `
              <tr>
                <td><span class="admin-table__name">${esc(u.name || "—")}</span><span class="admin-table__id">${esc(u.email || "")}${u.storeName ? ` · ${esc(u.storeName)}` : ""}</span></td>
                <td>${esc(u.isSeller || u.role === "seller" ? "Seller" : u.role === "admin" ? "Admin" : "Buyer")}</td>
                <td>${esc(u.city || "—")}</td>
                <td>${esc(mpDate(u.createdAt || u.joinedAt))}</td>
                <td>${esc(String(u.orders ?? "—"))} / ${u.sales !== undefined && u.sales !== null ? esc(mpPrice(u.sales)) : "—"}</td>
                <td><span class="chip chip--${u.status === "suspended" ? "out_of_stock" : "in_stock"}">${esc(u.status === "suspended" ? "Suspended" : "Active")}</span></td>
                <td class="admin-table__actions"><button class="btn btn--secondary btn--sm" type="button" data-mp-user="${esc(u.id)}">View</button></td>
              </tr>`).join("") : `<tr><td colspan="7" class="admin-empty">No users match.</td></tr>`}
          </tbody>
        </table>
      </div>
      ${state.mp.userDetail ? mpUserDrawer() : ""}`;
  }

  function mpUserDrawer() {
    const u = state.mp.userDetail;
    if (!u) return "";
    const isSeller = u.isSeller || u.role === "seller";
    const isAdmin = u.role === "admin";
    const suspended = u.status === "suspended" || u.suspended;
    const verifyStatus = u.sellerVerificationStatus || (u.verifiedSeller ? "verified" : "pending");
    return `
      <div class="mp-drawer-backdrop" data-mp-user-close></div>
      <aside class="mp-drawer" role="dialog" aria-label="User details">
        <button class="btn btn--secondary btn--sm" type="button" data-mp-user-close>Close</button>
        <h2>${esc(u.name || "User")}</h2>
        <dl class="spec-list">
          <div class="spec-row"><dt>Email</dt><dd>${esc(u.email || "—")}</dd></div>
          <div class="spec-row"><dt>Role</dt><dd>${esc(isSeller ? "Seller" : isAdmin ? "Admin" : "Buyer")}</dd></div>
          ${u.storeName ? `<div class="spec-row"><dt>Store</dt><dd>${esc(u.storeName)}</dd></div>` : ""}
          <div class="spec-row"><dt>City</dt><dd>${esc(u.city || "—")}</dd></div>
          <div class="spec-row"><dt>Joined</dt><dd>${esc(mpDate(u.createdAt || u.joinedAt))}</dd></div>
          <div class="spec-row"><dt>Orders</dt><dd>${esc(String(u.orders ?? "—"))}</dd></div>
          <div class="spec-row"><dt>Sales</dt><dd>${u.sales !== undefined && u.sales !== null ? esc(mpPrice(u.sales)) : "—"}</dd></div>
          ${isSeller ? `<div class="spec-row"><dt>Verification</dt><dd><span class="chip">${esc(VERIFY_LABEL[verifyStatus] || verifyStatus)}</span></dd></div>` : ""}
          <div class="spec-row"><dt>Status</dt><dd><span class="chip chip--${suspended ? "out_of_stock" : "in_stock"}">${esc(suspended ? "Suspended" : "Active")}</span></dd></div>
        </dl>
        ${isAdmin ? `<p class="field__hint">Admin accounts can't be suspended here.</p>` : `
        <div class="admin-actions">
          ${isSeller ? `
            ${verifyStatus !== "verified" ? `<button class="btn btn--primary btn--sm" type="button" data-mp-verify="${esc(u.id)}">Verify seller</button>` : ""}
            ${verifyStatus !== "rejected" ? `<button class="btn btn--secondary btn--sm" type="button" data-mp-verify-reject="${esc(u.id)}">Reject seller</button>` : ""}
          ` : ""}
          <button class="btn btn--secondary btn--sm" type="button" data-mp-suspend="${esc(u.id)}" data-mp-suspended="${suspended ? "0" : "1"}">${suspended ? "Reinstate account" : "Suspend account"}</button>
        </div>`}
      </aside>`;
  }

  async function verifySeller(id, status) {
    let note = "";
    if (status === "rejected") {
      note = window.prompt("Why is this seller rejected? (shown to the seller)", "");
      if (note === null) return;
    } else if (!window.confirm("Mark this seller as verified? They can start selling immediately.")) {
      return;
    }
    try {
      await Api.patch(`/marketplace/admin/sellers/${encodeURIComponent(id)}/verification`, { status, note: note.trim() });
      UI.notify(status === "verified" ? "Seller verified." : "Seller rejected.", "success");
      await mpLoad("users");
      state.mp.userDetail = state.mp.users.find((u) => String(u.id) === String(id)) || state.mp.userDetail;
      render();
    } catch (error) {
      fail(error, "We couldn't update that seller. Please try again.");
    }
  }

  async function toggleSuspend(id, suspend) {
    let reason = "";
    if (suspend) {
      reason = window.prompt("Reason for suspending this account? (recorded in the audit log)", "");
      if (reason === null) return;
    } else if (!window.confirm("Reinstate this account?")) {
      return;
    }
    try {
      await Api.patch(`/marketplace/admin/users/${encodeURIComponent(id)}/suspend`, { suspended: suspend, reason: reason.trim() });
      UI.notify(suspend ? "Account suspended." : "Account reinstated.", "success");
      await mpLoad("users");
      state.mp.userDetail = state.mp.users.find((u) => String(u.id) === String(id)) || state.mp.userDetail;
      render();
    } catch (error) {
      fail(error, "We couldn't update that account. Please try again.");
    }
  }

  /* ---- Listings moderation ---- */

  async function renderMpListings(view) {
    view.innerHTML = `<p class="admin__note">Loading listings…</p>`;
    if (!(await mpLoad("listings"))) {
      view.innerHTML = mpUnavailable("Listings moderation");
      return;
    }
    const listings = state.mp.listings;
    view.innerHTML = `
      <div class="admin__bar">
        <div class="admin-inline">
          <label class="visually-hidden" for="mp-listing-status">Listing status</label>
          <select class="select" id="mp-listing-status" data-mp-listing-status>
            ${[["pending", "Pending review"], ["live", "Live"], ["rejected", "Rejected"]].map(([value, label]) => `<option value="${value}"${state.mp.listingStatus === value ? " selected" : ""}>${label}</option>`).join("")}
          </select>
        </div>
      </div>
      <p class="admin__note">${listings.length} ${esc(state.mp.listingStatus)} listing${listings.length === 1 ? "" : "s"}.</p>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th><span class="visually-hidden">Photo</span></th><th>Listing</th><th>Seller</th><th>Price</th><th>3D status</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            ${listings.length ? listings.map((p) => `
              <tr>
                <td>${p.image ? `<img class="admin-table__thumb" src="${esc(p.image)}" alt="" loading="lazy" width="48" height="48" />` : ""}</td>
                <td><span class="admin-table__name">${esc(p.title || p.name || "Untitled")}</span><span class="admin-table__id">${esc(p.id || "")}</span></td>
                <td>${esc(p.sellerName || p.seller?.name || p.storeName || "—")}<span class="admin-table__id">${esc(p.seller?.storeName || "")}</span></td>
                <td>${p.price !== undefined && p.price !== null ? esc(mpPrice(p.price)) : "—"}</td>
                <td><span class="chip">${esc(p.model3dStatus || p.modelStatus || (p.model ? "Has 3D" : "No 3D"))}</span></td>
                <td class="admin-table__actions">
                  <button class="btn btn--primary btn--sm" type="button" data-mp-approve="${esc(p.id)}">Approve</button>
                  <button class="btn btn--secondary btn--sm" type="button" data-mp-reject="${esc(p.id)}">Reject</button>
                  <button class="btn btn--secondary btn--sm" type="button" data-mp-changes="${esc(p.id)}">Request changes</button>
                </td>
              </tr>`).join("") : `<tr><td colspan="6" class="admin-empty">Nothing in this queue.</td></tr>`}
          </tbody>
        </table>
      </div>`;
  }

  async function moderateListing(id, status, reason) {
    try {
      await Api.patch(`/marketplace/admin/listings/${encodeURIComponent(id)}/moderate`, { status, reason });
      UI.notify(status === "live" ? "Listing approved." : "Listing updated.", "success");
      await mpLoad("listings");
      render();
    } catch (error) {
      fail(error, "We couldn't update that listing. Please try again.");
    }
  }

  /* ---- Orders ---- */

  async function renderMpOrders(view) {
    view.innerHTML = `<p class="admin__note">Loading orders…</p>`;
    if (!(await mpLoad("orders"))) {
      view.innerHTML = mpUnavailable("Orders");
      return;
    }
    const orders = state.mp.orders;
    const total = state.mp.ordersTotal;
    const pageSize = state.mp.ordersPageSize;
    const page = state.mp.ordersPage;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    view.innerHTML = `
      <p class="admin__note">${total} order${total === 1 ? "" : "s"} total · showing page ${page} of ${pages}. Statuses run Placed → Confirmed → Out for delivery → Delivered → Review requested.</p>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Order</th><th>Buyer</th><th>Seller</th><th>Items</th><th>Status</th><th>Payment</th><th>Total</th><th>Commission</th></tr></thead>
          <tbody>
            ${orders.length ? orders.map((o) => `
              <tr>
                <td><span class="admin-table__name">${esc(o.orderNumber || o.number || o.id)}</span><span class="admin-table__id">${esc(mpDate(o.createdAt))}</span></td>
                <td>${esc(o.buyerName || o.buyer?.name || "—")}</td>
                <td>${esc(o.sellerStoreName || o.sellerName || o.seller?.name || "—")}</td>
                <td>${esc(String(o.itemCount ?? "—"))}</td>
                <td><span class="chip">${esc(o.status || "—")}</span></td>
                <td>${esc(o.paymentMethod || o.payment || "—")}</td>
                <td>${o.total !== undefined && o.total !== null ? esc(mpPrice(o.total)) : "—"}</td>
                <td>${o.commission !== undefined && o.commission !== null ? esc(mpPrice(o.commission)) : "—"}</td>
              </tr>`).join("") : `<tr><td colspan="8" class="admin-empty">No orders yet.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="admin-actions">
        <button class="btn btn--secondary btn--sm" type="button" data-mp-orders-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Previous</button>
        <button class="btn btn--secondary btn--sm" type="button" data-mp-orders-page="${page + 1}" ${page >= pages ? "disabled" : ""}>Next</button>
      </div>`;
  }

  /* ---- Commission & plans ---- */

  const mpNum = (input, fallback) => {
    const value = Number(input.value);
    return Number.isFinite(value) ? value : fallback;
  };

  async function renderMpCommission(view) {
    view.innerHTML = `<p class="admin__note">Loading settings…</p>`;
    if (!(await mpLoad("settings"))) {
      view.innerHTML = mpUnavailable("Commission & plans");
      return;
    }
    const s = state.mp.settings || {};
    const plans = s.plans || {};
    const plan = (key, defaults) => ({ ...(defaults || {}), ...(plans[key] || {}) });
    const basic = plan("basic", { price: 0, listingLimit: 3, conversions: 3 });
    const pro = plan("pro", { price: 3000, listingLimit: null, conversions: 10 });
    const premium = plan("premium", { price: 8000, listingLimit: null, conversions: null });
    const planFields = (key, p) => `
      <div class="field">
        <label class="field__label" for="mp-plan-${key}-price">${key === "basic" ? "Basic" : key === "pro" ? "Pro" : "Premium"} price (PKR / month)</label>
        <div class="field__control"><input class="input" id="mp-plan-${key}-price" name="plan-${key}-price" type="number" min="0" step="1" value="${p.price ?? ""}" /></div>
      </div>
      <div class="field">
        <label class="field__label" for="mp-plan-${key}-listings">${key === "basic" ? "Basic" : key === "pro" ? "Pro" : "Premium"} listing limit</label>
        <div class="field__control"><input class="input" id="mp-plan-${key}-listings" name="plan-${key}-listings" type="number" min="0" step="1" value="${p.listingLimit ?? ""}" placeholder="Unlimited" /></div>
        <p class="field__hint">Leave blank for unlimited.</p>
      </div>
      <div class="field">
        <label class="field__label" for="mp-plan-${key}-conversions">${key === "basic" ? "Basic" : key === "pro" ? "Pro" : "Premium"} photo-to-3D allowance / month</label>
        <div class="field__control"><input class="input" id="mp-plan-${key}-conversions" name="plan-${key}-conversions" type="number" min="0" step="1" value="${p.conversions ?? ""}" placeholder="Unlimited" /></div>
        <p class="field__hint">Leave blank for unlimited.</p>
      </div>`;
    view.innerHTML = `
      <form class="admin-form" data-mp-settings-form novalidate>
        <section class="admin-card" aria-labelledby="mp-comm-title">
          <h2 class="admin-card__title" id="mp-comm-title">Commission &amp; free allowances</h2>
          <p class="admin__note">${s.launchFree ? `Launch period is <strong>active until ${esc(s.launchFreeUntil || "")}</strong> — no commission or fees are charged, and subscriptions are free.` : "Charges are live. Commission is applied after a seller's free sales, and plans/promotions are billed to the wallet."} Free sales and the Basic active listings are separate counters.</p>
          <div class="admin-grid">
            <div class="field">
              <label class="field__label" for="mp-launch-until">Free launch period ends</label>
              <div class="field__control"><input class="input" id="mp-launch-until" name="launchFreeUntil" type="date" value="${esc(s.launchFreeUntil || "")}" /></div>
              <p class="field__hint">Until this date nothing is charged to sellers or buyers. Set a past date to start charging.</p>
            </div>
            <div class="field">
              <label class="field__label" for="mp-commission">Commission rate (%)</label>
              <div class="field__control"><input class="input" id="mp-commission" name="commissionRate" type="number" min="0" max="100" step="0.5" value="${s.commissionRate ?? 7}" required /></div>
            </div>
            <div class="field">
              <label class="field__label" for="mp-free-sales">Free sales before commission</label>
              <div class="field__control"><input class="input" id="mp-free-sales" name="freeSales" type="number" min="0" step="1" value="${s.freeSales ?? 3}" required /></div>
            </div>
            <div class="field">
              <label class="field__label" for="mp-free-listings">Free active listings (Basic)</label>
              <div class="field__control"><input class="input" id="mp-free-listings" name="freeListings" type="number" min="0" step="1" value="${s.freeListings ?? 3}" required /></div>
            </div>
            <div class="field">
              <label class="field__label" for="mp-free-conv">Free photo-to-3D conversions</label>
              <div class="field__control"><input class="input" id="mp-free-conv" name="freeConversions" type="number" min="0" step="1" value="${s.freeConversions ?? 3}" required /></div>
            </div>
            <div class="field">
              <label class="field__label" for="mp-conv-price">Photo-to-3D price after free ones (PKR / model)</label>
              <div class="field__control"><input class="input" id="mp-conv-price" name="conversionPrice" type="number" min="0" step="1" value="${s.conversionPrice ?? 1000}" required /></div>
            </div>
          </div>
        </section>
        <section class="admin-card" aria-labelledby="mp-plans-title">
          <h2 class="admin-card__title" id="mp-plans-title">Plans</h2>
          <p class="admin__note">Basic Free · Pro ${esc(mpPrice(3000))}/month · Premium ${esc(mpPrice(8000))}/month. Top Seller is earned, never bought.</p>
          <div class="admin-grid">
            ${planFields("basic", basic)}
            ${planFields("pro", pro)}
            ${planFields("premium", premium)}
          </div>
        </section>
        <section class="admin-card" aria-labelledby="mp-promo-title">
          <h2 class="admin-card__title" id="mp-promo-title">Promotion pricing</h2>
          <p class="admin__note">Promoted listings are always labelled as promoted on the storefront.</p>
          <div class="admin-grid">
            <div class="field">
              <label class="field__label" for="mp-boosted">Boosted listing (PKR / 7 days)</label>
              <div class="field__control"><input class="input" id="mp-boosted" name="boostedPrice" type="number" min="0" step="1" value="${s.boostedPrice ?? 1500}" required /></div>
            </div>
            <div class="field">
              <label class="field__label" for="mp-featured">Featured listing (PKR / 7 days)</label>
              <div class="field__control"><input class="input" id="mp-featured" name="featuredPrice" type="number" min="0" step="1" value="${s.featuredPrice ?? 3000}" required /></div>
            </div>
          </div>
        </section>
        <div class="admin-actions">
          <button class="btn btn--primary" type="submit">Save settings</button>
        </div>
      </form>`;
  }

  async function saveMpSettings(form) {
    const planValues = (key) => {
      const price = mpNum(form.elements[`plan-${key}-price`], null);
      const listings = form.elements[`plan-${key}-listings`].value.trim();
      const conversions = form.elements[`plan-${key}-conversions`].value.trim();
      return { price, listingLimit: listings === "" ? null : Number(listings), conversions: conversions === "" ? null : Number(conversions) };
    };
    const body = {
      commissionRate: mpNum(form.elements.commissionRate, 7),
      freeSales: mpNum(form.elements.freeSales, 3),
      freeListings: mpNum(form.elements.freeListings, 3),
      freeConversions: mpNum(form.elements.freeConversions, 3),
      conversionPrice: mpNum(form.elements.conversionPrice, 1000),
      boostedPrice: mpNum(form.elements.boostedPrice, 1500),
      featuredPrice: mpNum(form.elements.featuredPrice, 3000),
      plans: { basic: planValues("basic"), pro: planValues("pro"), premium: planValues("premium") },
    };
    if (form.elements.launchFreeUntil) body.launchFreeUntil = form.elements.launchFreeUntil.value;
    try {
      state.mp.settings = await Api.put("/marketplace/admin/settings", body);
      UI.notify("Marketplace settings saved.", "success");
      render();
    } catch (error) {
      fail(error, "We couldn't save those settings. Please try again.");
    }
  }

  /* ---- Disputes ---- */

  async function renderMpDisputes(view) {
    view.innerHTML = `<p class="admin__note">Loading disputes…</p>`;
    if (!(await mpLoad("disputes"))) {
      view.innerHTML = mpUnavailable("Disputes");
      return;
    }
    const disputes = state.mp.disputes;
    view.innerHTML = `
      <p class="admin__note">${disputes.length} dispute${disputes.length === 1 ? "" : "s"}.</p>
      ${disputes.length ? disputes.map((d) => `
        <section class="admin-card" aria-label="Dispute ${esc(d.orderNumber || d.id)}">
          <h2 class="admin-card__title">Order ${esc(d.orderNumber || d.id)}</h2>
          <p class="section-text"><strong>${esc(d.buyerName || "Buyer")}</strong> vs <strong>${esc(d.sellerName || "Seller")}</strong></p>
          <p class="section-text">${esc(d.reason || "No reason given.")}</p>
          ${d.chatExcerpt ? `<p class="caption-text">From the chat: “${esc(d.chatExcerpt)}”</p>` : ""}
          <p><span class="chip">${esc(d.status || "open")}</span></p>
          <div class="admin-actions">
            <button class="btn btn--primary btn--sm" type="button" data-mp-dispute="${esc(d.id)}" data-mp-action="refund">Refund buyer</button>
            <button class="btn btn--secondary btn--sm" type="button" data-mp-dispute="${esc(d.id)}" data-mp-action="release">Release to seller</button>
            <button class="btn btn--secondary btn--sm" type="button" data-mp-dispute="${esc(d.id)}" data-mp-action="partial">Partial refund</button>
            <button class="btn btn--secondary btn--sm" type="button" data-mp-dispute="${esc(d.id)}" data-mp-action="message">Message both parties</button>
          </div>
        </section>`).join("") : `<div class="admin-card"><p class="admin__note">No open disputes. Good news.</p></div>`}`;
  }

  async function resolveDispute(id, action) {
    let resolution = "";
    if (action === "partial") {
      resolution = window.prompt("Partial refund — how much, and why? (in PKR)", "");
      if (resolution === null) return;
    } else if (action === "message") {
      resolution = window.prompt("Message to send to both buyer and seller:", "");
      if (resolution === null || !resolution.trim()) return;
    } else if (!window.confirm(`Resolve this dispute by ${action === "refund" ? "refunding the buyer" : "releasing payment to the seller"}?`)) {
      return;
    }
    try {
      await Api.post(`/marketplace/admin/disputes/${encodeURIComponent(id)}/resolve`, { action, resolution });
      UI.notify("Dispute resolved.", "success");
      await mpLoad("disputes");
      render();
    } catch (error) {
      fail(error, "We couldn't resolve that dispute. Please try again.");
    }
  }

  /* ---- Delivery partners (Phase 1: seller self-delivery) ---- */

  async function renderMpDelivery(view) {
    await mpLoad("partners");
    const fromApi = state.mp.partners;
    const partners = fromApi.length
      ? fromApi
      : [
          { name: "TCS", status: "coming_soon" },
          { name: "Leopards Courier", status: "coming_soon" },
          { name: "Local Lahore Movers", status: "coming_soon" },
        ];
    view.innerHTML = `
      <p class="admin__note">Phase 1 is seller self-delivery. Partner delivery will appear as a checkout option when enabled.</p>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Partner</th><th>Status</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            ${partners.map((p) => `
              <tr>
                <td><span class="admin-table__name">${esc(p.name)}</span></td>
                <td><span class="chip">${esc(p.status === "coming_soon" ? "Coming soon — not active" : p.status)}</span></td>
                <td class="admin-table__actions">
                  <button class="btn btn--secondary btn--sm" type="button" disabled aria-disabled="true">Add partner</button>
                  <button class="btn btn--secondary btn--sm" type="button" disabled aria-disabled="true">Configure</button>
                </td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  }

  /* ---- Reports + client-side CSV ---- */

  function mpCsvDownload(filename, rows) {
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function renderMpReports(view) {
    view.innerHTML = `<p class="admin__note">Loading reports…</p>`;
    if (!(await mpLoad("reports"))) {
      view.innerHTML = mpUnavailable("Reports");
      return;
    }
    const r = state.mp.reports || {};
    const trend = Array.isArray(r.trend) ? r.trend : [];
    const byCategory = Array.isArray(r.byCategory) ? r.byCategory : [];
    const topSellers = Array.isArray(r.topSellers) ? r.topSellers : [];
    const payouts = Array.isArray(r.payouts) ? r.payouts : [];
    const statusBreakdown = Array.isArray(r.orderStatusBreakdown) ? r.orderStatusBreakdown : [];
    const maxCategory = Math.max(1, ...byCategory.map((c) => Number(c.sales) || 0));
    const maxStatus = Math.max(1, ...statusBreakdown.map((s) => Number(s.count) || 0));
    const rangeLabel = esc(r.range?.label || "");
    view.innerHTML = `
      ${mpRangeSelect()}
      <p class="admin__note">Showing <strong>${rangeLabel}</strong>. ${esc(String(r.cancelledCount ?? 0))} cancelled order(s) excluded from totals.</p>
      <div class="mp-stats">
        <div class="mp-stat"><p class="mp-stat__value">${esc(mpPrice(r.salesTotal ?? 0))}</p><p class="mp-stat__label">Gross sales</p>${mpDelta(r.deltas?.sales)}</div>
        <div class="mp-stat"><p class="mp-stat__value">${esc(mpPrice(r.commissionTotal ?? 0))}</p><p class="mp-stat__label">Commission earned</p>${mpDelta(r.deltas?.commission)}</div>
        <div class="mp-stat"><p class="mp-stat__value">${esc(String(r.ordersCount ?? 0))}</p><p class="mp-stat__label">Orders</p>${mpDelta(r.deltas?.orders)}</div>
        <div class="mp-stat"><p class="mp-stat__value">${esc(`${r.takeRate ?? 0}%`)}</p><p class="mp-stat__label">Take rate</p></div>
      </div>

      <section class="admin-card" aria-labelledby="mp-rep-trend">
        <h2 class="admin-card__title" id="mp-rep-trend">Sales trend</h2>
        ${mpTrendChart(trend)}
      </section>

      <section class="admin-card" aria-labelledby="mp-rep-status">
        <h2 class="admin-card__title" id="mp-rep-status">Orders by status</h2>
        ${statusBreakdown.length
          ? `<div class="mp-bars">${statusBreakdown.map((s) => {
              const width = Math.round((Number(s.count) / maxStatus) * 100);
              return `<div class="mp-bar-row"><span>${esc(String(s.status).replaceAll("_", " "))}</span><span class="mp-bar"><span style="width:${width}%"></span></span><span class="mp-bar-row__value">${esc(String(s.count))}</span></div>`;
            }).join("")}</div>`
          : `<p class="admin__note">No orders in this period.</p>`}
      </section>

      <section class="admin-card" aria-labelledby="mp-rep-cat">
        <h2 class="admin-card__title" id="mp-rep-cat">Sales by category</h2>
        ${byCategory.length
          ? `<div class="mp-bars">${byCategory.map((c) => {
              const value = Number(c.sales) || 0;
              const width = Math.round((value / maxCategory) * 100);
              return `<div class="mp-bar-row"><span>${esc(c.category || "Other")}</span><span class="mp-bar"><span style="width:${width}%"></span></span><span class="mp-bar-row__value">${esc(mpPrice(value))}</span></div>`;
            }).join("")}</div>`
          : `<p class="admin__note">No category sales in this period.</p>`}
      </section>

      <section class="admin-card" aria-labelledby="mp-rep-top">
        <h2 class="admin-card__title" id="mp-rep-top">Top sellers</h2>
        ${topSellers.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Seller</th><th>Sales</th><th>Commission</th><th>Orders</th></tr></thead><tbody>
            ${topSellers.map((s) => `<tr><td><span class="admin-table__name">${esc(s.storeName || s.name || "Seller")}</span><span class="admin-table__id">${esc(s.name || "")}</span></td><td>${esc(mpPrice(s.sales))}</td><td>${esc(mpPrice(s.commission))}</td><td>${esc(String(s.orders ?? 0))}</td></tr>`).join("")}
            </tbody></table></div>`
          : `<p class="admin__note">No seller sales in this period.</p>`}
      </section>

      <section class="admin-card" aria-labelledby="mp-rep-payouts">
        <h2 class="admin-card__title" id="mp-rep-payouts">Seller payouts</h2>
        <p class="admin__note">Net payout is the amount owed to each seller after commission for ${rangeLabel}.</p>
        ${payouts.length
          ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Seller</th><th>Gross sales</th><th>Commission</th><th>Net payout</th><th>Orders</th></tr></thead><tbody>
            ${payouts.map((p) => `<tr><td><span class="admin-table__name">${esc(p.storeName || p.name || "Seller")}</span><span class="admin-table__id">${esc(p.name || "")}</span></td><td>${esc(mpPrice(p.sales))}</td><td>${esc(mpPrice(p.commission))}</td><td>${esc(mpPrice(p.payout))}</td><td>${esc(String(p.orders ?? 0))}</td></tr>`).join("")}
            </tbody></table></div>`
          : `<p class="admin__note">No payouts in this period.</p>`}
      </section>

      <div class="admin-actions">
        <button class="btn btn--secondary btn--sm" type="button" data-mp-csv="sales">Download sales CSV</button>
        <button class="btn btn--secondary btn--sm" type="button" data-mp-csv="commission">Download commission CSV</button>
        <button class="btn btn--secondary btn--sm" type="button" data-mp-csv="sellers">Download payouts CSV</button>
      </div>`;
  }

  function downloadMpCsv(kind) {
    const r = state.mp.reports || {};
    const trend = Array.isArray(r.trend) ? r.trend : [];
    const payouts = Array.isArray(r.payouts) ? r.payouts : [];
    let rows = [];
    let filename = "furnora-report.csv";
    if (kind === "sales") {
      filename = "furnora-sales-report.csv";
      rows = [["Date", "Orders", "Gross sales (PKR)", "Commission (PKR)"]];
      trend.forEach((t) => rows.push([t.date ? new Date(t.date).toISOString().slice(0, 10) : "", t.orders ?? 0, t.sales ?? 0, t.commission ?? 0]));
    } else if (kind === "commission") {
      filename = "furnora-commission-report.csv";
      rows = [["Seller", "Store", "Gross sales (PKR)", "Commission (PKR)", "Net payout (PKR)", "Orders"]];
      payouts.forEach((p) => rows.push([p.name || "", p.storeName || "", p.sales ?? 0, p.commission ?? 0, p.payout ?? 0, p.orders ?? 0]));
    } else {
      filename = "furnora-seller-payouts.csv";
      rows = [["Seller", "Store", "Rating", "Reviews", "Orders", "Gross sales (PKR)", "Commission (PKR)", "Net payout (PKR)"]];
      payouts.forEach((p) => rows.push([p.name || "", p.storeName || "", p.rating ?? 0, p.reviews ?? 0, p.orders ?? 0, p.sales ?? 0, p.commission ?? 0, p.payout ?? 0]));
    }
    mpCsvDownload(filename, rows);
    UI.notify("Report downloaded.", "success");
  }

  /* Marketplace tab event handling (called from the existing handlers below). */

  async function onMpClick(event) {
    const t = event.target;

    const userButton = t.closest("[data-mp-user]");
    if (userButton) {
      state.mp.userDetail = state.mp.users.find((u) => String(u.id) === String(userButton.dataset.mpUser)) || null;
      return render();
    }
    if (t.closest("[data-mp-user-close]")) {
      state.mp.userDetail = null;
      return render();
    }

    const goto = t.closest("[data-mp-goto]");
    if (goto) {
      const tab = goto.dataset.mpGoto;
      state.editor = null;
      state.tab = tab;
      if (isMpTab(tab)) return render();
      await Promise.all([loadTaxonomy(), loadProducts()]);
      return render();
    }

    const ordersPage = t.closest("[data-mp-orders-page]");
    if (ordersPage) {
      const page = Number(ordersPage.dataset.mpOrdersPage);
      if (!Number.isFinite(page) || page < 1) return;
      state.mp.ordersPage = page;
      return render();
    }

    const verify = t.closest("[data-mp-verify]");
    if (verify) return verifySeller(verify.dataset.mpVerify, "verified");
    const verifyReject = t.closest("[data-mp-verify-reject]");
    if (verifyReject) return verifySeller(verifyReject.dataset.mpVerifyReject, "rejected");

    const suspend = t.closest("[data-mp-suspend]");
    if (suspend) return toggleSuspend(suspend.dataset.mpSuspend, suspend.dataset.mpSuspended === "1");

    const approve = t.closest("[data-mp-approve]");
    if (approve) return moderateListing(approve.dataset.mpApprove, "live", "");
    const reject = t.closest("[data-mp-reject]");
    if (reject) {
      const reason = window.prompt("Why is this listing rejected?", "");
      if (reason === null) return;
      return moderateListing(reject.dataset.mpReject, "rejected", reason.trim());
    }
    const changes = t.closest("[data-mp-changes]");
    if (changes) {
      const reason = window.prompt("What should the seller change?", "");
      if (reason === null || !reason.trim()) return;
      return moderateListing(changes.dataset.mpChanges, "rejected", `Changes requested: ${reason.trim()}`);
    }

    const dispute = t.closest("[data-mp-dispute]");
    if (dispute) return resolveDispute(dispute.dataset.mpDispute, dispute.dataset.mpAction);

    const csv = t.closest("[data-mp-csv]");
    if (csv) {
      downloadMpCsv(csv.dataset.mpCsv);
      return true;
    }
    return false;
  }

  function onMpInput(event) {
    const t = event.target;
    if (t.matches("[data-mp-user-q]")) {
      state.mp.userQuery = t.value;
      const body = $("[data-admin-view] tbody");
      if (body && state.tab === "users") {
        /* Re-render only the table body so the search box keeps focus. */
        const users = filteredMpUsers();
        body.innerHTML = users.length ? users.map((u) => `
          <tr>
            <td><span class="admin-table__name">${esc(u.name || "—")}</span><span class="admin-table__id">${esc(u.email || "")}${u.storeName ? ` · ${esc(u.storeName)}` : ""}</span></td>
            <td>${esc(u.isSeller || u.role === "seller" ? "Seller" : u.role === "admin" ? "Admin" : "Buyer")}</td>
            <td>${esc(u.city || "—")}</td>
            <td>${esc(mpDate(u.createdAt || u.joinedAt))}</td>
            <td>${esc(String(u.orders ?? "—"))} / ${u.sales !== undefined && u.sales !== null ? esc(mpPrice(u.sales)) : "—"}</td>
            <td><span class="chip chip--${u.status === "suspended" ? "out_of_stock" : "in_stock"}">${esc(u.status === "suspended" ? "Suspended" : "Active")}</span></td>
            <td class="admin-table__actions"><button class="btn btn--secondary btn--sm" type="button" data-mp-user="${esc(u.id)}">View</button></td>
          </tr>`).join("") : `<tr><td colspan="7" class="admin-empty">No users match.</td></tr>`;
      }
      return true;
    }
    return false;
  }

  function onMpChange(event) {
    const t = event.target;
    if (t.matches("[data-mp-listing-status]")) {
      state.mp.listingStatus = t.value;
      render();
      return true;
    }
    if (t.matches("[data-mp-range]")) {
      state.mp.reportsRange = t.value;
      render();
      return true;
    }
    return false;
  }

  /* ======================================================================
     Event delegation
     ====================================================================== */

  async function onClick(event) {
    const t = event.target;

    const tab = t.closest("[data-admin-tab]");
    if (tab) {
      if (tab.dataset.adminTab === state.tab || !canLeave()) return;
      stopPolling();
      state.editor = null;
      state.tab = tab.dataset.adminTab;
      if (isMpTab(state.tab)) return render();
      await Promise.all([loadTaxonomy(), loadProducts()]); // counts may have changed since the tab was last shown
      return render();
    }

    if (isMpTab(state.tab) && (await onMpClick(event))) return;

    if (t.closest("[data-new-product]")) {
      if (!await Promise.resolve(canLeave())) return;
      return openEditor(blankProduct(), { isNew: true });
    }
    if (t.closest("[data-close-editor]")) return canLeave() && closeEditor();

    const edit = t.closest("[data-edit]");
    if (edit) return openEditor(state.products.find((p) => p.id === edit.dataset.edit));

    const dup = t.closest("[data-duplicate]");
    if (dup) {
      const source = state.products.find((p) => p.id === dup.dataset.duplicate);
      let id = `${source.id}-copy`;
      for (let n = 2; state.products.some((p) => p.id === id); n += 1) id = `${source.id}-copy-${n}`;
      // A copy shares the photo and model files; it starts as a fresh, unsaved product.
      return openEditor({ ...structuredClone(source), id, name: `${source.name} (copy)`, rating: 0, reviews: 0, added: new Date().toISOString().slice(0, 10) }, { isNew: true, idTouched: true });
    }

    const del = t.closest("[data-delete-product]");
    if (del) {
      const product = state.products.find((p) => p.id === del.dataset.deleteProduct);
      if (!window.confirm(`Delete “${product.name}”? It is removed from the shop and from every cart and wishlist. This can't be undone.`)) return;
      try {
        await Api.delete(`/admin/products/${encodeURIComponent(product.id)}`);
        await Promise.all([loadProducts(), loadTaxonomy()]);
        UI.notify("Product deleted.", "success");
        refreshRows();
      } catch (error) {
        fail(error);
      }
      return;
    }

    if (t.closest("[data-save-stock]")) return saveStock();
    const retry = t.closest("[data-retry-job]");
    if (retry) return startConversion(retry.dataset.retryJob);

    if (t.closest("[data-remove-model]")) {
      state.editor.product.model = null;
      markDirty();
      renderModelCard();
      return UI.notify("3D model removed. Save to switch the storefront back to the photo.");
    }
    const convert = t.closest("[data-convert]");
    if (convert) {
      if (convert.getAttribute("aria-disabled") === "true") return UI.notify($("[data-convert-hint]").textContent);
      return startConversion(state.editor.product.id);
    }
    const zone = t.closest("[data-dropzone]");
    if (zone) return zone.parentElement.querySelector(`[data-file="${zone.dataset.dropzone}"]`)?.click();

    const rename = t.closest("[data-tax-rename]");
    if (rename) return renameTaxonomy(rename.dataset.taxRename);
    const taxDelete = t.closest("[data-tax-delete]");
    if (taxDelete) {
      const item = taxItems().find((entry) => entry.id === taxDelete.dataset.taxDelete);
      if (item.count === 0 && !window.confirm(`Delete “${item.label}”?`)) return;
      return deleteTaxonomy(item.id);
    }
    const confirmMove = t.closest("[data-reassign-confirm]");
    if (confirmMove) return deleteTaxonomy(confirmMove.dataset.reassignConfirm, $("[data-reassign-select]").value);
    if (t.closest("[data-reassign-cancel]")) return t.closest(".admin-reassign").remove();
  }

  function onInput(event) {
    const t = event.target;
    if (isMpTab(state.tab) && onMpInput(event)) return;
    if (t.matches("[data-filter-q]")) {
      state.filters.q = t.value;
      return refreshRows();
    }
    if (t.matches("[data-stock-input]")) return syncStockButton();
    if (!state.editor || !t.closest("[data-product-form]")) return;

    markDirty();
    if (t.name === "name" && state.editor.isNew && !state.editor.idTouched) {
      let slug = slugify(t.value);
      const base = slug;
      for (let n = 2; slug && state.products.some((p) => p.id === slug); n += 1) slug = `${base}-${n}`;
      $("#f-id").value = slug;
    }
    if (t.name === "id") state.editor.idTouched = true;
    if (t.matches("#f-cameraOrbit, #f-credit")) applyModelFields();
    readForm();
    if (t.name) setError(t.name, "");
    renderPreview();
  }

  function onChange(event) {
    const t = event.target;
    if (isMpTab(state.tab) && onMpChange(event)) return;
    if (t.matches("[data-filter-show]")) {
      state.filters.show = t.value;
      return refreshRows();
    }
    if (t.matches("[data-file]")) {
      handleFiles(t.dataset.file, t.files);
      t.value = "";
      return;
    }
    if (t.matches("[data-tax-file]")) return uploadTaxImage(t);
    if (t.matches("[data-model-flag]")) {
      applyModelFields();
      markDirty();
    } else if (state.editor && t.closest("[data-product-form]")) {
      readForm();
      renderPreview();
    }
  }

  async function uploadTaxImage(input) {
    const file = input.files[0];
    if (!file) return;
    const form = input.closest("form");
    try {
      const { path } = await Api.upload("/admin/uploads", await prepareImage(file));
      form.elements.image.value = path;
      form.querySelector("[data-tax-image-label]").textContent = "Image ready";
    } catch (error) {
      fail(error);
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    if (event.target.matches("[data-mp-settings-form]")) return saveMpSettings(event.target);
    if (event.target.matches("[data-product-form]")) return saveProduct();
    if (event.target.matches("[data-tax-form]")) return addTaxonomy(event.target);
  }

  function onKey(event) {
    if (!state.editor) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveProduct();
    } else if (event.key === "Escape" && !document.querySelector(".modal")) {
      if (canLeave()) closeEditor();
    }
  }

  return { init };
})();
