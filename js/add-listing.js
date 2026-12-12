/* ==========================================================================
   Furnora Marketplace — Add listing wizard (add-listing.html)
   5 steps: Photos → Details → Price & delivery → 3D model → Review & publish.
   All money is PKR (fmtPrice from js/seller.js, with a local fallback).
   The marketplace backend is assumed; every call fails gracefully.
   --------------------------------------------------------------------------
   Note on photos / GLB: the assumed listing API takes JSON fields only, so
   photos and an uploaded GLB are validated and previewed in the browser and
   the listing POST sends the specified JSON fields. Attaching the files needs
   an upload endpoint from the backend agent.
   Note on 3D generation: POST /listings/:id/generate-3d needs a listing, so
   the wizard creates the listing (pending review) when the seller confirms
   generation, then runs the generation job against it.
   ========================================================================== */

if (typeof window.fmtPrice !== "function") {
  window.fmtPrice = function fmtPrice(value) {
    const n = Number(value) || 0;
    return "Rs. " + n.toLocaleString("en-PK");
  };
}

const AddListing = (() => {
  const FALLBACK_CATEGORIES = [
    "sofas", "chairs", "dining-chairs", "benches", "coffee-tables", "dining-tables",
    "desks", "beds", "cabinets", "sideboards", "shelving", "lighting", "decor",
  ];
  const FALLBACK_ROOMS = ["living-room", "bedroom", "dining-room", "office", "outdoor"];
  const MAX_PHOTOS = 8;
  const MAX_GLB_BYTES = 40 * 1024 * 1024;
  const GUIDE_VIEWS = ["Front", "Side", "Back", "Angled"];

  let me = null;
  let config = null;
  let step = 1;
  let photos = []; // { file, url }
  let glbFile = null;
  let glbUrl = null;
  let modelChoice = "generate"; // "upload" | "generate" | "photos"
  let listingId = null;
  let job = null;
  let modelApproved = false;
  let progressTimer = null;

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function esc(value) {
    return typeof escapeHtml === "function" ? escapeHtml(String(value ?? "")) : String(value ?? "");
  }

  function notify(message, type) {
    if (typeof UI !== "undefined" && UI.notify) UI.notify(message, type || "info");
  }

  function labelFor(list, id) {
    const item = (list || []).find((entry) => entry.id === id);
    return item ? item.label || item.name || id : id;
  }

  function categoryLabel(id) {
    return labelFor(typeof Catalog !== "undefined" ? Catalog.categories : null, id);
  }

  function roomLabel(id) {
    return labelFor(typeof Catalog !== "undefined" ? Catalog.rooms : null, id);
  }

  /* ------------------------------------------------------------------ */
  function showStep(next) {
    step = next;
    document.querySelectorAll("[data-wizard-step]").forEach((panel) => {
      panel.hidden = Number(panel.dataset.wizardStep) !== next;
    });
    document.querySelectorAll("[data-wizard-indicator]").forEach((li) => {
      const n = Number(li.dataset.wizardIndicator);
      li.classList.toggle("is-active", n === next);
      li.classList.toggle("is-done", n < next);
    });
    const progress = $("[data-wizard-progress]");
    if (progress) progress.style.width = (next / 5) * 100 + "%";
    const main = document.querySelector("[data-wizard]");
    if (main) main.scrollIntoView({ block: "start" });
  }

  function showAlert(message) {
    const alertBox = $("[data-wizard-alert]");
    if (!alertBox) return;
    alertBox.textContent = message || "";
    alertBox.hidden = !message;
  }

  /* ------------------------------------------------------------------ */
  function renderPhotoThumbs() {
    const wrap = $("[data-photo-thumbs]");
    if (!wrap) return;
    wrap.innerHTML = photos
      .map(
        (photo, index) =>
          '<figure class="photo-thumb">' +
          '<img src="' + photo.url + '" alt="Listing photo ' + (index + 1) + '" width="120" height="120" />' +
          '<figcaption>' + (index === 0 ? "Cover photo" : "Photo " + (index + 1)) + "</figcaption>" +
          '<button class="btn btn--secondary photo-thumb__remove" type="button" data-photo-remove="' + index + '" aria-label="Remove photo ' + (index + 1) + '">Remove</button>' +
          "</figure>"
      )
      .join("");
    wrap.querySelectorAll("[data-photo-remove]").forEach((button) =>
      button.addEventListener("click", () => {
        const removed = photos.splice(Number(button.dataset.photoRemove), 1)[0];
        if (removed) URL.revokeObjectURL(removed.url);
        renderPhotoThumbs();
        renderGuideSlots();
      })
    );
    const count = $("[data-photo-count]");
    if (count) count.textContent = photos.length + " of " + MAX_PHOTOS + " photos added";
    const input = $("[data-photo-input]");
    if (input) input.disabled = photos.length >= MAX_PHOTOS;
  }

  function renderGuideSlots() {
    const wrap = $("[data-guide-slots]");
    if (!wrap) return;
    wrap.innerHTML = GUIDE_VIEWS.map((view, index) => {
      const photo = photos[index];
      return (
        '<div class="guide-slot">' +
        (photo ? '<img src="' + photo.url + '" alt="' + view + ' view" width="96" height="96" />' : '<span class="guide-slot__empty">No photo yet</span>') +
        "<span>" + view + "</span></div>"
      );
    }).join("");
    const hint = $("[data-guide-hint]");
    if (hint) {
      hint.textContent =
        photos.length >= 3
          ? "Good — your first " + Math.min(photos.length, 4) + " photos will be used as the Front, Side, Back and Angled views."
          : "Add at least 3 photos for the best 3D result — Front, Side and Back.";
    }
  }

  /* ------------------------------------------------------------------ */
  function collectDetails() {
    const form = document.querySelector("[data-listing-form]");
    return {
      title: form.elements.title.value.trim(),
      category: form.elements.category.value,
      room: form.elements.room.value,
      material: form.elements.material.value.trim(),
      dimensions:
        [form.elements.dimL.value, form.elements.dimW.value, form.elements.dimH.value]
          .filter(Boolean)
          .join(" × ") + (form.elements.dimL.value ? " cm" : ""),
      condition: form.elements.condition.value,
      description: form.elements.description.value.trim(),
      price: Number(form.elements.price.value) || 0,
      stockQty: Number(form.elements.stockQty.value) || 1,
      deliveryCharge: Number(form.elements.deliveryCharge.value) || 0,
      deliveryDays: form.elements.deliveryDays.value.trim() || "2-3 days",
    };
  }

  function validateStep(n) {
    const form = document.querySelector("[data-listing-form]");
    if (n === 1) {
      if (!photos.length) {
        showAlert("Add at least one photo of your piece.");
        return false;
      }
    }
    if (n === 2) {
      if (!form.elements.title.value.trim()) {
        showAlert("Give your piece a title.");
        form.elements.title.focus();
        return false;
      }
      if (!form.elements.category.value || !form.elements.room.value) {
        showAlert("Choose a category and a room.");
        return false;
      }
      if (!form.elements.description.value.trim()) {
        showAlert("Add a short description so buyers know what they are getting.");
        form.elements.description.focus();
        return false;
      }
    }
    if (n === 3) {
      if (!form.elements.price.value || Number(form.elements.price.value) <= 0) {
        showAlert("Enter a price in PKR.");
        form.elements.price.focus();
        return false;
      }
      if (form.elements.stockQty.value === "" || Number(form.elements.stockQty.value) < 1) {
        showAlert("Enter the stock quantity (at least 1).");
        form.elements.stockQty.focus();
        return false;
      }
    }
    showAlert("");
    return true;
  }

  /* ------------------------------------------------------------------ */
  async function ensureListing() {
    if (listingId) return listingId;
    const data = collectDetails();
    const created = await Api.post("/marketplace/listings", data);
    listingId = (created.product && created.product.id) || created.id;
    if (!listingId) throw new Error("The listing could not be created.");
    return listingId;
  }

  function setThreeDState(state) {
    ["upload", "processing", "preview"].forEach((name) => {
      const panel = $("[data-3d-" + name + "]");
      if (panel) panel.hidden = name !== state;
    });
  }

  function renderThreeDIntro() {
    const usage = (me && me.usage) || {};
    const cfg = (config && config) || {};
    const freeLeft = usage.conversionsFreeLeft ?? cfg.freeConversions ?? 3;
    const el = $("[data-free-conversions]");
    if (el) {
      el.textContent =
        freeLeft > 0
          ? "You have " + freeLeft + " of 3 free conversions left."
          : "You have used all 3 free conversions. The next model costs " + fmtPrice(cfg.conversionPrice || 1000) + ".";
    }
    const note = $("[data-generate-note]");
    if (note) {
      note.textContent =
        freeLeft > 0
          ? "This conversion is free — one of your 3 free conversions."
          : "This conversion will cost " + fmtPrice(cfg.conversionPrice || 1000) + ".";
    }
  }

  async function startGeneration() {
    const usage = (me && me.usage) || {};
    const cfg = config || {};
    const freeLeft = usage.conversionsFreeLeft ?? cfg.freeConversions ?? 3;
    if (photos.length < 3) {
      showAlert("Add at least 3 photos (Front, Side, Back) before generating a 3D model.");
      showStep(1);
      return;
    }
    if (freeLeft <= 0) {
      if (!window.confirm("You have used all 3 free conversions. Generating this model will cost " + fmtPrice(cfg.conversionPrice || 1000) + ". Continue?")) return;
    }
    const button = $("[data-generate-start]");
    if (button) button.disabled = true;
    showAlert("");
    try {
      const id = await ensureListing();
      const result = await Api.post("/marketplace/listings/" + encodeURIComponent(id) + "/generate-3d", {});
      job = (result && result.job) || { id: null, status: "processing", progress: 0 };
      if (result && result.usage && me) {
        me.usage.conversionsFreeLeft = result.usage.freeLeft;
        renderThreeDIntro();
      }
      setThreeDState("processing");
      runProgressSimulation();
      if (result && result.note) notify(result.note, "info");
    } catch (error) {
      if (error && error.status === 403 && (error.code === "LIMIT_REACHED" || /limit/i.test(error.message || ""))) {
        showLimitMessage();
      } else {
        showAlert(error.message || "The 3D model could not be started. You can still publish with photos only.");
      }
      if (button) button.disabled = false;
    }
  }

  function runProgressSimulation() {
    const bar = $("[data-3d-progress]");
    const label = $("[data-3d-progress-label]");
    let progress = job && job.progress ? Number(job.progress) : 5;
    clearInterval(progressTimer);
    progressTimer = setInterval(() => {
      progress = Math.min(92, progress + Math.random() * 6);
      if (bar) bar.style.width = Math.round(progress) + "%";
      if (label) label.textContent = "Processing… " + Math.round(progress) + "% — about 3–5 minutes. We'll notify you when it's ready.";
      if (progress >= 92) clearInterval(progressTimer);
    }, 4000);
  }

  function renderPreview() {
    const box = $("[data-3d-preview-box]");
    if (!box) return;
    const modelUrl = (job && (job.modelUrl || job.model)) || glbUrl || null;
    box.innerHTML = "";
    if (modelUrl && typeof ModelViewer !== "undefined" && ModelViewer.mount) {
      const product = {
        name: collectDetails().title || "Your piece",
        image: photos[0] ? photos[0].url : "",
        model: { src: modelUrl, ar: false },
      };
      ModelViewer.mount(box, product, { badge: "3D Preview" }).catch(() => {
        box.innerHTML = photoPreviewHTML();
      });
    } else {
      box.innerHTML = photoPreviewHTML();
    }
  }

  function photoPreviewHTML() {
    if (!photos.length) return '<p class="section-text">No photos to preview yet.</p>';
    return (
      '<div class="preview-photos">' +
      photos
        .slice(0, 4)
        .map((photo, index) => '<img src="' + photo.url + '" alt="Preview ' + (index + 1) + '" width="160" height="160" />')
        .join("") +
      "</div>" +
      '<p class="caption-text">3D preview is not ready yet — showing your photos instead. Drag to rotate once the model is ready.</p>'
    );
  }

  /* ------------------------------------------------------------------ */
  function showLimitMessage() {
    const panel = $("[data-wizard-step='5']");
    if (!panel) return;
    showStep(5);
    const alertBox = $("[data-publish-alert]");
    if (alertBox) {
      alertBox.innerHTML =
        "You've used 3 of 3 listings — <a class=\"text-link\" href=\"pricing.html?plan=pro\">upgrade to Pro</a> to list more.";
      alertBox.hidden = false;
    }
  }

  function renderReview() {
    const data = collectDetails();
    const box = $("[data-review-preview]");
    if (!box) return;
    const badges = typeof Marketplace !== "undefined" && Marketplace.badgesHTML ? Marketplace.badgesHTML({ ...data, price: data.price }) : "";
    box.innerHTML =
      '<article class="review-card">' +
      (photos[0] ? '<img class="review-card__photo" src="' + photos[0].url + '" alt="" width="320" height="240" />' : '<div class="review-card__photo review-card__photo--empty">No photo</div>') +
      '<div><p class="eyebrow">' + esc(categoryLabel(data.category)) + " · " + esc(roomLabel(data.room)) + "</p>" +
      '<h3 class="block-title">' + esc(data.title) + "</h3>" +
      '<p class="buy-box__price">' + fmtPrice(data.price) + "</p>" +
      '<p class="section-text">' + esc(data.description) + "</p>" +
      '<dl class="spec-list">' +
      '<div class="spec-row"><dt>Condition</dt><dd>' + esc(data.condition) + "</dd></div>" +
      '<div class="spec-row"><dt>Material</dt><dd>' + esc(data.material || "—") + "</dd></div>" +
      '<div class="spec-row"><dt>Dimensions</dt><dd>' + esc(data.dimensions || "—") + "</dd></div>" +
      '<div class="spec-row"><dt>Stock</dt><dd>' + esc(data.stockQty) + "</dd></div>" +
      '<div class="spec-row"><dt>Delivery</dt><dd>' + fmtPrice(data.deliveryCharge) + " · " + esc(data.deliveryDays) + "</dd></div>" +
      '<div class="spec-row"><dt>3D model</dt><dd>' + esc(modelChoice === "upload" ? "Your own GLB file" : modelChoice === "generate" ? (modelApproved ? "Generated 3D model (approved)" : "Generated 3D model") : "Photos only") + "</dd></div>" +
      "</dl>" + badges + "</div></article>" +
      '<p class="caption-text">This is how buyers will see your listing.</p>';
  }

  async function submitListing() {
    const submit = $("[data-publish-submit]");
    const alertBox = $("[data-publish-alert]");
    if (submit) submit.disabled = true;
    if (alertBox) alertBox.hidden = true;
    try {
      if (!listingId) {
        const created = await Api.post("/marketplace/listings", collectDetails());
        listingId = (created.product && created.product.id) || created.id;
      }
      const done = $("[data-publish-done]");
      if (done) {
        done.hidden = false;
        done.innerHTML =
          '<p class="block-title">Pending review</p>' +
          '<p class="section-text">Your listing has been submitted and is pending review. We usually review within one working day — we\'ll notify you when it goes live.</p>' +
          '<div class="form-actions"><a class="btn btn--primary" href="seller.html">Go to seller dashboard</a><a class="btn btn--secondary" href="add-listing.html">Add another listing</a></div>';
      }
      const form = document.querySelector("[data-listing-form]");
      if (form) form.querySelectorAll("button, input, select, textarea").forEach((el) => (el.disabled = true));
      notify("Listing submitted for review.", "success");
    } catch (error) {
      if (submit) submit.disabled = false;
      if (error && error.status === 403 && (error.code === "LIMIT_REACHED" || /limit/i.test(error.message || ""))) {
        showLimitMessage();
      } else if (alertBox) {
        alertBox.textContent = error.message || "Your listing could not be submitted. Please try again.";
        alertBox.hidden = false;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  function fillSelects() {
    const categorySelect = document.querySelector("[data-category-select]");
    const roomSelect = document.querySelector("[data-room-select]");
    const categories = (typeof Catalog !== "undefined" && Catalog.categories && Catalog.categories.length ? Catalog.categories : FALLBACK_CATEGORIES.map((id) => ({ id, label: id.replace(/-/g, " ") })));
    const rooms = (typeof Catalog !== "undefined" && Catalog.rooms && Catalog.rooms.length ? Catalog.rooms : FALLBACK_ROOMS.map((id) => ({ id, label: id.replace(/-/g, " ") })));
    if (categorySelect) {
      categorySelect.innerHTML =
        '<option value="">Choose a category</option>' +
        categories.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.label || c.name || c.id) + "</option>").join("");
    }
    if (roomSelect) {
      roomSelect.innerHTML =
        '<option value="">Choose a room</option>' +
        rooms.map((r) => '<option value="' + esc(r.id) + '">' + esc(r.label || r.name || r.id) + "</option>").join("");
    }
  }

  function bindWizard() {
    document.querySelectorAll("[data-wizard-next]").forEach((button) =>
      button.addEventListener("click", () => {
        const next = Number(button.dataset.wizardNext);
        if (next > step && !validateStep(step)) return;
        if (next === 5) renderReview();
        showStep(next);
      })
    );
    document.querySelectorAll("[data-wizard-back]").forEach((button) =>
      button.addEventListener("click", () => showStep(Number(button.dataset.wizardBack)))
    );

    const photoInput = $("[data-photo-input]");
    if (photoInput) {
      photoInput.addEventListener("change", () => {
        const files = Array.from(photoInput.files || []).filter((file) => file.type.indexOf("image/") === 0);
        files.forEach((file) => {
          if (photos.length >= MAX_PHOTOS) return;
          photos.push({ file, url: URL.createObjectURL(file) });
        });
        photoInput.value = "";
        renderPhotoThumbs();
        renderGuideSlots();
      });
    }

    document.querySelectorAll('input[name="model-choice"]').forEach((radio) =>
      radio.addEventListener("change", () => {
        modelChoice = radio.value;
        const uploadBox = $("[data-model-upload]");
        const generateBox = $("[data-model-generate]");
        if (uploadBox) uploadBox.hidden = modelChoice !== "upload";
        if (generateBox) generateBox.hidden = modelChoice !== "generate";
        if (modelChoice === "generate") {
          setThreeDState("upload");
          renderThreeDIntro();
        }
        if (modelChoice === "photos") setThreeDState("upload");
      })
    );

    const glbInput = $("[data-glb-input]");
    if (glbInput) {
      glbInput.addEventListener("change", () => {
        const file = glbInput.files && glbInput.files[0];
        const note = $("[data-glb-note]");
        if (!file) return;
        if (!/\.glb$/i.test(file.name)) {
          if (note) note.textContent = "Please choose a .glb file.";
          glbInput.value = "";
          return;
        }
        if (file.size > MAX_GLB_BYTES) {
          if (note) note.textContent = "That file is over 40 MB. Please choose a smaller GLB file.";
          glbInput.value = "";
          return;
        }
        glbFile = file;
        if (glbUrl) URL.revokeObjectURL(glbUrl);
        glbUrl = URL.createObjectURL(file);
        if (note) note.textContent = "Attached: " + file.name + " (" + Math.round(file.size / 1024 / 1024) + " MB). It will be stored with your listing.";
      });
    }

    const generateButton = $("[data-generate-start]");
    if (generateButton) generateButton.addEventListener("click", startGeneration);

    const checkButton = $("[data-3d-check]");
    if (checkButton) {
      checkButton.addEventListener("click", async () => {
        if (!listingId) return;
        try {
          const res = await SellerShared.mpGet("/marketplace/seller/listings");
          const list = (res && (res.listings || res.products)) || [];
          const mine = list.find((l) => String(l.id) === String(listingId));
          const status = mine ? SellerShared.threeDLabel(mine) : null;
          const label = $("[data-3d-progress-label]");
          if (status === "3D Ready") {
            clearInterval(progressTimer);
            job = { ...(job || {}), modelUrl: mine.modelUrl || mine.model || null, status: "ready" };
            setThreeDState("preview");
            renderPreview();
          } else if (label) {
            label.textContent = "Still processing — about 3–5 minutes in total. We'll notify you when it's ready.";
          }
        } catch (error) {
          /* keep the processing state; the seller can check again */
        }
      });
    }

    const approveButton = $("[data-3d-approve]");
    if (approveButton) {
      approveButton.addEventListener("click", () => {
        modelApproved = true;
        notify("3D model approved. It will show on your listing.", "success");
        showStep(5);
        renderReview();
      });
    }
    const regenButton = $("[data-3d-regenerate]");
    if (regenButton) regenButton.addEventListener("click", startGeneration);
    const photosOnlyButton = $("[data-3d-photos-only]");
    if (photosOnlyButton) {
      photosOnlyButton.addEventListener("click", () => {
        modelChoice = "photos";
        const radio = document.querySelector('input[name="model-choice"][value="photos"]');
        if (radio) radio.checked = true;
        notify("Your listing will use photos only.", "info");
        showStep(5);
        renderReview();
      });
    }

    const publishButton = $("[data-publish-submit]");
    if (publishButton) publishButton.addEventListener("click", submitListing);
  }

  async function init() {
    try {
      await Auth.init();
    } catch (error) {
      /* main.js also initialises Auth */
    }
    if (!Auth.isSignedIn) {
      Auth.redirectToLogin("page");
      return;
    }
    if (typeof Catalog !== "undefined") {
      try {
        await Catalog.loadMeta();
      } catch (error) {
        /* fall back to the built-in category/room lists */
      }
    }
    config = await SellerShared.loadConfig();
    me = await SellerShared.mpGet("/marketplace/seller/me");
    const notice = $("[data-seller-notice]");
    const isSeller = (me && me.seller) || (typeof SellerShared !== "undefined" && SellerShared.isSellerUser(Auth.user));
    if (!isSeller) {
      if (notice) {
        notice.hidden = false;
        notice.innerHTML =
          '<p class="section-text"><strong>You need a seller store first.</strong> Complete the 3-step seller setup on your account page, then come back to add a listing.</p>' +
          '<a class="btn btn--primary" href="account.html">Set up your store</a>';
      }
      const wizard = $("[data-wizard]");
      if (wizard) wizard.hidden = true;
      return;
    }
    if (notice) notice.hidden = true;
    fillSelects();
    bindWizard();
    renderPhotoThumbs();
    renderGuideSlots();
    renderThreeDIntro();
    setThreeDState("upload");
    showStep(1);
  }

  function run() {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }

  return { run };
})();

AddListing.run();
