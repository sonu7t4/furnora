/* ==========================================================================
   Furnora — Marketplace helper (buyer frontend, Part C)
   Shared helpers for the marketplace buyer pages: buyer/seller mode,
   seller cards, product badges, reviews and the order-status timeline.
   Calls the marketplace API; every call fails gracefully (the caller shows
   a friendly message and the page keeps working without marketplace data).
   Prices always go through formatPrice() (PKR).
   ========================================================================== */

const Marketplace = (() => {
  const MODE_KEY = "furnora-mode";
  const CITIES = ["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad", "Multan"];
  const ORDER_STEPS = ["Placed", "Confirmed", "Out for delivery", "Delivered", "Review requested"];

  const esc = (value) => escapeHtml(value == null ? "" : String(value));

  /* ---- Buyer / seller mode ------------------------------------------- */

  function mode() {
    try {
      return localStorage.getItem(MODE_KEY) === "seller" ? "seller" : "buyer";
    } catch (error) {
      return "buyer";
    }
  }

  function setMode(next) {
    if (next !== "buyer" && next !== "seller") return;
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch (error) {
      /* storage unavailable: the mode just won't persist */
    }
    location.reload();
  }

  const PAYMENT_LABELS = { cod: "Cash on Delivery", jazzcash: "JazzCash", easypaisa: "Easypaisa", card: "Debit/Credit Card", bank: "Bank Transfer" };

  function paymentLabel(code) {
    return PAYMENT_LABELS[String(code || "").toLowerCase()] || code || "Cash on Delivery";
  }

  function cityOptions(selected) {
    const current = selected || "Lahore";
    return CITIES.map((city) => `<option value="${esc(city)}"${city === current ? " selected" : ""}>${esc(city)}</option>`).join("");
  }

  /* ---- API ------------------------------------------------------------ */

  async function getSellers() {
    const data = await Api.get("/marketplace/sellers");
    return data.sellers || data || [];
  }

  async function getSeller(id) {
    return Api.get(`/marketplace/sellers/${encodeURIComponent(id)}`);
  }

  async function getReviews(productId) {
    return Api.get(`/marketplace/products/${encodeURIComponent(productId)}/reviews`);
  }

  async function postReview(productId, { rating, text, photos }) {
    return Api.post(`/marketplace/products/${encodeURIComponent(productId)}/reviews`, { rating, text, photos });
  }

  async function startChat({ productId, sellerId, message }) {
    // The chat API requires a productId: a seller-only button resolves it
    // from the seller's first live listing.
    if (!productId && sellerId) {
      const data = await getSeller(sellerId);
      productId = data.products && data.products[0] ? data.products[0].id : null;
      if (!productId) throw new Error("This seller has no listings to chat about yet.");
    }
    const data = await Api.post("/marketplace/chat", { productId, message: message || "Hi! I'm interested in your furniture." });
    return data.chat && data.chat.id;
  }

  async function placeOrder(payload) {
    return Api.post("/marketplace/orders", payload);
  }

  async function getOrders() {
    const data = await Api.get("/marketplace/orders");
    return data.orders || data || [];
  }

  async function getConfig() {
    try {
      return await Api.get("/marketplace/config");
    } catch (error) {
      return null;
    }
  }

  /* ---- Shared bits ---------------------------------------------------- */

  function stars(rating) {
    const full = Math.round(Number(rating) || 0);
    return "★".repeat(Math.max(0, Math.min(5, full))) + "☆".repeat(Math.max(0, 5 - Math.min(5, full)));
  }

  function verifiedTick() {
    return `<span class="mp-verified" title="Verified seller">✓ Verified</span>`;
  }

  /* ---- Seller card ---------------------------------------------------- */

  function sellerCardHTML(seller) {
    if (!seller) return "";
    const id = seller.id;
    const name = esc(seller.storeName || seller.name || "Seller");
    const rating = seller.rating != null ? Number(seller.rating).toFixed(1) : "—";
    return `
      <article class="mp-seller-card" data-seller-id="${esc(id)}">
        <div class="mp-seller-card__head">
          <h3 class="mp-seller-card__name"><a href="storefront.html?id=${encodeURIComponent(id)}">${name}</a></h3>
          ${seller.verified ? verifiedTick() : ""}
          ${seller.topSeller ? `<span class="mp-badge mp-badge--top">Top Seller</span>` : ""}
        </div>
        <p class="mp-seller-line">${stars(seller.rating)} ${rating} · ${esc(seller.reviews ?? seller.reviewCount ?? 0)} reviews · ${esc(seller.city || "")}</p>
        <p class="mp-seller-line">${esc(seller.sales ?? 0)} sales${seller.responseTime ? ` · Responds ${esc(seller.responseTime)}` : ""}</p>
        <div class="button-row">
          <a class="btn btn--secondary" href="storefront.html?id=${encodeURIComponent(id)}">Visit store</a>
          <button class="btn btn--primary" type="button" data-mp-chat-seller="${esc(id)}">Chat with seller</button>
        </div>
      </article>`;
  }

  /* ---- Product badges -------------------------------------------------- */
  /* 3D/AR badge is rendered by the product card itself (existing .ar-badge),
     so include3d defaults to true only for standalone use. */

  function badgesHTML(product, { include3d = true } = {}) {
    if (!product) return "";
    const out = [];
    if (include3d) {
      const model = typeof getProductModel === "function" ? getProductModel(product) : product.model;
      if (model) out.push(`<span class="mp-badge mp-badge--3d">${model.ar ? "AR Available" : "3D View"}</span>`);
    }
    if (product.seller && product.seller.topSeller) out.push(`<span class="mp-badge mp-badge--top">Top Seller</span>`);
    if (product.promoted) out.push(`<span class="mp-badge mp-badge--promoted">Promoted${product.promotionType ? ` · ${esc(product.promotionType)}` : ""}</span>`);
    if (product.seller && product.seller.verified) out.push(`<span class="mp-badge mp-badge--verified">✓ Verified seller</span>`);
    if (!out.length) return "";
    return `<span class="mp-badges">${out.join("")}</span>`;
  }

  function sellerLineHTML(product) {
    const seller = product && product.seller;
    if (!seller) return "";
    const bits = [`${esc(seller.storeName || "")}`, seller.city ? esc(seller.city) : ""].filter(Boolean);
    return `<p class="mp-seller-line">Sold by <a href="storefront.html?id=${encodeURIComponent(seller.id)}">${esc(seller.storeName || "Seller")}</a>${bits.length > 1 ? ` · ${bits[1]}` : ""}${seller.verified ? " ✓" : ""}</p>`;
  }

  function conditionLabel(product) {
    if (!product || !product.condition) return "";
    return product.condition === "used" ? "Used" : "New";
  }

  /* ---- Reviews --------------------------------------------------------- */

  function reviewsHTML(data) {
    const average = data && data.average != null ? Number(data.average) : 0;
    const total = (data && data.total) || (data && data.reviews ? data.reviews.length : 0);
    const breakdown = (data && data.breakdown) || {};
    const reviews = (data && data.reviews) || [];
    const bars = [5, 4, 3, 2, 1]
      .map((star) => {
        const count = breakdown[star] || breakdown[String(star)] || 0;
        const pct = total ? Math.round((count / total) * 100) : 0;
        return `<div class="mp-review-bar"><span>${star}★</span><span class="mp-review-bar__track"><span style="width:${pct}%"></span></span><span>${count}</span></div>`;
      })
      .join("");
    const cards = reviews.length
      ? reviews
          .map(
            (review) => `
          <article class="mp-review">
            <p class="mp-review__head"><strong>${esc(review.buyerName || "Buyer")}</strong> ${review.verified ? `<span class="mp-verified">✓ Verified Buyer</span>` : ""} <span class="meta-text">${esc(review.createdAt ? new Date(review.createdAt).toLocaleDateString("en-PK") : "")}</span></p>
            <p class="mp-review__stars" aria-label="Rated ${review.rating} out of 5">${stars(review.rating)} ${esc(review.rating)}/5</p>
            <p>${esc(review.text || "")}</p>
            ${(review.photos || []).map((photo) => `<img class="mp-review__photo" src="${esc(photo)}" alt="Photo shared with this review" loading="lazy" width="96" height="96" />`).join("")}
            ${review.sellerReply ? `<p class="mp-review__reply"><strong>Seller reply:</strong> ${esc(review.sellerReply)}</p>` : ""}
          </article>`
          )
          .join("")
      : `<p class="section-text">No reviews yet. Be the first to share how this piece feels at home.</p>`;
    return `
      <div class="mp-reviews__summary">
        <p class="mp-reviews__average">${average ? average.toFixed(1) : "—"} <span class="mp-review__stars">${stars(average)}</span></p>
        <p class="meta-text">${total} review${total === 1 ? "" : "s"}</p>
        <div class="mp-review-bars">${bars}</div>
      </div>
      <div class="mp-reviews__list">${cards}</div>`;
  }

  /* ---- Order timeline -------------------------------------------------- */

  function stepIndex(status) {
    const s = String(status || "").toLowerCase();
    if (s.includes("review")) return 4;
    if (s.includes("deliver")) return 3;
    if (s.includes("out for") || s.includes("out_for") || s.includes("shipped") || s.includes("dispatch")) return 2;
    if (s.includes("confirm")) return 1;
    return 0; // Placed (and anything unknown shows as just placed)
  }

  function orderTimelineHTML(status) {
    const current = stepIndex(status);
    return `
      <ol class="mp-timeline" aria-label="Order status: ${esc(status || "Placed")}">
        ${ORDER_STEPS.map(
          (step, index) => `<li class="mp-timeline__step${index < current ? " is-done" : ""}${index === current ? " is-current" : ""}"><span class="mp-timeline__dot" aria-hidden="true">${index < current ? "✓" : index + 1}</span><span>${esc(step)}</span></li>`
        ).join("")}
      </ol>`;
  }

  /* ---- Global delegated actions --------------------------------------- */
  /* Chat buttons ([data-mp-chat-seller] / [data-mp-chat-product]) and the
     buyer/seller mode switch ([data-mp-mode]) work on every page. */

  function initGlobalActions() {
    document.addEventListener("click", async (event) => {
      const modeButton = event.target.closest("[data-mp-mode]");
      if (modeButton) {
        setMode(modeButton.dataset.mpMode);
        return;
      }
      const chatButton = event.target.closest("[data-mp-chat-seller], [data-mp-chat-product]");
      if (!chatButton) return;
      if (!Auth.isSignedIn) {
        Auth.redirectToLogin("chat");
        return;
      }
      chatButton.disabled = true;
      try {
        const chatId = await startChat({
          productId: chatButton.dataset.mpChatProduct || undefined,
          sellerId: chatButton.dataset.mpChatSeller || undefined,
        });
        location.href = chatId ? `chat.html?id=${encodeURIComponent(chatId)}` : "chat.html";
      } catch (error) {
        if (typeof UI !== "undefined" && UI.notify) UI.notify(error.message || "Couldn't start the chat. Please try again.", "error");
        chatButton.disabled = false;
      }
    });
  }

  /* ---- Orders page ----------------------------------------------------- */

  async function initOrdersPage() {
    const page = document.querySelector("[data-orders-page]");
    if (!page) return;
    const list = page.querySelector("[data-orders-list]");
    const empty = page.querySelector("[data-orders-empty]");
    const signin = page.querySelector("[data-orders-signin]");
    if (!Auth.isSignedIn) {
      if (signin) signin.hidden = false;
      if (list) list.innerHTML = "";
      if (empty) empty.hidden = true;
      return;
    }
    if (signin) signin.hidden = true;
    try {
      const orders = await getOrders();
      if (!orders.length) {
        if (empty) empty.hidden = false;
        if (list) list.innerHTML = "";
        return;
      }
      if (empty) empty.hidden = true;
      list.innerHTML = orders
        .map((order) => {
          const items = order.items || [];
          const itemText = items.map((item) => `${esc(item.productName || item.name || "Item")}${item.qty ? ` × ${item.qty}` : ""}`).join(", ") || "Furniture order";
          const date = order.createdAt ? new Date(order.createdAt).toLocaleDateString("en-PK") : "";
          const statusLower = String(order.status || "").toLowerCase();
          const delivered = statusLower === "delivered" || statusLower.includes("review");
          const firstProductId = items[0] && (items[0].productId || items[0].id);
          return `
          <article class="mp-order">
            <div class="mp-order__head">
              <h2 class="mp-order__number">Order ${esc(order.number || order.id)}</h2>
              <span class="meta-text">${esc(date)}</span>
            </div>
            <p class="mp-seller-line">${order.sellerId ? `<a href="storefront.html?id=${encodeURIComponent(order.sellerId)}">Visit seller store</a> · ` : ""}${esc(paymentLabel(order.paymentMethod))}${order.deliveryCharge != null ? ` · Delivery ${formatPrice(order.deliveryCharge)}` : ""}</p>
            <p class="section-text">${itemText}</p>
            <p class="mp-order__total">Total ${formatPrice(order.total || 0)}</p>
            ${orderTimelineHTML(order.status || "Placed")}
            <div class="button-row">
              <a class="btn btn--secondary" href="chat.html${firstProductId ? `?product=${encodeURIComponent(firstProductId)}` : ""}">Chat with seller</a>
              ${delivered && firstProductId ? `<a class="btn btn--primary" href="product.html?id=${encodeURIComponent(firstProductId)}#reviews">Leave a review</a>` : ""}
            </div>
          </article>`;
        })
        .join("");
    } catch (error) {
      if (list) list.innerHTML = `<p class="catalog__error">${esc(error.message || "We couldn't load your orders. Please try again.")}</p>`;
    }
  }

  initGlobalActions();

  return {
    CITIES,
    ORDER_STEPS,
    mode,
    setMode,
    cityOptions,
    getSellers,
    getSeller,
    getReviews,
    postReview,
    startChat,
    placeOrder,
    getOrders,
    getConfig,
    stars,
    paymentLabel,
    verifiedTick,
    sellerCardHTML,
    badgesHTML,
    sellerLineHTML,
    conditionLabel,
    reviewsHTML,
    orderTimelineHTML,
    initOrdersPage,
  };
})();
