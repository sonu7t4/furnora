/* ==========================================================================
   Furnora Marketplace — Plans & pricing (pricing.html)
   Basic Free / Pro / Premium comparison, current plan marking, upgrade flow.
   All money is PKR (fmtPrice from js/seller.js, with a local fallback).
   The marketplace backend is assumed; every call fails gracefully.
   ========================================================================== */

if (typeof window.fmtPrice !== "function") {
  window.fmtPrice = function fmtPrice(value) {
    const n = Number(value) || 0;
    return "Rs. " + n.toLocaleString("en-PK");
  };
}

const PricingPage = (() => {
  let config = null;
  let me = null;
  let selectedPlan = null;

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function esc(value) {
    return typeof escapeHtml === "function" ? escapeHtml(String(value ?? "")) : String(value ?? "");
  }

  function notify(message, type) {
    if (typeof UI !== "undefined" && UI.notify) UI.notify(message, type || "info");
  }

  function planPriceText(plan) {
    if (config && config.launchFree) return "Free during launch";
    if (!plan.price) return "Free";
    return fmtPrice(plan.price) + " / month";
  }

  function limitText(value) {
    return value === "unlimited" ? "Unlimited" : String(value);
  }

  function renderPlans() {
    const plans = (config && config.plans) || SellerShared.DEFAULT_CONFIG.plans;
    const currentId = (me && me.plan && me.plan.id) || (Auth.user && Auth.user.plan) || "basic";
    const wrap = $("[data-plans]");
    if (!wrap) return;
    wrap.innerHTML = plans
      .map((plan) => {
        const isCurrent = plan.id === currentId;
        const isPro = plan.id === "pro";
        return (
          '<article class="plan-card' + (isPro ? " plan-card--popular" : "") + (isCurrent ? " plan-card--current" : "") + '" data-plan="' + esc(plan.id) + '">' +
          (isPro ? '<p class="badge plan-card__flag">Most popular</p>' : "") +
          (isCurrent ? '<p class="badge plan-card__flag plan-card__flag--current">Current plan</p>' : "") +
          '<h2 class="block-title">' + esc(plan.name) + "</h2>" +
          '<p class="plan-card__price">' + planPriceText(plan) + "</p>" +
          '<dl class="spec-list">' +
          '<div class="spec-row"><dt>Listings</dt><dd>' + esc(limitText(plan.listings)) + "</dd></div>" +
          '<div class="spec-row"><dt>3D conversions</dt><dd>' + (plan.id === "basic" ? "3 free" : plan.id === "pro" ? "10 per month" : "Unlimited") + "</dd></div>" +
          '<div class="spec-row"><dt>AR viewing</dt><dd>' + (plan.ar ? "Yes" : "No") + "</dd></div>" +
          '<div class="spec-row"><dt>API access</dt><dd>' + (plan.api ? "Yes" : "No") + "</dd></div>" +
          '<div class="spec-row"><dt>Visibility</dt><dd>' + esc(plan.visibility || "Standard") + "</dd></div>" +
          "</dl>" +
          (isCurrent
            ? '<p class="caption-text">This is your current plan.</p>'
            : '<button class="btn btn--primary btn--block" type="button" data-plan-choose="' + esc(plan.id) + '">Choose ' + esc(plan.name) + "</button>") +
          "</article>"
        );
      })
      .join("");
    wrap.querySelectorAll("[data-plan-choose]").forEach((button) =>
      button.addEventListener("click", () => selectPlan(button.dataset.planChoose))
    );
  }

  function renderMeters() {
    const usage = (me && me.usage) || {};
    const cfg = config || SellerShared.DEFAULT_CONFIG;
    const plan = (me && me.plan) || SellerShared.planById((Auth.user && Auth.user.plan) || "basic");
    const wrap = $("[data-plan-usage]");
    if (!wrap) return;
    const listingsLimit = usage.listingsLimit ?? plan.listings ?? cfg.freeListings;
    const convLeft = usage.conversionsFreeLeft ?? cfg.freeConversions;
    const convUsed = Math.max(0, cfg.freeConversions - convLeft);
    const freeLeft = usage.freeSalesLeft ?? cfg.freeSales;
    const freeUsed = Math.max(0, cfg.freeSales - freeLeft);
    wrap.innerHTML =
      "<h2 class=\"block-title\">Your current usage</h2>" +
      SellerShared.meterHTML("Listings used", usage.listingsUsed ?? 0, listingsLimit) +
      SellerShared.meterHTML("Free 3D conversions used", convUsed, cfg.freeConversions) +
      (cfg.launchFree
        ? "<p class=\"caption-text\">Launch period active — no commission is charged on your sales.</p>"
        : SellerShared.meterHTML("Commission-free sales used", freeUsed, cfg.freeSales));
  }

  function selectPlan(planId) {
    selectedPlan = (config.plans || []).find((p) => p.id === planId) || null;
    if (!selectedPlan) return;
    const box = $("[data-upgrade]");
    if (!box) return;
    box.hidden = false;
    const title = $("[data-upgrade-title]");
    if (title) title.textContent = "Upgrade to " + selectedPlan.name + " — " + planPriceText(selectedPlan);
    const summary = $("[data-upgrade-summary]");
    if (summary) {
      summary.innerHTML =
        "<dl class=\"spec-list\">" +
        '<div class="spec-row"><dt>Listings</dt><dd>' + esc(limitText(selectedPlan.listings)) + "</dd></div>" +
        '<div class="spec-row"><dt>3D conversions</dt><dd>' + (selectedPlan.id === "basic" ? "3 free" : selectedPlan.id === "pro" ? "10 per month" : "Unlimited") + "</dd></div>" +
        '<div class="spec-row"><dt>AR viewing</dt><dd>' + (selectedPlan.ar ? "Yes" : "No") + "</dd></div>" +
        '<div class="spec-row"><dt>API access</dt><dd>' + (selectedPlan.api ? "Yes" : "No") + "</dd></div>" +
        '<div class="spec-row"><dt>Visibility</dt><dd>' + esc(selectedPlan.visibility || "Standard") + "</dd></div>" +
        "</dl>";
    }
    box.scrollIntoView({ block: "start" });
  }

  function bindUpgrade() {
    const form = $("[data-upgrade-form]");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const alertBox = $("[data-upgrade-alert]");
      const doneBox = $("[data-upgrade-done]");
      if (!selectedPlan) {
        if (alertBox) {
          alertBox.textContent = "Choose a plan first.";
          alertBox.hidden = false;
        }
        return;
      }
      if (!Auth.isSignedIn) {
        Auth.redirectToLogin("page");
        return;
      }
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      if (alertBox) alertBox.hidden = true;
      try {
        const result = await Api.post("/marketplace/plans/upgrade", {
          plan: selectedPlan.id,
          method: form.elements.method.value,
        });
        if (result && result.plan) {
          me = { ...(me || {}), plan: result.plan };
          if (Auth.user) Auth.setUser({ ...Auth.user, plan: result.plan.id || selectedPlan.id });
        }
        me = await SellerShared.mpGet("/marketplace/seller/me");
        renderPlans();
        renderMeters();
        if (doneBox) {
          doneBox.hidden = false;
          doneBox.innerHTML =
            '<p class="block-title">You are now on ' + esc(selectedPlan.name) + '</p>' +
            '<p class="section-text">Your plan and usage limits have been updated. ' +
            (selectedPlan.price ? "Charged " + fmtPrice(selectedPlan.price) + " via " + esc(form.elements.method.selectedOptions[0].textContent) + "." : "No charge — Basic is free.") +
            '</p><div class="form-actions"><a class="btn btn--primary" href="seller.html">Go to seller dashboard</a><a class="btn btn--secondary" href="add-listing.html">Add a listing</a></div>';
        }
        notify("Plan upgraded to " + selectedPlan.name + ".", "success");
      } catch (error) {
        if (alertBox) {
          alertBox.textContent = error.message || "The upgrade could not be completed. Please try again.";
          alertBox.hidden = false;
        }
        submit.disabled = false;
      }
    });
  }

  async function init() {
    try {
      await Auth.init();
    } catch (error) {
      /* main.js also initialises Auth */
    }
    config = await SellerShared.loadConfig();
    me = await SellerShared.mpGet("/marketplace/seller/me");
    renderPlans();
    renderMeters();
    bindUpgrade();
    const params = new URLSearchParams(location.search);
    const preselect = params.get("plan");
    if (preselect && ["pro", "premium"].includes(preselect)) selectPlan(preselect);
  }

  function run() {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }

  return { run };
})();

PricingPage.run();
