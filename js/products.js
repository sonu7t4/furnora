/* ==========================================================================
   Furnora — Product listings & product details
   Home featured grid, Shop catalogue (search / filter / sort via the API),
   Product details page and the full-screen 3D & AR viewer page.
   ========================================================================== */

const Products = (() => {
  function renderGrid(target, products, variant) {
    if (target) target.innerHTML = products.map((product, index) => UI.productCard(product, variant, index)).join("");
  }

  const currentId = () => new URLSearchParams(location.search).get("id");

  /* ---------------------------------------------------------------------
     Home
     --------------------------------------------------------------------- */

  async function initHome() {
    const homeCity = document.querySelector("[data-home-city]");
    if (homeCity) {
      homeCity.addEventListener("change", () => {
        location.href = `shop.html?city=${encodeURIComponent(homeCity.value)}`;
      });
    }

    // "Top Sellers in Lahore" — hidden entirely if the marketplace API is unavailable.
    const sellersWrap = document.querySelector("[data-top-sellers-wrap]");
    const sellersGrid = document.querySelector("[data-top-sellers-grid]");
    if (sellersWrap && sellersGrid && typeof Marketplace !== "undefined") {
      try {
        const sellers = (await Marketplace.getSellers()).filter((seller) => seller.topSeller || (seller.rating || 0) >= 4).slice(0, 4);
        if (sellers.length) {
          sellersGrid.innerHTML = sellers.map((seller) => Marketplace.sellerCardHTML(seller)).join("");
          sellersWrap.hidden = false;
        }
      } catch (error) {
        /* marketplace API unavailable: the strip stays hidden */
      }
    }

    const featured = document.querySelector("[data-featured-grid]");
    if (featured) {
      featured.innerHTML = UI.skeletonCards(4);
      try {
        renderGrid(featured, await Catalog.search({ sort: "top-rated", limit: 4 }));
      } catch (error) {
        featured.innerHTML = `<p class="catalog__error">${escapeHtml(error.message)}</p>`;
      }
    }

    const rooms = document.querySelector("[data-room-grid]");
    if (rooms) {
      rooms.innerHTML = Catalog.rooms
        .map(
          (room, index) => `
          <a class="room-card" href="shop.html?room=${room.id}" data-reveal style="--i:${index}">
            <span class="room-card__media"><img src="${room.image}" alt="${room.label} interior" loading="lazy" decoding="async" width="306" height="361" /></span>
            <span class="room-card__title">${room.label}${Icons.svg("arrow-up-right", "icon--sm")}</span>
          </a>`
        )
        .join("");
    }
  }

  /* ---------------------------------------------------------------------
     Shop — search, room, category, price range and sorting
     --------------------------------------------------------------------- */

  const shop = { q: "", room: "", category: "", min: "", max: "", sort: "newest", city: "Lahore", condition: "", material: "", minRating: "", has3d: false };
  let shopSeq = 0;

  function readShopParams() {
    const params = new URLSearchParams(location.search);
    shop.q = (params.get("q") || "").slice(0, 100);
    shop.room = Catalog.rooms.some((r) => r.id === params.get("room")) ? params.get("room") : "";
    shop.category = Catalog.categories.some((c) => c.id === params.get("category")) ? params.get("category") : "";
    // Older links used ?category=<room>; keep them working.
    if (!shop.room && !shop.category && Catalog.rooms.some((r) => r.id === params.get("category"))) shop.room = params.get("category");
    shop.min = /^\d+$/.test(params.get("min") || "") ? params.get("min") : "";
    shop.max = /^\d+$/.test(params.get("max") || "") ? params.get("max") : "";
    shop.sort = SORT_OPTIONS.some((o) => o.id === params.get("sort")) ? params.get("sort") : "newest";
    const cityParam = params.get("city");
    shop.city = typeof Marketplace !== "undefined" && Marketplace.CITIES.includes(cityParam) ? cityParam : "Lahore";
    shop.condition = params.get("condition") === "new" || params.get("condition") === "used" ? params.get("condition") : "";
    shop.material = ["Sheesham", "Walnut", "Oak", "Fabric", "Leather", "Metal"].includes(params.get("material")) ? params.get("material") : "";
    shop.minRating = params.get("minRating") === "4" ? "4" : "";
    shop.has3d = params.get("has3d") === "1";
  }

  async function initShop() {
    readShopParams();
    const page = document.querySelector("[data-shop-page]");
    const searchInput = page.querySelector("[data-shop-search-input]");
    const categorySelect = page.querySelector("[data-category-select]");
    const minInput = page.querySelector("[data-price-min]");
    const maxInput = page.querySelector("[data-price-max]");
    const roomChips = page.querySelector("[data-room-filters]");
    const citySelect = page.querySelector("[data-city-select]");
    const conditionSelect = page.querySelector("[data-condition-select]");
    const materialSelect = page.querySelector("[data-material-select]");
    const ratingSelect = page.querySelector("[data-rating-select]");
    const has3dInput = page.querySelector("[data-has3d]");

    const { min, max } = Catalog.priceRange;
    minInput.placeholder = String(min);
    maxInput.placeholder = String(max);

    roomChips.innerHTML = [{ id: "", label: "All" }, ...Catalog.rooms]
      .map((room) => `<button class="chip" type="button" data-room="${room.id}" aria-pressed="${room.id === shop.room}">${room.label}</button>`)
      .join("");
    categorySelect.innerHTML =
      `<option value="">All categories</option>` + Catalog.categories.map((c) => `<option value="${c.id}">${c.label}</option>`).join("");

    const syncControls = () => {
      searchInput.value = shop.q;
      categorySelect.value = shop.category;
      minInput.value = shop.min;
      maxInput.value = shop.max;
      if (citySelect) citySelect.value = shop.city;
      if (conditionSelect) conditionSelect.value = shop.condition;
      if (materialSelect) materialSelect.value = shop.material;
      if (ratingSelect) ratingSelect.value = shop.minRating;
      if (has3dInput) has3dInput.checked = shop.has3d;
      roomChips.querySelectorAll("[data-room]").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.room === shop.room)));
    };
    syncControls();
    citySelect?.addEventListener("change", () => { shop.city = citySelect.value; updateShop(); });
    conditionSelect?.addEventListener("change", () => { shop.condition = conditionSelect.value; updateShop(); });
    materialSelect?.addEventListener("change", () => { shop.material = materialSelect.value; updateShop(); });
    ratingSelect?.addEventListener("change", () => { shop.minRating = ratingSelect.value; updateShop(); });
    has3dInput?.addEventListener("change", () => { shop.has3d = has3dInput.checked; updateShop(); });

    roomChips.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-room]");
      if (!chip) return;
      shop.room = chip.dataset.room;
      syncControls();
      updateShop();
    });
    categorySelect.addEventListener("change", () => {
      shop.category = categorySelect.value;
      updateShop();
    });

    const debounced = (fn, wait) => {
      let timer;
      return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), wait);
      };
    };
    const onSearch = debounced(() => {
      shop.q = searchInput.value.trim();
      updateShop();
    }, 250);
    searchInput.addEventListener("input", onSearch);
    page.querySelector("[data-shop-search]").addEventListener("submit", (event) => {
      event.preventDefault();
      shop.q = searchInput.value.trim();
      updateShop();
    });

    const onPrice = debounced(() => {
      shop.min = minInput.value.replace(/\D/g, "");
      shop.max = maxInput.value.replace(/\D/g, "");
      updateShop();
    }, 400);
    minInput.addEventListener("input", onPrice);
    maxInput.addEventListener("input", onPrice);

    page.querySelectorAll("[data-clear-filters]").forEach((button) =>
      button.addEventListener("click", () => {
        Object.assign(shop, { q: "", room: "", category: "", min: "", max: "", city: "Lahore", condition: "", material: "", minRating: "", has3d: false });
        syncControls();
        updateShop();
      })
    );

    // Mobile: collapsible filter panel
    const toggle = page.querySelector("[data-filter-toggle]");
    const panel = page.querySelector("[data-filters]");
    toggle.addEventListener("click", () => {
      const open = !panel.classList.contains("is-open");
      panel.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
    });

    initSortDropdown();
    await updateShop();
  }

  function initSortDropdown() {
    const dropdown = document.querySelector("[data-sort]");
    const trigger = dropdown.querySelector("[data-sort-trigger]");
    const menu = dropdown.querySelector("[data-sort-menu]");

    menu.innerHTML = SORT_OPTIONS.map(
      (option) => `
        <li role="option" tabindex="-1" data-sort-option="${option.id}" aria-selected="${option.id === shop.sort}">
          ${option.label}${Icons.svg("check", "icon--sm")}
        </li>`
    ).join("");

    const setOpen = (open) => {
      dropdown.classList.toggle("is-open", open);
      trigger.setAttribute("aria-expanded", String(open));
      if (open) menu.querySelector('[aria-selected="true"]')?.focus();
    };

    trigger.addEventListener("click", () => setOpen(!dropdown.classList.contains("is-open")));
    menu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-sort-option]");
      if (option) choose(option.dataset.sortOption);
    });
    menu.addEventListener("keydown", (event) => {
      const options = [...menu.querySelectorAll("[data-sort-option]")];
      const index = options.indexOf(document.activeElement);
      if (event.key === "ArrowDown") options[Math.min(index + 1, options.length - 1)].focus();
      else if (event.key === "ArrowUp") options[Math.max(index - 1, 0)].focus();
      else if (event.key === "Enter" || event.key === " ") choose(document.activeElement.dataset.sortOption);
      else if (event.key === "Escape") {
        setOpen(false);
        trigger.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    });
    document.addEventListener("click", (event) => {
      if (!dropdown.contains(event.target)) setOpen(false);
    });

    function choose(id) {
      shop.sort = id;
      menu.querySelectorAll("[data-sort-option]").forEach((el) => el.setAttribute("aria-selected", String(el.dataset.sortOption === id)));
      setOpen(false);
      trigger.focus();
      updateShop();
    }
  }

  function activeFilterCount() {
    return [shop.room, shop.category, shop.min, shop.max, shop.condition, shop.material, shop.minRating, shop.has3d ? "3d" : "", shop.city !== "Lahore" ? shop.city : ""].filter(Boolean).length;
  }

  async function updateShop() {
    const seq = ++shopSeq;
    const grid = document.querySelector("[data-shop-grid]");
    const empty = document.querySelector("[data-shop-empty]");
    const end = document.querySelector("[data-catalog-end]");
    const count = document.querySelector("[data-product-count]");

    grid.setAttribute("aria-busy", "true");
    if (!grid.children.length) grid.innerHTML = UI.skeletonCards(8);

    let list;
    try {
      list = await Catalog.search({ q: shop.q, room: shop.room, category: shop.category, minPrice: shop.min, maxPrice: shop.max, sort: shop.sort, city: shop.city, condition: shop.condition, material: shop.material, minRating: shop.minRating, has3d: shop.has3d ? "1" : "" });
      // Seed catalogue rows carry no city yet: a default-Lahore filter that
      // returns nothing must not blank the shop. Only fall back for the
      // default city with no other filters active.
      if (!list.length && shop.city === "Lahore" && activeFilterCount() === 0 && !shop.q) {
        list = await Catalog.search({ q: shop.q, room: shop.room, category: shop.category, minPrice: shop.min, maxPrice: shop.max, sort: shop.sort, condition: shop.condition, material: shop.material, minRating: shop.minRating, has3d: shop.has3d ? "1" : "" });
      }
    } catch (error) {
      if (seq !== shopSeq) return;
      grid.innerHTML = "";
      grid.removeAttribute("aria-busy");
      empty.hidden = false;
      empty.querySelector("[data-empty-title]").textContent = "We couldn't load the collection.";
      empty.querySelector("[data-empty-text]").textContent = error.message;
      return;
    }
    if (seq !== shopSeq) return; // a newer filter change superseded this response

    grid.removeAttribute("aria-busy");
    renderGrid(grid, list);
    grid.classList.remove("is-updating");
    void grid.offsetWidth;
    grid.classList.add("is-updating");

    document.querySelector("[data-sort-label]").textContent = `Sort: ${SORT_OPTIONS.find((o) => o.id === shop.sort).label.replace("Price: ", "")}`;
    count.textContent = `${list.length} considered piece${list.length === 1 ? "" : "s"}`;

    const filters = activeFilterCount();
    document.querySelectorAll("[data-filter-badge]").forEach((el) => {
      el.textContent = filters;
      el.hidden = filters === 0;
    });
    document.querySelectorAll("[data-clear-filters]").forEach((el) => (el.hidden = !filters && !shop.q));

    const note = document.querySelector("[data-search-note]");
    note.hidden = !shop.q;
    note.querySelector("[data-search-term]").textContent = shop.q;

    empty.hidden = list.length > 0;
    if (!list.length) {
      empty.querySelector("[data-empty-title]").textContent = shop.q ? `No pieces match “${shop.q}”` : "No pieces match these filters";
      empty.querySelector("[data-empty-text]").textContent = "Try a different keyword, widen the price range, or browse another room.";
    }
    end.hidden = list.length === 0;
    end.textContent = `You’ve seen all ${list.length} piece${list.length === 1 ? "" : "s"}. Find the one that feels like you.`;

    const params = new URLSearchParams();
    if (shop.q) params.set("q", shop.q);
    if (shop.room) params.set("room", shop.room);
    if (shop.category) params.set("category", shop.category);
    if (shop.min) params.set("min", shop.min);
    if (shop.max) params.set("max", shop.max);
    if (shop.city && shop.city !== "Lahore") params.set("city", shop.city);
    if (shop.condition) params.set("condition", shop.condition);
    if (shop.material) params.set("material", shop.material);
    if (shop.minRating) params.set("minRating", shop.minRating);
    if (shop.has3d) params.set("has3d", "1");
    if (shop.sort !== "newest") params.set("sort", shop.sort);
    history.replaceState(null, "", `${location.pathname}${params.size ? "?" + params : ""}`);
  }

  /* ---------------------------------------------------------------------
     Product details
     --------------------------------------------------------------------- */

  /** Fetch the product for ?id=…; renders a friendly not-found state and returns null on failure. */
  async function loadProductOrNotFound(page) {
    try {
      return await Catalog.fetchProduct(currentId());
    } catch (error) {
      const main = document.getElementById("main");
      main.innerHTML = `
        <section class="container page-section not-found">
          <p class="eyebrow">${error.status === 404 ? "Not found" : "Something went wrong"}</p>
          <h1 class="page-title">${error.status === 404 ? "We couldn't find that piece." : "We couldn't load this piece."}</h1>
          <p class="section-text">${escapeHtml(error.message)}</p>
          <a class="btn btn--primary" href="shop.html">Back to the collection</a>
        </section>`;
      return null;
    }
  }

  /** Availability pill text. Only real data: the quantity comes from the database. */
  function stockLabel(product) {
    if (product.stock === "out_of_stock") return "Out of stock · notify me";
    if (product.stock === "low_stock") return `Only ${product.stockQty} left · arrives in 3 days`;
    return "In stock · arrives in 3 days";
  }

  /** "Notify me" exists only for out-of-stock pieces. Guests see it greyed out and are sent to sign in on click. */
  function initNotify(page, product) {
    const wrap = page.querySelector("[data-notify-wrap]");
    const button = wrap.querySelector("[data-notify]");
    const hint = wrap.querySelector("[data-notify-hint]");
    let pending = false;

    const sync = () => {
      const guest = !Notify.isAvailable();
      button.setAttribute("aria-disabled", String(guest || pending));
      button.classList.toggle("is-guest", guest);
      hint.textContent = guest ? "Sign in to get notified" : `We'll email ${Auth.user.email} when it's back.`;
    };
    wrap.hidden = false;
    sync();

    button.addEventListener("click", async () => {
      if (pending) return;
      if (!Notify.isAvailable()) return Notify.request(product.id); // redirects to sign-in, then back here
      pending = true;
      sync();
      await Notify.request(product.id);
      pending = false;
      sync();
    });
  }

  async function initProduct() {
    const page = document.querySelector("[data-product-page]");
    const data = await loadProductOrNotFound(page);
    if (!data) return;
    const { product, related } = data;
    const room = getRoom(product.room);
    const category = getCategory(product.category);
    const model = getProductModel(product);
    const state = { qty: 1, finish: product.finishes[0], viewer: null };

    document.title = `${product.name} — Furnora`;
    const fill = (name, value) => page.querySelectorAll(`[data-field="${name}"]`).forEach((el) => (el.textContent = value));
    fill("name", product.name);
    fill("eyebrow", `${room ? room.label : ""} / ${category ? category.label : product.type}`);
    fill("rating", `${product.rating} / 5 · ${product.reviews} reviews`);
    fill("price", formatPrice(product.price));
    fill("description", product.description);
    fill("dimensions", product.dimensions);
    fill("materials", product.materials);
    fill("short-name", product.shortName);
    page.querySelector("[data-stars]").setAttribute("aria-label", `Rated ${product.rating} out of 5`);

    // Specifications (+ 3D model attribution when the model needs crediting)
    const specs = [...product.specs];
    if (model && model.credit) specs.push(["3D model", model.credit]);
    page.querySelector("[data-specs]").innerHTML = specs.map(([label, value]) => `<div class="spec-row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");

    // Gallery: 3D studio view + room photograph
    const stage = page.querySelector("[data-gallery-stage]");
    const thumbs = page.querySelectorAll("[data-gallery-thumb]");
    page.querySelector('[data-gallery-thumb="studio"] img').src = product.image;
    page.querySelector('[data-gallery-thumb="room"] img').src = product.roomImage;
    page.querySelector("[data-room-image]").src = product.roomImage;
    const arLink = page.querySelector("[data-ar-link]");
    arLink.href = `ar-viewer.html?id=${product.id}`;
    arLink.hidden = !model;
    if (!model) page.querySelector('[data-gallery-thumb="studio"] .thumb__label').textContent = "Studio";

    ModelViewer.mount(stage, product, { badge: model ? "3D View" : null }).then((viewer) => (state.viewer = viewer));

    thumbs.forEach((thumb) =>
      thumb.addEventListener("click", () => {
        thumbs.forEach((el) => el.setAttribute("aria-pressed", String(el === thumb)));
        page.querySelector(".gallery__stage").classList.toggle("is-room", thumb.dataset.galleryThumb === "room");
      })
    );

    // Finish swatches
    const swatches = page.querySelector("[data-swatches]");
    const finishPicker = page.querySelector(".finish-picker");
    finishPicker.hidden = product.finishes.length < 2;
    swatches.innerHTML = product.finishes
      .map(
        (key) => `
        <button class="swatch" type="button" style="--swatch:${FINISHES[key].color}" data-finish="${key}" aria-pressed="${key === state.finish}" aria-label="${FINISHES[key].label}">
          ${Icons.svg("check", "icon--xs")}
        </button>`
      )
      .join("");
    fill("finish-names", product.finishes.map((key) => FINISHES[key].label).join(" · "));
    fill("finish", finishLabel(product, state.finish));

    swatches.addEventListener("click", (event) => {
      const swatch = event.target.closest("[data-finish]");
      if (!swatch) return;
      state.finish = swatch.dataset.finish;
      swatches.querySelectorAll("[data-finish]").forEach((el) => el.setAttribute("aria-pressed", String(el === swatch)));
      fill("finish", finishLabel(product, state.finish));
    });

    // Availability: badge, quantity cap and (out of stock only) the notify button
    const outOfStock = product.stock === "out_of_stock";
    const maxQty = outOfStock ? 1 : Math.min(10, product.stockQty);
    const stockBadge = page.querySelector("[data-stock]");
    stockBadge.textContent = stockLabel(product);
    stockBadge.classList.add(`stock-badge--${product.stock}`);
    stockBadge.hidden = false;

    // Quantity + add to cart
    const qtyControl = page.querySelector("[data-qty]");
    const addButton = page.querySelector("[data-add-product]");
    const syncQty = () => {
      qtyControl.querySelector("[data-qty-value]").textContent = state.qty;
      qtyControl.querySelector('[data-qty-step="-1"]').disabled = outOfStock || state.qty <= 1;
      qtyControl.querySelector('[data-qty-step="1"]').disabled = outOfStock || state.qty >= maxQty;
      addButton.textContent = outOfStock ? "Out of stock" : `Add to Cart — ${formatPrice(product.price * state.qty)}`;
    };
    qtyControl.addEventListener("click", (event) => {
      const step = event.target.closest("[data-qty-step]");
      if (!step) return;
      state.qty = Math.max(1, Math.min(maxQty, state.qty + Number(step.dataset.qtyStep)));
      syncQty();
    });
    syncQty();

    if (outOfStock) {
      qtyControl.setAttribute("aria-disabled", "true");
      addButton.setAttribute("aria-disabled", "true");
      addButton.classList.add("is-unavailable");
      initNotify(page, product);
    }

    addButton.addEventListener("click", async () => {
      if (outOfStock) return;
      addButton.disabled = true;
      const ok = await Store.addToCart(product.id, state.qty, state.finish);
      addButton.disabled = false;
      if (ok) {
        addButton.classList.add("is-added");
        setTimeout(() => addButton.classList.remove("is-added"), 900);
        UI.showAddedToCart(product.id, state.qty);
      }
    });

    const roomButton = page.querySelector("[data-view-room]");
    if (!model) roomButton.hidden = true;
    else if (!model.ar) roomButton.lastChild.textContent = "View in 3D";
    roomButton.addEventListener("click", () => ModelViewer.startAR(product, state.viewer));

    // Wishlist toggle
    const wishButton = page.querySelector("[data-product-save]");
    const syncSaved = () => {
      const saved = Store.isSaved(product.id);
      wishButton.setAttribute("aria-pressed", String(saved));
      wishButton.querySelector("span").textContent = saved ? "Saved to Wishlist" : "Add to Wishlist";
    };
    wishButton.addEventListener("click", () => {
      wishButton.classList.add("is-popping");
      wishButton.addEventListener("animationend", () => wishButton.classList.remove("is-popping"), { once: true });
      Store.toggleSaved(product.id);
    });
    document.addEventListener("store:change", syncSaved);
    syncSaved();

    renderGrid(page.querySelector("[data-related-grid]"), related);

    // Buy now: add to cart, then straight to checkout.
    const buyNow = page.querySelector("[data-buy-now]");
    buyNow?.addEventListener("click", async () => {
      if (outOfStock) return;
      buyNow.disabled = true;
      const ok = await Store.addToCart(product.id, state.qty, state.finish);
      buyNow.disabled = false;
      if (ok) location.href = "cart.html";
    });

    initMarketplaceProduct(page, product);
  }

  /* ---------------------------------------------------------------------
     Product page — marketplace seller card, delivery info, reviews
     --------------------------------------------------------------------- */

  async function initMarketplaceProduct(page, product) {
    const seller = product.seller;
    const section = page.querySelector("[data-mp-seller-section]");
    if (seller && section && typeof Marketplace !== "undefined") {
      section.hidden = false;
      page.querySelector("[data-mp-seller-card]").innerHTML = Marketplace.sellerCardHTML(seller);
      // The card's chat button needs the product context for the chat API.
      section.querySelectorAll("[data-mp-chat-seller]").forEach((button) => button.setAttribute("data-mp-chat-product", product.id));
      const delivery = page.querySelector("[data-mp-delivery]");
      const charge = formatPrice(product.deliveryCharge ?? 1500);
      const days = product.deliveryDays || seller.deliveryDays;
      delivery.textContent = `Delivered by seller · Delivery ${charge}${days ? ` · Delivery in ${days}` : ""}`;
      const condition = Marketplace.conditionLabel(product);
      const conditionEl = page.querySelector("[data-mp-condition]");
      if (conditionEl) conditionEl.textContent = [condition ? `Condition: ${condition}` : "", product.city ? `City: ${product.city}` : ""].filter(Boolean).join(" · ");
    }

    // Reviews
    const reviewsWrap = page.querySelector("[data-reviews-summary]");
    const reviewForm = page.querySelector("[data-review-form]");
    if (!reviewsWrap || typeof Marketplace === "undefined") return;
    const loadReviews = async () => {
      try {
        reviewsWrap.innerHTML = Marketplace.reviewsHTML(await Marketplace.getReviews(product.id));
      } catch (error) {
        reviewsWrap.innerHTML = `<p class="section-text">Reviews couldn't be loaded right now. Please try again later.</p>`;
      }
    };
    await loadReviews();
    reviewForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = reviewForm.querySelector("[data-review-message]");
      if (!Auth.isSignedIn) return Auth.redirectToLogin("review");
      const rating = Number(reviewForm.querySelector("[data-review-rating]").value);
      const text = reviewForm.querySelector("[data-review-text]").value.trim();
      const photos = reviewForm.querySelector("[data-review-photos]").value.split(/\n|,/).map((url) => url.trim()).filter(Boolean);
      if (!text) return;
      const button = reviewForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await Marketplace.postReview(product.id, { rating, text, photos });
        message.hidden = false;
        message.textContent = "Thank you — your review has been submitted.";
        reviewForm.querySelector("[data-review-text]").value = "";
        reviewForm.querySelector("[data-review-photos]").value = "";
        await loadReviews();
      } catch (error) {
        message.hidden = false;
        message.textContent = error.status === 403 ? "Only verified buyers can review this product." : error.message || "Couldn't submit your review. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }

  /* ---------------------------------------------------------------------
     Storefront page (storefront.html — bootstrapped from the page itself,
     because main.js has no entry for it)
     --------------------------------------------------------------------- */

  async function initStorefront() {
    const page = document.querySelector("[data-storefront-page]");
    if (!page) return;
    const id = new URLSearchParams(location.search).get("id");
    const banner = page.querySelector("[data-storefront-banner]");
    const grid = page.querySelector("[data-storefront-grid]");
    const empty = page.querySelector("[data-storefront-empty]");
    if (!id) {
      banner.innerHTML = `<p class="section-text">No seller selected. <a class="text-link" href="shop.html">Browse the collection</a>.</p>`;
      return;
    }
    let seller = null;
    let products = [];
    try {
      if (typeof Marketplace !== "undefined") {
        const data = await Marketplace.getSeller(id);
        seller = data.seller || data;
        products = data.products || [];
      }
    } catch (error) {
      banner.innerHTML = `<p class="section-text">We couldn't load this store right now. Please try again later.</p>`;
      return;
    }
    if (!seller) {
      banner.innerHTML = `<p class="section-text">We couldn't find that store. <a class="text-link" href="shop.html">Browse the collection</a>.</p>`;
      return;
    }
    document.title = `${seller.storeName || "Store"} — Furnora`;
    const rating = seller.rating != null ? Number(seller.rating).toFixed(1) : "—";
    banner.innerHTML = `
      <p class="eyebrow">Seller storefront</p>
      <h1 class="page-title">${escapeHtml(seller.storeName || "")} ${seller.verified ? "✓" : ""}</h1>
      <p class="mp-seller-line">${typeof Marketplace !== "undefined" ? Marketplace.stars(seller.rating) : ""} ${rating} · ${escapeHtml(seller.reviews ?? seller.reviewCount ?? 0)} reviews · ${escapeHtml(seller.sales ?? 0)} sales · ${escapeHtml(seller.city || "")}</p>
      <p class="mp-seller-line">${seller.topSeller ? "Top Seller · " : ""}${seller.responseTime ? `Responds ${escapeHtml(seller.responseTime)}` : ""}</p>
      <div class="button-row"><button class="btn btn--primary" type="button" data-mp-chat-seller="${escapeHtml(seller.id)}">Chat with seller</button></div>`;
    page.querySelector("[data-sf-about]").innerHTML = `
      <p class="section-text">City: ${escapeHtml(seller.city || "—")}</p>
      <p class="section-text">Phone: ${escapeHtml(seller.phone || "Shared in chat")}</p>
      <p class="section-text">Response time: ${escapeHtml(seller.responseTime || "—")}</p>
      <p class="section-text">${escapeHtml(seller.about || seller.description || "")}</p>`;
    try {
      if (!products.length) products = await Catalog.search({ sellerId: id });
    } catch (error) {
      /* listings stay empty below */
    }
    renderGrid(grid, products);
    if (products.length) banner.querySelector("[data-mp-chat-seller]")?.setAttribute("data-mp-chat-product", products[0].id);
    empty.hidden = products.length > 0;
    if (!products.length) empty.querySelector("[data-empty-text]").textContent = "This seller has no listings yet.";

    // Tabs: All listings / About / Reviews
    const tabs = page.querySelectorAll("[data-sf-tab]");
    const panels = { listings: page.querySelector("[data-sf-listings]"), about: page.querySelector("[data-sf-about-panel]"), reviews: page.querySelector("[data-sf-reviews-panel]") };
    tabs.forEach((tab) =>
      tab.addEventListener("click", async () => {
        tabs.forEach((el) => el.setAttribute("aria-pressed", String(el === tab)));
        Object.entries(panels).forEach(([key, panel]) => { if (panel) panel.hidden = key !== tab.dataset.sfTab; });
        if (tab.dataset.sfTab === "reviews") {
          const reviewsPanel = panels.reviews;
          if (reviewsPanel && !reviewsPanel.dataset.loaded) {
            reviewsPanel.dataset.loaded = "1";
            reviewsPanel.innerHTML = `<p class="section-text">${escapeHtml(seller.storeName || "This seller")} is rated ${rating} out of 5 from ${escapeHtml(seller.reviews ?? seller.reviewCount ?? 0)} reviews.</p>`;
            if (products.length && typeof Marketplace !== "undefined") {
              try {
                reviewsPanel.innerHTML = Marketplace.reviewsHTML(await Marketplace.getReviews(products[0].id));
              } catch (error) {
                /* keep the summary line */
              }
            }
          }
        }
      })
    );
  }

  /* ---------------------------------------------------------------------
     3D & AR viewer page
     --------------------------------------------------------------------- */

  async function initViewerPage() {
    const page = document.querySelector("[data-viewer-page]");
    const data = await loadProductOrNotFound(page);
    if (!data) return;
    const { product } = data;
    const model = getProductModel(product);
    let viewer = null;

    document.title = `${product.name} in 3D — Furnora`;
    const fill = (name, value) => page.querySelectorAll(`[data-field="${name}"]`).forEach((el) => (el.textContent = value));
    fill("name", product.name);
    fill("short-name", product.shortName);
    fill("finish", product.finish);
    fill("price", formatPrice(product.price));
    fill("dimensions", product.dimensions);
    fill("finish-price", `${product.finish} · ${formatPrice(product.price)}`);

    const productUrl = `product.html?id=${product.id}`;
    page.querySelectorAll("[data-product-link]").forEach((link) => (link.href = productUrl));

    ModelViewer.mount(page.querySelector("[data-viewer-stage]"), product, { badge: model ? "3D Preview" : null }).then((el) => (viewer = el));
    const roomButton = page.querySelector("[data-view-room]");
    if (!model) roomButton.hidden = true;
    else if (!model.ar) roomButton.lastChild.textContent = "View in 3D";
    roomButton.addEventListener("click", () => ModelViewer.startAR(product, viewer));
  }

  return { initHome, initShop, initProduct, initViewerPage, initStorefront, renderGrid };
})();
