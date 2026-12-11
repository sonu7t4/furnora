/* ==========================================================================
   Furnora Marketplace — Seller frontend (Part D)
   Signup seller choice, account-page onboarding, seller dashboard
   (seller.html) and the promote flow. All money is PKR.
   --------------------------------------------------------------------------
   Backend is assumed (another agent owns it). Every marketplace call is
   wrapped so a missing endpoint fails gracefully with an on-page note
   instead of breaking the page. js/marketplace.js may not exist yet:
   every use of the global `Marketplace` is guarded.
   ========================================================================== */

/* --------------------------------------------------------------------------
   PKR formatting
   The marketplace locks PKR ("Rs. " + en-PK). config.js's formatPrice still
   returns the old single-store currency in this build, so use it only once
   it returns PKR; otherwise format PKR locally. Never renders a dollar sign.
   -------------------------------------------------------------------------- */
(function installFmtPrice() {
  if (typeof window.fmtPrice === "function") return;
  let useGlobal = false;
  try {
    useGlobal =
      typeof formatPrice === "function" &&
      String(formatPrice(1000)).indexOf("Rs") !== -1;
  } catch (error) {
    useGlobal = false;
  }
  window.fmtPrice = function fmtPrice(value) {
    const n = Number(value) || 0;
    if (useGlobal) return formatPrice(n);
    return "Rs. " + n.toLocaleString("en-PK");
  };
})();

const SellerShared = (() => {
  /* Locked marketplace defaults (used when GET /marketplace/config is
     unavailable — the backend agent's config is the source of truth). */
  const DEFAULT_CONFIG = {
    commissionRate: 0.07,
    launchFree: true,
    launchFreeUntil: null,
    freeSales: 3,
    freeListings: 3,
    freeConversions: 3,
    conversionPrice: 1000,
    boostedPrice: 1500,
    featuredPrice: 3000,
    plans: [
      { id: "basic", name: "Basic", price: 0, listings: 3, conversions: 3, ar: false, api: false, visibility: "Standard" },
      { id: "pro", name: "Pro", price: 3000, listings: 30, conversions: 10, ar: true, api: false, visibility: "Boosted" },
      { id: "premium", name: "Premium", price: 8000, listings: "unlimited", conversions: "unlimited", ar: true, api: true, visibility: "Highest + Featured" },
    ],
  };

  let configPromise = null;
  let config = null;

  function loadConfig() {
    if (!configPromise) {
      configPromise = Api.get("/marketplace/config")
        .then((data) => {
          config = { ...DEFAULT_CONFIG, ...(data || {}) };
          return config;
        })
        .catch(() => {
          config = { ...DEFAULT_CONFIG };
          return config;
        });
    }
    return configPromise;
  }

  function getConfig() {
    return config || DEFAULT_CONFIG;
  }

  function planById(id) {
    return getConfig().plans.find((p) => p.id === id) || getConfig().plans[0];
  }

  /** GET that returns null (not a throw) when the marketplace backend is absent. */
  async function mpGet(path) {
    try {
      return await Api.get(path);
    } catch (error) {
      return null;
    }
  }

  function notify(message, type) {
    if (typeof UI !== "undefined" && UI.notify) UI.notify(message, type || "info");
  }

  function esc(value) {
    return typeof escapeHtml === "function" ? escapeHtml(String(value ?? "")) : String(value ?? "");
  }

  function statusLabel(status) {
    const map = {
      placed: "Placed",
      confirmed: "Confirmed",
      out_for_delivery: "Out for delivery",
      outForDelivery: "Out for delivery",
      delivered: "Delivered",
      review_requested: "Review requested",
      reviewRequested: "Review requested",
      live: "Live",
      pending: "Pending review",
      pending_review: "Pending review",
      paused: "Paused",
      rejected: "Rejected",
      cancelled: "Cancelled",
    };
    return map[String(status || "").toLowerCase()] || String(status || "—");
  }

  function threeDLabel(listing) {
    const v = String(listing.threeDStatus || listing.modelStatus || (listing.model ? "ready" : "") || "").toLowerCase();
    if (v === "ready" || v === "3d_ready" || listing.modelUrl || listing.model) return "3D Ready";
    if (v === "processing" || v === "generating") return "Processing";
    return "Photos only";
  }

  function pct(used, limit) {
    if (limit === "unlimited" || limit === Infinity || limit === null || limit === undefined) return 0;
    const n = Number(limit) || 0;
    if (n <= 0) return 100;
    return Math.min(100, Math.round(((Number(used) || 0) / n) * 100));
  }

  function meterHTML(label, used, limit) {
    const limitText = limit === "unlimited" ? "Unlimited" : String(limit);
    const bar = limit === "unlimited" ? 100 : pct(used, limit);
    return (
      '<div class="meter">' +
      '<div class="meter__row"><span>' + esc(label) + '</span><span><strong>' + esc(used) + '</strong> of ' + esc(limitText) + '</span></div>' +
      '<div class="meter__track"><span class="meter__fill" style="width:' + bar + '%"></span></div>' +
      '</div>'
    );
  }

  function isSellerUser(user) {
    return Boolean(user && (user.isSeller || user.storeName || user.role === "seller"));
  }

  return {
    DEFAULT_CONFIG,
    loadConfig,
    getConfig,
    planById,
    mpGet,
    notify,
    esc,
    statusLabel,
    threeDLabel,
    pct,
    meterHTML,
    isSellerUser,
  };
})();

/* ==========================================================================
   Signup page — "I want to sell" choice + seller onboarding step 1
   Installed at script load (before any submit can happen). AuthPages calls
   Auth.register on submit, so wrapping it here runs the onboarding call
   right after a successful register, without touching auth-pages.js.
   ========================================================================== */
(function patchSignup() {
  if (document.body.dataset.page !== "signup") return;
  if (typeof Auth === "undefined" || !Auth.register || Auth.register.__sellerPatched) return;

  const originalRegister = Auth.register.bind(Auth);
  Auth.register = async function patchedRegister(name, email, password, extra) {
    const toggle = document.querySelector("[data-sell-toggle]");
    const wantSell = Boolean(toggle && toggle.checked);

    if (wantSell) {
      const fields = {
        storeName: document.querySelector("#s-store-name"),
        city: document.querySelector("#s-store-city"),
        phone: document.querySelector("#s-store-phone"),
        whatsapp: document.querySelector("#s-store-whatsapp"),
      };
      const problems = {};
      if (!fields.storeName.value.trim()) problems.storeName = "Enter your store name.";
      if (!fields.city.value.trim()) problems.city = "Enter your city.";
      if (!fields.phone.value.trim()) problems.phone = "Enter a phone number.";
      if (Object.keys(problems).length) {
        const error = new Error("Please complete your store details to sell on Furnora.");
        error.status = 422;
        error.fields = problems;
        throw error;
      }
    }

    const user = await originalRegister(name, email, password, extra);

    if (wantSell) {
      try {
        const result = await Api.post("/marketplace/seller/onboard", {
          storeName: document.querySelector("#s-store-name").value.trim(),
          city: document.querySelector("#s-store-city").value.trim() || "Lahore",
          phone: document.querySelector("#s-store-phone").value.trim(),
          whatsapp: document.querySelector("#s-store-whatsapp").value.trim() || document.querySelector("#s-store-phone").value.trim(),
        });
        if (result && result.user) Auth.setUser(result.user);
      } catch (error) {
        /* Account is created; seller setup can be finished from the account page. */
        try {
          sessionStorage.setItem("furnora-seller-onboard-failed", "1");
        } catch (e) {
          /* storage unavailable: the account page still shows onboarding */
        }
      }
    }
    return user;
  };
  Auth.register.__sellerPatched = true;

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.querySelector("[data-sell-toggle]");
    const fields = document.querySelector("[data-seller-fields]");
    if (!toggle || !fields) return;
    const sync = () => {
      fields.hidden = !toggle.checked;
      fields.querySelectorAll("input").forEach((input) => (input.required = toggle.checked && input.dataset.alwaysRequired === "1"));
    };
    toggle.addEventListener("change", sync);
    sync();
  });
})();

/* ==========================================================================
   Account page — seller onboarding (3 steps) or store summary
   ========================================================================== */
const SellerAccount = (() => {
  const CITIES = ["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Quetta", "Other"];

  function section() {
    return document.querySelector("[data-seller-section]");
  }

  function renderSummary(body, me) {
    const seller = me.seller || {};
    const plan = me.plan || SellerShared.planById((Auth.user && Auth.user.plan) || "basic");
    const usage = me.usage || {};
    const wallet = me.wallet || {};
    const cfg = SellerShared.getConfig();
    const freeLeft = usage.freeSalesLeft ?? cfg.freeSales;
    body.innerHTML =
      '<dl class="spec-list">' +
      '<div class="spec-row"><dt>Store</dt><dd>' + SellerShared.esc(seller.storeName || (Auth.user && Auth.user.storeName) || "—") + '</dd></div>' +
      '<div class="spec-row"><dt>City</dt><dd>' + SellerShared.esc(seller.city || "Lahore") + '</dd></div>' +
      '<div class="spec-row"><dt>Plan</dt><dd>' + SellerShared.esc(plan.name || "Basic") + ' — ' + (cfg.launchFree ? "Free during launch" : fmtPrice(plan.price || 0) + (plan.price ? " / month" : "")) + '</dd></div>' +
      '<div class="spec-row"><dt>Wallet balance</dt><dd>' + fmtPrice(wallet.balance ?? (Auth.user && Auth.user.walletBalance) ?? 0) + '</dd></div>' +
      '<div class="spec-row"><dt>Listings used</dt><dd>' + SellerShared.esc(usage.listingsUsed ?? 0) + ' of ' + SellerShared.esc(usage.listingsLimit ?? cfg.freeListings) + '</dd></div>' +
      (cfg.launchFree
        ? '<div class="spec-row"><dt>Commission</dt><dd>0% — free launch period</dd></div>'
        : '<div class="spec-row"><dt>Commission-free sales left</dt><dd>' + SellerShared.esc(freeLeft) + ' of ' + SellerShared.esc(cfg.freeSales) + '</dd></div>') +
      '</dl>' +
      '<div class="form-actions">' +
      '<a class="btn btn--primary" href="seller.html">Go to seller dashboard</a>' +
      '<a class="btn btn--secondary" href="add-listing.html">Add a listing</a>' +
      '<a class="btn btn--secondary" href="pricing.html">View plans</a>' +
      '</div>';
  }

  function renderOnboarding(body) {
    const failed = (() => {
      try {
        const flag = sessionStorage.getItem("furnora-seller-onboard-failed") === "1";
        sessionStorage.removeItem("furnora-seller-onboard-failed");
        return flag;
      } catch (e) {
        return false;
      }
    })();
    const cfg = SellerShared.getConfig();
    body.innerHTML =
      (failed
        ? '<div class="form-alert" role="alert">Your account was created, but seller setup did not finish. Please complete the steps below.</div>'
        : "") +
      '<p class="section-text">Sell your furniture to buyers across Pakistan. Set up your store in three quick steps — no fee to join.</p>' +
      '<ol class="seller-steps" data-onboard-steps>' +
      '<li class="seller-steps__step is-active" data-step-indicator="1"><span class="seller-steps__num">1</span> Store details</li>' +
      '<li class="seller-steps__step" data-step-indicator="2"><span class="seller-steps__num">2</span> Delivery setup</li>' +
      '<li class="seller-steps__step" data-step-indicator="3"><span class="seller-steps__num">3</span> Payout &amp; wallet</li>' +
      '</ol>' +
      '<div class="seller-progress"><span class="seller-progress__fill" data-onboard-progress style="width:33%"></span></div>' +
      '<form class="form" novalidate data-onboard-form>' +
      '<div class="form-alert" role="alert" data-onboard-alert hidden></div>' +
      /* Step 1 */
      '<div data-onboard-step="1">' +
      '<div class="field"><label class="field__label" for="ob-store">Store name</label><div class="field__control"><input class="input" id="ob-store" name="storeName" type="text" required maxlength="60" /></div><p class="field__error" data-error-for="storeName"></p></div>' +
      '<div class="form-row"><div class="field"><label class="field__label" for="ob-city">City</label><div class="field__control"><select class="input" id="ob-city" name="city">' +
      CITIES.map((c) => '<option value="' + c + '"' + (c === "Lahore" ? " selected" : "") + '>' + c + "</option>").join("") +
      '</select></div></div>' +
      '<div class="field"><label class="field__label" for="ob-phone">Phone</label><div class="field__control"><input class="input" id="ob-phone" name="phone" type="tel" inputmode="tel" required maxlength="20" /></div><p class="field__error" data-error-for="phone"></p></div></div>' +
      '<div class="field"><label class="field__label" for="ob-whatsapp">WhatsApp number</label><div class="field__control"><input class="input" id="ob-whatsapp" name="whatsapp" type="tel" inputmode="tel" maxlength="20" /></div><p class="caption-text">Buyers can reach you here. Leave blank to use your phone number.</p></div>' +
      '<div class="form-actions"><button class="btn btn--primary" type="button" data-onboard-next="2">Continue to delivery</button></div>' +
      '</div>' +
      /* Step 2 */
      '<div data-onboard-step="2" hidden>' +
      '<div class="form-row"><div class="field"><label class="field__label" for="ob-charge">Flat delivery charge (Lahore)</label><div class="field__control"><input class="input" id="ob-charge" name="deliveryCharge" type="number" min="0" step="50" value="1500" required /></div><p class="caption-text">Example: ' + fmtPrice(1500) + ' in Lahore.</p></div>' +
      '<div class="field"><label class="field__label" for="ob-days">Delivery time</label><div class="field__control"><input class="input" id="ob-days" name="deliveryDays" type="text" value="2-3 days" required maxlength="30" /></div><p class="caption-text">Most Furnora orders arrive within 3 days.</p></div></div>' +
      '<p class="caption-text">You deliver the order yourself in Phase 1. Charges for other cities can be higher — set a per-city charge on each listing. Partner delivery is coming soon.</p>' +
      '<div class="form-actions"><button class="btn btn--secondary" type="button" data-onboard-next="1">Back</button><button class="btn btn--primary" type="button" data-onboard-next="3">Continue to payout</button></div>' +
      '</div>' +
      /* Step 3 */
      '<div data-onboard-step="3" hidden>' +
      '<div class="field"><label class="field__label" for="ob-payout">Payout method</label><div class="field__control"><select class="input" id="ob-payout" name="payoutMethod"><option value="bank">Bank transfer</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option></select></div></div>' +
      '<div class="field"><label class="field__label" for="ob-detail">Account / wallet number</label><div class="field__control"><input class="input" id="ob-detail" name="payoutDetail" type="text" required maxlength="60" /></div><p class="field__error" data-error-for="payoutDetail"></p></div>' +
      (cfg.launchFree
        ? '<p class="section-text">How your wallet works: buyers pay cash on delivery (COD) or online. <strong>During our launch period Furnora charges no commission and no listing fees</strong> — you keep the full sale price. Online payments are collected by Furnora and paid out to you every Monday.</p>'
        : '<p class="section-text">How your wallet works: buyers pay cash on delivery (COD) or online. Furnora takes ' + Math.round(cfg.commissionRate * 100) + '% commission — your first ' + cfg.freeSales + ' sales are commission-free. <strong>COD commission is deducted from your wallet, so keep it topped up.</strong> Online payments are collected by Furnora and paid out to you every Monday.</p>') +
      '<div class="form-actions"><button class="btn btn--secondary" type="button" data-onboard-next="2">Back</button><button class="btn btn--primary btn--spinner" type="submit"><span class="btn__spinner" aria-hidden="true"></span><span data-label>Finish setup</span></button></div>' +
      '</div>' +
      '</form>';

    const form = body.querySelector("[data-onboard-form]");
    const alertBox = body.querySelector("[data-onboard-alert]");
    let step = 1;

    function showStep(next) {
      step = next;
      body.querySelectorAll("[data-onboard-step]").forEach((panel) => (panel.hidden = Number(panel.dataset.onboardStep) !== next));
      body.querySelectorAll("[data-step-indicator]").forEach((li) => {
        const n = Number(li.dataset.stepIndicator);
        li.classList.toggle("is-active", n === next);
        li.classList.toggle("is-done", n < next);
      });
      body.querySelector("[data-onboard-progress]").style.width = next === 1 ? "33%" : next === 2 ? "66%" : "100%";
    }

    function showAlert(message) {
      alertBox.textContent = message || "";
      alertBox.hidden = !message;
    }

    body.querySelectorAll("[data-onboard-next]").forEach((button) =>
      button.addEventListener("click", () => {
        showAlert("");
        if (Number(button.dataset.onboardNext) === 2 && !form.elements.storeName.value.trim()) {
          showAlert("Enter your store name to continue.");
          form.elements.storeName.focus();
          return;
        }
        if (Number(button.dataset.onboardNext) === 2 && !form.elements.phone.value.trim()) {
          showAlert("Enter a phone number to continue.");
          form.elements.phone.focus();
          return;
        }
        if (Number(button.dataset.onboardNext) === 3 && (form.elements.deliveryCharge.value === "" || Number(form.elements.deliveryCharge.value) < 0)) {
          showAlert("Enter a delivery charge (0 is fine for free delivery).");
          form.elements.deliveryCharge.focus();
          return;
        }
        showStep(Number(button.dataset.onboardNext));
      })
    );

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      showAlert("");
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      submit.classList.add("is-loading");
      try {
        const result = await Api.post("/marketplace/seller/onboard", {
          storeName: form.elements.storeName.value.trim(),
          city: form.elements.city.value,
          phone: form.elements.phone.value.trim(),
          whatsapp: form.elements.whatsapp.value.trim() || form.elements.phone.value.trim(),
          deliveryCharge: Number(form.elements.deliveryCharge.value) || 0,
          deliveryDays: form.elements.deliveryDays.value.trim() || "2-3 days",
          payoutMethod: form.elements.payoutMethod.value,
          payoutDetail: form.elements.payoutDetail.value.trim(),
        });
        if (result && result.user) Auth.setUser(result.user);
        SellerShared.notify("Your store is ready. Welcome to selling on Furnora.", "success");
        location.href = "seller.html";
      } catch (error) {
        submit.disabled = false;
        submit.classList.remove("is-loading");
        showAlert(error.message || "Seller setup could not be completed. Please try again.");
      }
    });
  }

  async function init() {
    const root = section();
    if (!root) return;
    await SellerShared.loadConfig();
    const body = root.querySelector("[data-seller-body]");
    root.hidden = false;
    try {
      await Auth.init();
    } catch (error) {
      /* Auth state may already be loaded by main.js */
    }
    if (!Auth.isSignedIn) return; // main.js redirects to sign in
    const me = await SellerShared.mpGet("/marketplace/seller/me");
    const alreadySeller = (me && me.seller) || SellerShared.isSellerUser(Auth.user);
    if (alreadySeller) renderSummary(body, me || { seller: {}, plan: null, usage: {}, wallet: {} });
    else renderOnboarding(body);
  }

  return { init };
})();

/* ==========================================================================
   Seller dashboard (seller.html) + promote flow
   ========================================================================== */
const SellerDashboard = (() => {
  let me = null;
  let listings = [];
  let orders = [];
  let wallet = null;
  let config = null;

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function money(value) {
    return fmtPrice(value);
  }

  function orderTotal(order) {
    if (order.total != null) return Number(order.total) || 0;
    const price = Number(order.price || (order.product && order.product.price) || 0);
    return price * (Number(order.quantity || order.qty) || 1);
  }

  function orderDate(order) {
    return order.createdAt || order.date || order.placedAt || null;
  }

  function commissionFor(order, indexAmongDelivered) {
    if (order.commission != null) return Number(order.commission) || 0;
    if (order.freeSale) return 0;
    const cfg = SellerShared.getConfig();
    if (cfg.launchFree) return 0;
    const freeLeft = me && me.usage ? me.usage.freeSalesLeft : cfg.freeSales;
    /* Delivered sales consume the free-sale allowance in order: the first
       `freeLeft` delivered sales are free, later ones are charged 7%. */
    const isFree = (order.status === "delivered" || order.status === "review_requested") && indexAmongDelivered < Math.max(0, freeLeft);
    if (isFree) return 0;
    return Math.round(orderTotal(order) * cfg.commissionRate);
  }

  function renderStats(root) {
    const delivered = orders.filter((o) => o.status === "delivered" || o.status === "review_requested");
    const totalSales = delivered.reduce((sum, o) => sum + orderTotal(o), 0);
    const thisMonth = new Date();
    const monthOrders = orders.filter((o) => {
      const d = orderDate(o) ? new Date(orderDate(o)) : null;
      return d && d.getMonth() === thisMonth.getMonth() && d.getFullYear() === thisMonth.getFullYear();
    }).length;
    const active = listings.filter((l) => String(l.status || "live").toLowerCase() === "live").length;
    const ratings = listings.map((l) => Number(l.rating)).filter((r) => r > 0);
    const avgRating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "—";
    const sellerRating = me && me.seller && me.seller.rating ? Number(me.seller.rating).toFixed(1) : avgRating;
    const walletBalance = wallet ? wallet.balance : me && me.wallet ? me.wallet.balance : (Auth.user && Auth.user.walletBalance) || 0;
    const cfg = SellerShared.getConfig();
    const freeLeft = me && me.usage ? me.usage.freeSalesLeft ?? cfg.freeSales : cfg.freeSales;

    root.innerHTML =
      statCard("Total sales", money(totalSales), "Delivered orders, all time") +
      statCard("Orders this month", String(monthOrders), "All statuses") +
      statCard("Active listings", String(active), "Live on Furnora now") +
      statCard("Average rating", sellerRating === "—" ? "No ratings yet" : sellerRating + " / 5", "From buyer reviews") +
      statCard("Wallet balance", money(walletBalance), "Payouts every Monday") +
      (cfg.launchFree
        ? statCard("Commission", "0% — free launch", "No commission or fees during our launch period")
        : statCard("Commission-free sales left", freeLeft + " of " + cfg.freeSales, "Then " + Math.round(cfg.commissionRate * 100) + "% commission applies"));
  }

  function statCard(label, value, hint) {
    return (
      '<div class="stat-card"><p class="small-meta">' + SellerShared.esc(label) + '</p>' +
      '<p class="stat-card__value">' + SellerShared.esc(value) + '</p>' +
      '<p class="caption-text">' + SellerShared.esc(hint) + '</p></div>'
    );
  }

  function renderChart(root) {
    const days = [];
    const now = new Date();
    for (let i = 29; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      days.push({ key: d.toISOString().slice(0, 10), label: d.getDate(), total: 0 });
    }
    const byDay = new Map(days.map((d) => [d.key, d]));
    orders.forEach((o) => {
      const d = orderDate(o) ? new Date(orderDate(o)) : null;
      if (!d) return;
      const entry = byDay.get(d.toISOString().slice(0, 10));
      if (entry && (o.status === "delivered" || o.status === "review_requested")) entry.total += orderTotal(o);
    });
    const max = Math.max(...days.map((d) => d.total), 1);
    const hasSales = days.some((d) => d.total > 0);
    if (!hasSales) {
      root.innerHTML =
        '<div class="empty-state"><p class="block-title">No sales yet</p>' +
        '<p class="section-text">Your last 30 days of sales will appear here once your first order is delivered. Add listings and share your store to get started.</p>' +
        '<a class="btn btn--primary" href="add-listing.html">Add your first listing</a></div>';
      return;
    }
    root.innerHTML =
      '<p class="small-meta">Delivered sales, last 30 days (sample-labelled bars show daily totals)</p>' +
      '<div class="chart" role="img" aria-label="Bar chart of delivered sales over the last 30 days">' +
      days.map((d) => '<div class="chart__bar" style="height:' + Math.max(4, Math.round((d.total / max) * 120)) + 'px" title="' + d.key + ": " + money(d.total) + '"><span class="chart__label">' + d.label + "</span></div>").join("") +
      "</div>" +
      '<p class="caption-text">Highest day: ' + money(max) + '.</p>';
  }

  function renderUsage(root) {
    const usage = (me && me.usage) || {};
    const cfg = SellerShared.getConfig();
    const plan = (me && me.plan) || SellerShared.planById((Auth.user && Auth.user.plan) || "basic");
    const listingsLimit = usage.listingsLimit ?? plan.listings ?? cfg.freeListings;
    const convLeft = usage.conversionsFreeLeft ?? cfg.freeConversions;
    const convUsed = Math.max(0, cfg.freeConversions - convLeft);
    const freeLeft = usage.freeSalesLeft ?? cfg.freeSales;
    const freeUsed = Math.max(0, cfg.freeSales - freeLeft);
    const nearLimit =
      (listingsLimit !== "unlimited" && Number(usage.listingsUsed || 0) >= Number(listingsLimit) - 1) ||
      convLeft <= 0 ||
      freeLeft <= 0;

    root.innerHTML =
      SellerShared.meterHTML("Listings used", usage.listingsUsed ?? 0, listingsLimit) +
      SellerShared.meterHTML("Free 3D conversions used", convUsed, cfg.freeConversions) +
      SellerShared.meterHTML("Commission-free sales used", freeUsed, cfg.freeSales) +
      (nearLimit
        ? '<div class="upgrade-note"><p><strong>You are near a plan limit.</strong> Upgrade to Pro for 30 listings and 10 3D conversions a month.</p><a class="btn btn--primary" href="pricing.html?plan=pro">Upgrade to Pro</a></div>'
        : '<p class="caption-text">Current plan: <strong>' + SellerShared.esc(plan.name || "Basic") + '</strong> — <a class="text-link" href="pricing.html">compare plans</a></p>');
  }

  function listingPhoto(listing) {
    return listing.image || (listing.images && listing.images[0]) || listing.photo || "assets/images/rooms/living-room.webp";
  }

  function renderListings(root) {
    if (!listings.length) {
      root.innerHTML =
        '<div class="empty-state"><p class="block-title">No listings yet</p><p class="section-text">Your listings will show here once you add your first piece.</p><a class="btn btn--primary" href="add-listing.html">Add a listing</a></div>';
      return;
    }
    root.innerHTML = listings
      .map((listing) => {
        const id = listing.id;
        const status = String(listing.status || "live").toLowerCase();
        const isPaused = status === "paused";
        return (
          '<article class="listing-row" data-listing="' + SellerShared.esc(id) + '">' +
          '<img class="listing-row__photo" src="' + SellerShared.esc(listingPhoto(listing)) + '" alt="" width="96" height="96" />' +
          '<div class="listing-row__main">' +
          '<h3 class="block-title listing-row__title">' + SellerShared.esc(listing.title || listing.name || "Untitled piece") + "</h3>" +
          '<p class="small-meta">' + money(listing.price || 0) +
          (listing.views != null ? " · " + SellerShared.esc(listing.views) + " views" : "") +
          (listing.promoted ? ' · <span class="badge">Promoted</span>' : "") +
          "</p>" +
          '<p class="caption-text">3D: ' + SellerShared.esc(SellerShared.threeDLabel(listing)) + " · Status: " + SellerShared.esc(SellerShared.statusLabel(status)) + "</p>" +
          '<div class="form-actions">' +
          '<button class="btn btn--secondary" type="button" data-listing-edit="' + SellerShared.esc(id) + '">Edit</button>' +
          '<button class="btn btn--secondary" type="button" data-listing-pause="' + SellerShared.esc(id) + '">' + (isPaused ? "Resume" : "Pause") + "</button>" +
          '<button class="btn btn--secondary" type="button" data-listing-promote="' + SellerShared.esc(id) + '">Promote</button>' +
          '<button class="btn btn--secondary" type="button" data-listing-delete="' + SellerShared.esc(id) + '">Delete</button>' +
          "</div>" +
          '<div class="listing-edit" data-listing-edit-form="' + SellerShared.esc(id) + '" hidden></div>' +
          "</div></article>"
        );
      })
      .join("");
    bindListingActions(root);
  }

  function bindListingActions(root) {
    root.querySelectorAll("[data-listing-edit]").forEach((button) =>
      button.addEventListener("click", () => openEditForm(button.dataset.listingEdit))
    );
    root.querySelectorAll("[data-listing-pause]").forEach((button) =>
      button.addEventListener("click", async () => {
        const listing = listings.find((l) => String(l.id) === button.dataset.listingPause);
        if (!listing) return;
        const next = String(listing.status || "live").toLowerCase() === "paused" ? "live" : "paused";
        button.disabled = true;
        try {
          await Api.patch("/marketplace/listings/" + encodeURIComponent(listing.id), { status: next });
          listing.status = next;
          SellerShared.notify(next === "paused" ? "Listing paused." : "Listing is live again.", "success");
          renderListings(root);
        } catch (error) {
          SellerShared.notify(error.message || "Could not change the listing status.", "error");
          button.disabled = false;
        }
      })
    );
    root.querySelectorAll("[data-listing-promote]").forEach((button) =>
      button.addEventListener("click", () => openPromote(button.dataset.listingPromote))
    );
    root.querySelectorAll("[data-listing-delete]").forEach((button) =>
      button.addEventListener("click", async () => {
        const listing = listings.find((l) => String(l.id) === button.dataset.listingDelete);
        if (!listing) return;
        if (!window.confirm("Delete \"" + (listing.title || listing.name || "this listing") + "\"? This cannot be undone.")) return;
        button.disabled = true;
        try {
          await Api.delete("/marketplace/listings/" + encodeURIComponent(listing.id));
          listings = listings.filter((l) => l !== listing);
          SellerShared.notify("Listing deleted.", "success");
          renderListings(root);
          renderUsage(document.querySelector("[data-usage]"));
        } catch (error) {
          SellerShared.notify(error.message || "Could not delete the listing.", "error");
          button.disabled = false;
        }
      })
    );
  }

  function openEditForm(id) {
    const listing = listings.find((l) => String(l.id) === id);
    const box = document.querySelector('[data-listing-edit-form="' + CSS.escape(id) + '"]');
    if (!listing || !box) return;
    box.hidden = false;
    box.innerHTML =
      '<form class="form" data-edit-listing-form>' +
      '<div class="form-row"><div class="field"><label class="field__label" for="edit-price-' + SellerShared.esc(id) + '">Price (PKR)</label><div class="field__control"><input class="input" id="edit-price-' + SellerShared.esc(id) + '" name="price" type="number" min="0" step="50" value="' + SellerShared.esc(listing.price || 0) + '" required /></div></div>' +
      '<div class="field"><label class="field__label" for="edit-stock-' + SellerShared.esc(id) + '">Stock quantity</label><div class="field__control"><input class="input" id="edit-stock-' + SellerShared.esc(id) + '" name="stockQty" type="number" min="0" step="1" value="' + SellerShared.esc(listing.stockQty ?? listing.stock ?? 1) + '" required /></div></div></div>' +
      '<div class="form-row"><div class="field"><label class="field__label" for="edit-charge-' + SellerShared.esc(id) + '">Delivery charge (PKR)</label><div class="field__control"><input class="input" id="edit-charge-' + SellerShared.esc(id) + '" name="deliveryCharge" type="number" min="0" step="50" value="' + SellerShared.esc(listing.deliveryCharge ?? 0) + '" /></div></div>' +
      '<div class="field"><label class="field__label" for="edit-days-' + SellerShared.esc(id) + '">Delivery time</label><div class="field__control"><input class="input" id="edit-days-' + SellerShared.esc(id) + '" name="deliveryDays" type="text" value="' + SellerShared.esc(listing.deliveryDays || "2-3 days") + '" maxlength="30" /></div></div></div>' +
      '<div class="form-actions"><button class="btn btn--primary" type="submit">Save changes</button><button class="btn btn--secondary" type="button" data-edit-cancel>Cancel</button></div>' +
      "</form>";
    box.querySelector("[data-edit-cancel]").addEventListener("click", () => {
      box.hidden = true;
      box.innerHTML = "";
    });
    box.querySelector("[data-edit-listing-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.target;
      try {
        const updated = await Api.patch("/marketplace/listings/" + encodeURIComponent(id), {
          price: Number(form.elements.price.value),
          stockQty: Number(form.elements.stockQty.value),
          deliveryCharge: Number(form.elements.deliveryCharge.value) || 0,
          deliveryDays: form.elements.deliveryDays.value.trim(),
        });
        Object.assign(listing, updated.product || updated || {}, {
          price: Number(form.elements.price.value),
          stockQty: Number(form.elements.stockQty.value),
          deliveryCharge: Number(form.elements.deliveryCharge.value) || 0,
        });
        SellerShared.notify("Listing updated.", "success");
        renderListings(document.querySelector("[data-listings]"));
      } catch (error) {
        SellerShared.notify(error.message || "Could not save the changes.", "error");
      }
    });
  }

  /* ---- Promote flow ---- */
  function openPromote(id) {
    const listing = listings.find((l) => String(l.id) === id);
    if (!listing) return;
    const cfg = SellerShared.getConfig();
    let modal = document.querySelector("[data-promote-modal]");
    if (!modal) {
      modal = document.createElement("div");
      modal.className = "modal-overlay";
      modal.setAttribute("data-promote-modal", "");
      document.body.append(modal);
    }
    modal.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="promote-title">' +
      '<h2 class="block-title" id="promote-title">Promote this listing</h2>' +
      '<p class="section-text">' + SellerShared.esc(listing.title || listing.name || "This piece") + ' — ' + money(listing.price || 0) + '</p>' +
      '<div class="promote-options">' +
      '<label class="promote-option"><input type="radio" name="promote-type" value="boosted" checked /> <span><strong>Boosted listing — 7 days</strong><br /><span class="small-meta">' + money(cfg.boostedPrice) + ' · Shown higher in search and category pages</span></span></label>' +
      '<label class="promote-option"><input type="radio" name="promote-type" value="featured" /> <span><strong>Featured placement — 7 days</strong><br /><span class="small-meta">' + money(cfg.featuredPrice) + ' · Featured slot on the home page and shop</span></span></label>' +
      "</div>" +
      '<p class="caption-text">Promoted listings are always labelled “Promoted” for buyers.</p>' +
      '<div class="promote-badge-box"><p><strong>Top Seller badge — earned, cannot be bought.</strong></p><p class="caption-text">Awarded to sellers with 20+ delivered sales, a 4.5+ rating, under 24-hour response time and under 2% cancellations.</p></div>' +
      '<p class="caption-text">Promotion is charged from your wallet balance (' + money(wallet ? wallet.balance : me && me.wallet ? me.wallet.balance : 0) + '). Top up first if your balance is low.</p>' +
      '<div class="form-alert" role="alert" data-promote-alert hidden></div>' +
      '<div class="form-actions"><button class="btn btn--primary" type="button" data-promote-confirm>Promote listing</button><button class="btn btn--secondary" type="button" data-promote-close>Cancel</button></div>' +
      "</div>";
    modal.hidden = false;
    const close = () => {
      modal.hidden = true;
      modal.innerHTML = "";
    };
    modal.querySelector("[data-promote-close]").addEventListener("click", close);
    modal.addEventListener("click", (event) => {
      if (event.target === modal) close();
    });
    modal.querySelector("[data-promote-confirm]").addEventListener("click", async (event) => {
      const type = modal.querySelector('input[name="promote-type"]:checked').value;
      const alertBox = modal.querySelector("[data-promote-alert]");
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await Api.post("/marketplace/listings/" + encodeURIComponent(id) + "/promote", { type });
        listing.promoted = true;
        SellerShared.notify("Listing promoted for 7 days. It will show a “Promoted” label to buyers.", "success");
        close();
        renderListings(document.querySelector("[data-listings]"));
      } catch (error) {
        alertBox.textContent = error.message || "Promotion could not be completed.";
        alertBox.hidden = false;
        button.disabled = false;
      }
    });
  }

  function nextStatusAction(order) {
    const status = String(order.status || "placed").toLowerCase();
    if (status === "placed") return { label: "Confirm order", next: "confirmed" };
    if (status === "confirmed") return { label: "Mark out for delivery", next: "out_for_delivery" };
    if (status === "out_for_delivery" || status === "outfordelivery") return { label: "Mark delivered", next: "delivered" };
    return null;
  }

  function renderOrders(root) {
    if (!orders.length) {
      root.innerHTML =
        '<div class="empty-state"><p class="block-title">No orders yet</p><p class="section-text">Orders from buyers will appear here. You will be notified when a new order comes in.</p></div>';
      return;
    }
    let deliveredIndex = 0;
    root.innerHTML = orders
      .map((order, index) => {
        const action = nextStatusAction(order);
        const total = orderTotal(order);
        const isDelivered = order.status === "delivered" || order.status === "review_requested";
        const commission = commissionFor(order, isDelivered ? deliveredIndex : index);
        if (isDelivered) deliveredIndex += 1;
        const net = total - commission;
        const isCod = String(order.paymentMethod || "").toLowerCase().includes("cod") || String(order.paymentMethod || "").toLowerCase() === "cash";
        const buyer = order.buyerName || (order.buyer && order.buyer.name) || "Buyer";
        const productName = order.productName || (order.product && (order.product.title || order.product.name)) || "Item";
        return (
          '<article class="order-row" data-order="' + SellerShared.esc(order.id) + '">' +
          '<div><h3 class="block-title order-row__title">' + SellerShared.esc(productName) + '</h3>' +
          '<p class="small-meta">Buyer: ' + SellerShared.esc(buyer) + " · " + SellerShared.esc(order.paymentMethod || "COD") + " · " + SellerShared.esc(SellerShared.statusLabel(order.status)) + "</p>" +
          '<p class="caption-text">Sale price ' + money(total) + " — Commission " + (commission === 0 ? "0% — free" : money(commission) + " (" + Math.round(SellerShared.getConfig().commissionRate * 100) + "%)") + " = Net payout " + money(net) + "</p>" +
          '<p class="caption-text">' +
          (isCod
            ? "You collected " + money(total) + " cash. Commission " + money(commission) + " deducted from your wallet."
            : "Net " + money(net) + " — included in weekly payout.") +
          "</p></div>" +
          '<div class="form-actions">' +
          (action ? '<button class="btn btn--primary" type="button" data-order-action="' + SellerShared.esc(order.id) + '" data-order-next="' + action.next + '">' + SellerShared.esc(action.label) + "</button>" : "") +
          '<a class="btn btn--secondary" href="chat.html?order=' + encodeURIComponent(order.id) + '">Chat with buyer</a>' +
          "</div></article>"
        );
      })
      .join("");
    root.querySelectorAll("[data-order-action]").forEach((button) =>
      button.addEventListener("click", async () => {
        const order = orders.find((o) => String(o.id) === button.dataset.orderAction);
        if (!order) return;
        button.disabled = true;
        try {
          const updated = await Api.patch("/marketplace/seller/orders/" + encodeURIComponent(order.id), { status: button.dataset.orderNext });
          order.status = (updated.order && updated.order.status) || button.dataset.orderNext;
          SellerShared.notify("Order marked as " + SellerShared.statusLabel(order.status) + ".", "success");
          renderOrders(root);
          renderStats(document.querySelector("[data-stats]"));
          renderChart(document.querySelector("[data-chart]"));
        } catch (error) {
          SellerShared.notify(error.message || "Could not update the order.", "error");
          button.disabled = false;
        }
      })
    );
  }

  function renderWallet(root) {
    const balance = wallet ? wallet.balance : me && me.wallet ? me.wallet.balance : (Auth.user && Auth.user.walletBalance) || 0;
    const transactions = (wallet && wallet.transactions) || [];
    root.innerHTML =
      '<p class="block-title">Wallet balance: ' + money(balance) + "</p>" +
      '<p class="section-text">Payouts every Monday to your bank / JazzCash. COD commission is deducted from this wallet — keep it topped up.</p>' +
      '<form class="form" data-topup-form><div class="form-row">' +
      '<div class="field"><label class="field__label" for="topup-amount">Top-up amount (PKR)</label><div class="field__control"><input class="input" id="topup-amount" name="amount" type="number" min="100" step="100" value="1000" required /></div></div>' +
      '<div class="field"><label class="field__label" for="topup-method">Payment method</label><div class="field__control"><select class="input" id="topup-method" name="method"><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option><option value="bank">Bank transfer</option></select></div></div>' +
      '</div><div class="form-actions"><button class="btn btn--primary" type="submit">Top up wallet</button></div>' +
      '<div class="form-alert" role="alert" data-topup-alert hidden></div></form>' +
      '<hr class="divider" /><h3 class="block-title">Transaction history</h3>' +
      (transactions.length
        ? '<dl class="spec-list">' +
          transactions
            .map((t) => {
              const amount = Number(t.amount) || 0;
              const signed = amount < 0 ? "−" + money(Math.abs(amount)) : "+" + money(amount);
              return '<div class="spec-row"><dt>' + SellerShared.esc(t.label || t.type || "Transaction") + (t.createdAt ? " · " + SellerShared.esc(new Date(t.createdAt).toLocaleDateString("en-PK")) : "") + "</dt><dd>" + signed + "</dd></div>";
            })
            .join("") +
          "</dl>"
        : '<p class="caption-text">No wallet transactions yet.</p>');

    root.querySelector("[data-topup-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.target;
      const alertBox = form.querySelector("[data-topup-alert]");
      const amount = Number(form.elements.amount.value);
      if (!amount || amount < 100) {
        alertBox.textContent = "Enter a top-up amount of at least Rs. 100.";
        alertBox.hidden = false;
        return;
      }
      alertBox.hidden = true;
      try {
        const result = await Api.post("/marketplace/wallet/topup", { amount, method: form.elements.method.value });
        wallet = result || wallet;
        if (result && result.balance != null) wallet.balance = result.balance;
        else if (wallet) wallet.balance = (Number(wallet.balance) || 0) + amount;
        SellerShared.notify("Wallet topped up by " + money(amount) + ".", "success");
        renderWallet(root);
        renderStats(document.querySelector("[data-stats]"));
      } catch (error) {
        alertBox.textContent = error.message || "Top-up could not be completed.";
        alertBox.hidden = false;
      }
    });
  }

  async function init() {
    config = await SellerShared.loadConfig();
    try {
      await Auth.init();
    } catch (error) {
      /* main.js also initialises Auth */
    }
    if (!Auth.isSignedIn) {
      Auth.redirectToLogin("page");
      return;
    }
    const notice = document.querySelector("[data-seller-notice]");
    me = await SellerShared.mpGet("/marketplace/seller/me");
    const isSeller = (me && me.seller) || SellerShared.isSellerUser(Auth.user);
    if (!isSeller) {
      if (notice) {
        notice.hidden = false;
        notice.innerHTML =
          '<p class="section-text"><strong>You are not a seller yet.</strong> Complete the 3-step seller setup on your account page to open your dashboard.</p>' +
          '<a class="btn btn--primary" href="account.html">Set up your store</a>';
      }
      document.querySelectorAll("[data-seller-dashboard]").forEach((el) => (el.hidden = true));
      return;
    }
    if (notice) notice.hidden = true;
    document.querySelectorAll("[data-seller-dashboard]").forEach((el) => (el.hidden = false));

    const [listingsRes, ordersRes, walletRes] = await Promise.all([
      SellerShared.mpGet("/marketplace/seller/listings"),
      SellerShared.mpGet("/marketplace/seller/orders"),
      SellerShared.mpGet("/marketplace/wallet"),
    ]);
    listings = (listingsRes && (listingsRes.listings || listingsRes.products)) || [];
    orders = (ordersRes && (ordersRes.orders || [])) || [];
    wallet = walletRes || (me && me.wallet) || null;

    renderStats(document.querySelector("[data-stats]"));
    renderChart(document.querySelector("[data-chart]"));
    renderUsage(document.querySelector("[data-usage]"));
    renderListings(document.querySelector("[data-listings]"));
    renderOrders(document.querySelector("[data-orders]"));
    renderWallet(document.querySelector("[data-wallet]"));
  }

  return { init };
})();

/* ---- Page dispatch (main.js has no entry for these pages, so self-init) ---- */
(function dispatchSellerPages() {
  const page = document.body.dataset.page;
  if (page !== "account" && page !== "seller") return;
  const run = () => {
    if (page === "account") SellerAccount.init();
    else SellerDashboard.init();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
