/* ==========================================================================
   Furnora — Reusable 3D / AR product viewer
   Built on Google's <model-viewer> web component, loaded on demand.
   Models are resolved through getProductModel() in config.js, so swapping a
   product's model never requires touching this file.

   Usage:
     const viewer = await ModelViewer.mount(containerEl, product, { controls: true });
     ModelViewer.openQuickView("sora-lounge-chair");
     ModelViewer.startAR(product, viewer);
   ========================================================================== */

const ModelViewer = (() => {
  const LIBRARY_URL = "https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js";
  const ZOOM_STEP = 0.8; // multiply camera radius by this when zooming in
  let libraryPromise = null;

  /** Load the model-viewer library once, the first time a viewer is needed. */
  function loadLibrary() {
    if (customElements.get("model-viewer")) return Promise.resolve();
    if (!libraryPromise) {
      libraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.type = "module";
        script.src = LIBRARY_URL;
        script.onerror = () => reject(new Error("3D viewer library failed to load"));
        document.head.append(script);
        customElements.whenDefined("model-viewer").then(resolve);
      });
    }
    return libraryPromise;
  }

  function controlsMarkup() {
    return `
      <div class="viewer-controls" role="toolbar" aria-label="3D view controls">
        <button class="viewer-controls__btn" type="button" data-viewer-action="orbit" aria-pressed="false" aria-label="Auto-rotate model" title="Auto-rotate">${Icons.svg("rotate-3d")}</button>
        <button class="viewer-controls__btn" type="button" data-viewer-action="zoom-in" aria-label="Zoom in" title="Zoom in">${Icons.svg("plus")}</button>
        <button class="viewer-controls__btn" type="button" data-viewer-action="zoom-out" aria-label="Zoom out" title="Zoom out">${Icons.svg("minus")}</button>
        <button class="viewer-controls__btn" type="button" data-viewer-action="reset" aria-label="Reset view" title="Reset view">${Icons.svg("rotate-ccw")}</button>
      </div>`;
  }

  /**
   * Render an interactive viewer for `product` inside `container`.
   * options.controls  – show the floating control bar (default true)
   * options.autoRotate – start slowly rotating (default false)
   * options.badge     – label for the corner badge (null hides it)
   */
  async function mount(container, product, options = {}) {
    const { controls = true, autoRotate = false, badge = "3D Preview" } = options;
    const model = getProductModel(product);

    container.classList.add("viewer");
    if (!model) {
      // No 3D asset for this piece: show its photograph instead of a broken viewer.
      showFallback(container, product, "A 3D model of this piece isn't available yet — here's the studio photograph.");
      return null;
    }
    container.innerHTML = `
      ${badge ? `<span class="badge badge--corner">${Icons.svg("box", "icon--sm")}${badge}</span>` : ""}
      <div class="viewer__status" data-viewer-status>
        <span class="viewer__progress"><span data-viewer-progress></span></span>
        <span>Loading 3D model…</span>
      </div>
      ${controls ? controlsMarkup() : ""}`;

    try {
      await loadLibrary();
    } catch (error) {
      showError(container, product);
      return null;
    }

    const viewer = document.createElement("model-viewer");
    const attributes = {
      src: model.src,
      alt: `3D model of the ${product.name}`,
      "camera-controls": "",
      "touch-action": "pan-y",
      "interaction-prompt": "none",
      "camera-orbit": model.cameraOrbit,
      "min-camera-orbit": "auto auto 40%",
      "max-camera-orbit": "auto auto 220%",
      "shadow-intensity": model.shadowIntensity,
      exposure: model.exposure,
      "environment-image": "neutral",
      "auto-rotate-delay": "0",
      "rotation-per-second": "18deg",
      "ar-placement": model.placement,
      loading: "eager",
    };
    if (model.ar) {
      attributes.ar = "";
      attributes["ar-modes"] = "webxr scene-viewer quick-look";
    }
    if (model.iosSrc) attributes["ios-src"] = model.iosSrc;
    if (autoRotate) attributes["auto-rotate"] = "";
    Object.entries(attributes).forEach(([name, value]) => viewer.setAttribute(name, value));
    viewer.className = "viewer__model";

    // Hide model-viewer's default AR button (AR is triggered from our own buttons)
    // and show the product photograph, cropped to fill, until the model is ready.
    viewer.innerHTML = `
      <span slot="ar-button" hidden></span>
      <img slot="poster" class="viewer__poster" src="${escapeHtml(product.image)}" alt="" />`;

    const status = container.querySelector("[data-viewer-status]");
    const bar = container.querySelector("[data-viewer-progress]");
    viewer.addEventListener("progress", (event) => {
      bar.style.width = `${Math.round(event.detail.totalProgress * 100)}%`;
    });
    viewer.addEventListener("load", () => status.remove());
    viewer.addEventListener("error", () => showError(container, product));

    container.prepend(viewer);
    if (controls) bindControls(container, viewer, model);
    if (autoRotate) container.querySelector('[data-viewer-action="orbit"]')?.setAttribute("aria-pressed", "true");
    return viewer;
  }

  function bindControls(container, viewer, model) {
    container.querySelector(".viewer-controls").addEventListener("click", (event) => {
      const button = event.target.closest("[data-viewer-action]");
      if (!button) return;
      const action = button.dataset.viewerAction;

      if (action === "orbit") {
        const on = !viewer.hasAttribute("auto-rotate");
        viewer.toggleAttribute("auto-rotate", on);
        button.setAttribute("aria-pressed", String(on));
      } else if (action === "zoom-in" || action === "zoom-out") {
        const orbit = viewer.getCameraOrbit();
        const factor = action === "zoom-in" ? ZOOM_STEP : 1 / ZOOM_STEP;
        viewer.cameraOrbit = `${orbit.theta}rad ${orbit.phi}rad ${orbit.radius * factor}m`;
      } else if (action === "reset") {
        viewer.removeAttribute("auto-rotate");
        container.querySelector('[data-viewer-action="orbit"]').setAttribute("aria-pressed", "false");
        viewer.resetTurntableRotation?.();
        viewer.cameraTarget = "auto auto auto";
        viewer.fieldOfView = "auto";
        viewer.cameraOrbit = model.cameraOrbit;
      }
    });
  }

  function showFallback(container, product, message) {
    container.innerHTML = `
      <img class="viewer__fallback" src="${product.image}" alt="${escapeHtml(product.name)}" />
      <p class="viewer__error">${message}</p>`;
  }

  function showError(container, product) {
    showFallback(container, product, "The 3D preview couldn't load. Check your connection and try again.");
  }

  /* ---------------------------------------------------------------------
     Room viewing (AR)
     --------------------------------------------------------------------- */

  /** Launch AR if the device supports it, otherwise explain how to use it. */
  function startAR(product, viewer) {
    if (viewer && viewer.canActivateAR) {
      viewer.activateAR();
      return;
    }
    const model = getProductModel(product);
    if (!model || !model.ar) {
      UI.openModal({
        title: "View in 3D",
        className: "modal--info",
        content: `<div class="prose"><p>${
          model ? "This piece hangs from the ceiling, so room placement isn't available. Rotate and zoom it in 3D instead." : "A 3D model isn't available for this piece yet. See the photographs on the product page."
        }</p></div>`,
      });
      return;
    }
    UI.openModal({
      title: "View in your room",
      className: "modal--ar",
      content: `
        <div class="placement-card">
          <img class="placement-card__image" src="${product.roomImage}" alt="" />
          <div class="placement-card__hint">
            ${Icons.svg("scan")}
            <div><strong>Move your phone slowly</strong><span>Find a clear, flat floor</span></div>
          </div>
        </div>
        <div class="info-panel">
          <p class="info-panel__title">${Icons.svg("circle-check")} Ready to place your ${escapeHtml(product.shortName)}</p>
          <p>Point your camera at the ${model.placement === "wall" ? "wall" : "floor"} and move your phone slowly. When a surface is found, tap to place your piece.</p>
          <p class="info-panel__note">${Icons.svg("move", "icon--sm")} Drag to move · Use two fingers to rotate</p>
        </div>
        <p class="meta-text">Room viewing isn't available on this device. Open this page on a compatible AR-enabled phone or tablet — on desktop you can still rotate and zoom the piece in 3D.</p>`,
    });
  }

  /* ---------------------------------------------------------------------
     Quick view modal (UI kit 08)
     --------------------------------------------------------------------- */

  function openQuickView(productId) {
    const product = getProduct(productId);
    if (!product) return;
    const modal = UI.openModal({
      title: product.name,
      className: "modal--viewer",
      content: `
        <div class="quick-view__stage" data-quick-stage></div>
        <div class="quick-view__meta">
          <span class="meta-text">${escapeHtml(product.finish)}</span>
          <span class="quick-view__price">${formatPrice(product.price)}</span>
        </div>
        ${getProductModel(product)?.ar ? `<button class="btn btn--primary btn--block" type="button" data-quick-ar>${Icons.svg("scan")}View in Your Room</button>` : ""}
        <a class="text-link quick-view__details" href="product.html?id=${product.id}">View full details</a>`,
    });

    let viewer = null;
    mount(modal.querySelector("[data-quick-stage]"), product, { badge: null }).then((el) => (viewer = el));
    modal.querySelector("[data-quick-ar]")?.addEventListener("click", () => startAR(product, viewer));
  }

  return { mount, startAR, openQuickView, loadLibrary };
})();
