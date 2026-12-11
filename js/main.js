/* ==========================================================================
   Furnora — App bootstrap
   Loads the session + catalogue metadata, renders shared chrome, wires global
   (delegated) interactions and starts the script for the current page, chosen
   by <body data-page="...">.
   ========================================================================== */

(() => {
  const PAGE_INIT = {
    home: () => Products.initHome(),
    shop: () => Products.initShop(),
    product: () => Products.initProduct(),
    cart: () => CartPage.init(),
    wishlist: () => WishlistPage.init(),
    viewer: () => Products.initViewerPage(),
    login: () => AuthPages.init("login"),
    signup: () => AuthPages.init("signup"),
    account: () => AccountPage.init(),
    admin: () => AdminPage.init(),
    storefront: () => Products.initStorefront(),
    orders: () => (typeof Marketplace !== "undefined" ? Marketplace.initOrdersPage() : null),
    chat: () => null, // js/chat.js self-initialises on DOMContentLoaded
    seller: () => null, // js/seller.js self-initialises on DOMContentLoaded
    pricing: () => null, // js/pricing.js self-initialises on DOMContentLoaded
    "add-listing": () => null, // js/add-listing.js self-initialises on DOMContentLoaded
  };

  /* Which header link is highlighted for each page. */
  const ACTIVE_NAV = { home: "home", shop: "shop", product: "shop" };

  /* Pages that only make sense for a signed-in account. */
  const PROTECTED = new Set(["cart", "wishlist", "account", "admin", "orders", "chat", "seller", "add-listing"]);

  async function init() {
    const page = document.body.dataset.page;
    Icons.inject();

    // Session and catalogue metadata load in parallel; a failed catalogue call must not break the chrome.
    await Promise.all([Auth.init(), Catalog.loadMeta().catch(() => null)]);

    if (PROTECTED.has(page) && !Auth.isSignedIn) {
      Auth.redirectToLogin("page");
      return;
    }
    if (page === "admin" && !Auth.isAdmin) {
      location.replace("index.html"); // the server also refuses this page and every /api/admin route
      return;
    }
    if ((page === "login" || page === "signup") && Auth.isSignedIn) {
      location.replace(Auth.safeNext(new URLSearchParams(location.search).get("next")));
      return;
    }

    UI.renderHeader(document.querySelector("[data-site-header]"), ACTIVE_NAV[page]);
    UI.renderFooter(document.querySelector("[data-site-footer]"));
    Navigation.init();
    bindGlobalActions();
    Reveal.init();
    UI.showQueuedFlash();

    await Store.init();
    UI.updateCounts();
    if (page !== "admin") Chatbot.init();
    document.addEventListener("store:change", () => {
      UI.updateCounts();
      syncSaveButtons();
    });

    if (PAGE_INIT[page]) await PAGE_INIT[page]();
    document.body.classList.add("is-ready");
  }

  /** Card and footer actions work the same on every page, so they are delegated once. */
  function bindGlobalActions() {
    document.addEventListener("click", async (event) => {
      const target = event.target;

      const save = target.closest("[data-save]");
      if (save) {
        save.classList.add("is-popping");
        save.addEventListener("animationend", () => save.classList.remove("is-popping"), { once: true });
        Store.toggleSaved(save.dataset.save);
        return;
      }

      const removeSaved = target.closest("[data-remove-saved]");
      if (removeSaved) {
        Store.toggleSaved(removeSaved.dataset.removeSaved);
        return;
      }

      const add = target.closest("[data-add-to-cart]");
      if (add) {
        if (add.disabled) return;
        add.disabled = true;
        const ok = await Store.addToCart(add.dataset.addToCart);
        add.disabled = false;
        if (ok) {
          add.classList.add("is-added");
          setTimeout(() => add.classList.remove("is-added"), 900);
          UI.showAddedToCart(add.dataset.addToCart);
        }
        return;
      }

      const quick = target.closest("[data-quick-view]");
      if (quick) {
        ModelViewer.openQuickView(quick.dataset.quickView);
        return;
      }

      const info = target.closest("[data-info]");
      if (info) {
        UI.openInfo(info.dataset.info);
        return;
      }

      if (target.closest("[data-logout]")) {
        await Auth.logout();
        UI.queueFlash("You've been signed out.", "success");
        location.href = "index.html";
      }
    });
  }

  function syncSaveButtons() {
    document.querySelectorAll("[data-save]").forEach((button) => {
      const saved = Store.isSaved(button.dataset.save);
      button.classList.toggle("is-saved", saved);
      button.setAttribute("aria-pressed", String(saved));
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
