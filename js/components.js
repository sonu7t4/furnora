/* ==========================================================================
   Furnora — Shared UI components
   Header, footer, product cards, modal dialog and added-to-cart feedback.
   ========================================================================== */

const UI = (() => {
  const NAV_LINKS = [
    { id: "home", label: "Home", href: "index.html" },
    { id: "shop", label: "Shop", href: "shop.html" },
    { id: "collections", label: "Collections", href: "index.html#collections" },
    { id: "about", label: "About", href: "index.html#about" },
    { id: "sell", label: "Sell", href: "add-listing.html" },
    { id: "chat", label: "Chat", href: "chat.html" },
    { id: "orders", label: "Orders", href: "orders.html" },
  ];

  /* Short content for footer / support links that have no dedicated screen. */
  const INFO_PAGES = {
    contact: {
      title: "Contact us",
      body: "<p>Questions about dimensions, materials, or delivery? Our team is happy to help.</p><p>Email <a class=\"text-link\" href=\"mailto:hello@furnora.example\">hello@furnora.example</a> and we'll reply within one working day.</p>",
    },
    delivery: {
      title: "Delivery & returns",
      body: "<p>Most Furnora orders arrive within 3 days. Available delivery services, charges, and exact timing are shown when you enter your address at checkout.</p><p>Changed your mind? Unused pieces can be returned within 30 days in their original packaging.</p>",
    },
    care: {
      title: "Care guide",
      body: "<p>Natural oak has its own grain and tone. Wipe wood with a soft, dry cloth and keep it out of direct heat.</p><p>Vacuum upholstery gently and spot clean with care using a mild soap and water.</p>",
    },
    "ar-help": {
      title: "AR help",
      body: "<p>Room viewing works on compatible phones and tablets (ARCore on Android, ARKit on iOS).</p><p>Use a well-lit room, leave a clear area of floor, and allow camera access when your device asks. On desktop you can still rotate and zoom every piece in 3D.</p>",
    },
    privacy: {
      title: "Privacy policy",
      body: "<p>We store your name, email address, cart and wishlist so they stay with your account. If you choose to add them, we also keep your phone number, delivery address, date of birth and country of residence; they are optional, only visible to you, and you can edit or clear them any time from your account page. Passwords are hashed and never stored in readable form, and sign-in uses a secure, httpOnly session cookie.</p><p>We don't sell your data or use third-party trackers.</p>",
    },
    terms: {
      title: "Terms of use",
      body: "<p>Product previews are for guidance only. Always check measurements, colors, and clearances before ordering.</p>",
    },
    credits: {
      title: "3D model credits",
      body: "<p>Our 3D furniture previews use models from <a class=\"text-link\" href=\"https://polyhaven.com/models\" target=\"_blank\" rel=\"noopener\">Poly Haven</a>, released under the CC0 public-domain licence. Each product page names the artist who made its model.</p><p>The Sora Lounge Chair model is a Furnora original.</p>",
    },
    checkout: {
      title: "Checkout",
      body: "<p>You'll be able to review delivery options and your final total before placing an order.</p><p>Checkout is not connected in this frontend preview.</p>",
    },
  };

  /* ---------------------------------------------------------------------
     Header
     --------------------------------------------------------------------- */

  function accountMenu() {
    if (!Auth.isSignedIn) {
      return `
        <a class="header-signin" href="login.html" data-signin-link>Sign in</a>
        <a class="icon-btn header-signin-icon" href="login.html" aria-label="Sign in">${Icons.svg("user")}</a>`;
    }
    const first = escapeHtml(Auth.user.name.split(" ")[0]);
    return `
      <div class="account-menu" data-account-menu>
        <button class="icon-btn account-menu__trigger" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu for ${first}" data-account-trigger>
          <span class="account-menu__avatar" aria-hidden="true">${escapeHtml(Auth.user.name.trim().charAt(0).toUpperCase())}</span>
        </button>
        <div class="account-menu__panel" role="menu" aria-label="Account" hidden>
          <div class="account-menu__who">
            <strong>${escapeHtml(Auth.user.name)}</strong>
            <span>${escapeHtml(Auth.user.email)}</span>
          </div>
          <a role="menuitem" href="account.html">${Icons.svg("user", "icon--sm")} My account</a>
          <a role="menuitem" href="wishlist.html">${Icons.svg("heart", "icon--sm")} Wishlist</a>
          <a role="menuitem" href="cart.html">${Icons.svg("bag", "icon--sm")} Cart</a>
          <a role="menuitem" href="orders.html">${Icons.svg("package", "icon--sm")} My orders</a>
          <a role="menuitem" href="add-listing.html">${Icons.svg("plus", "icon--sm")} Sell on Furnora</a>
          <a role="menuitem" href="seller.html">${Icons.svg("sliders", "icon--sm")} Seller dashboard</a>
          <a role="menuitem" href="pricing.html">${Icons.svg("arrow-up-right", "icon--sm")} Pricing</a>
          <div class="mp-mode-switch" role="group" aria-label="Switch between buyer and seller mode">
            <button class="mp-mode-btn" type="button" role="menuitem" data-mp-mode="buyer" aria-pressed="${typeof Marketplace !== "undefined" && Marketplace.mode() === "buyer"}">Buyer</button>
            <button class="mp-mode-btn" type="button" role="menuitem" data-mp-mode="seller" aria-pressed="${typeof Marketplace !== "undefined" && Marketplace.mode() === "seller"}">Seller</button>
          </div>
          ${Auth.isAdmin ? `<a role="menuitem" href="admin.html">${Icons.svg("sliders", "icon--sm")} Admin panel</a>` : ""}
          <button role="menuitem" type="button" data-logout>${Icons.svg("log-out", "icon--sm")} Sign out</button>
        </div>
      </div>`;
  }

  function renderHeader(target, activePage) {
    if (!target) return;
    const links = NAV_LINKS.map(
      (link) => `
        <li><a class="main-nav__link${link.id === activePage ? " is-active" : ""}" href="${link.href}"${
          link.id === activePage ? ' aria-current="page"' : ""
        }>${link.label}</a></li>`
    ).join("");

    target.innerHTML = `
      <div class="site-header__inner container">
        <button class="icon-btn site-header__menu" type="button" aria-label="Open menu" aria-controls="mobile-menu" aria-expanded="false" data-menu-open>
          ${Icons.svg("menu", "icon--lg")}
        </button>
        <a class="wordmark" href="index.html" aria-label="Furnora home">Furnora</a>
        <nav class="main-nav" aria-label="Primary"><ul class="main-nav__list">${links}</ul></nav>
        <div class="header-actions">
          <button class="icon-btn" type="button" aria-label="Search" aria-expanded="false" aria-controls="search-panel" data-search-open>${Icons.svg("search")}</button>
          <a class="icon-btn icon-btn--wish" href="wishlist.html" aria-label="Wishlist">${Icons.svg("heart")}<span class="header-actions__count header-actions__count--wish" data-wish-count hidden>0</span></a>
          <a class="icon-btn icon-btn--bag" href="cart.html" aria-label="Cart">
            ${Icons.svg("bag")}<span class="header-actions__count" data-cart-count>0</span>
          </a>
          ${accountMenu()}
        </div>
      </div>

      <div class="search-panel" id="search-panel" hidden>
        <div class="container search-panel__inner">
          <form class="search-field" role="search" action="shop.html" data-search-form>
            ${Icons.svg("search")}
            <label class="visually-hidden" for="site-search">Search furniture</label>
            <input class="search-field__input" id="site-search" name="q" type="search" placeholder="Search furniture" autocomplete="off" data-search-input />
            <button class="search-field__clear" type="button" aria-label="Close search" data-search-close>${Icons.svg("x", "icon--sm")}</button>
          </form>
          <ul class="search-results" data-search-results aria-live="polite"></ul>
        </div>
      </div>`;

    const drawer = document.createElement("div");
    drawer.className = "drawer";
    drawer.id = "mobile-menu";
    drawer.hidden = true;
    drawer.innerHTML = `
      <div class="drawer__backdrop" data-menu-close></div>
      <nav class="drawer__panel" aria-label="Mobile">
        <div class="drawer__head">
          <span class="wordmark wordmark--sm">Furnora</span>
          <button class="icon-btn" type="button" aria-label="Close menu" data-menu-close>${Icons.svg("x", "icon--lg")}</button>
        </div>
        <ul class="drawer__list">${links.replaceAll("main-nav__link", "drawer__link")}</ul>
        <div class="drawer__foot">
          <a class="drawer__secondary" href="wishlist.html">${Icons.svg("heart")} Wishlist</a>
          <a class="drawer__secondary" href="cart.html">${Icons.svg("bag")} Cart</a>
          <a class="drawer__secondary" href="add-listing.html">${Icons.svg("plus")} Sell on Furnora</a>
          <a class="drawer__secondary" href="orders.html">${Icons.svg("package")} My orders</a>
          <a class="drawer__secondary" href="chat.html">${Icons.svg("message")} Chat</a>
          ${
            Auth.isSignedIn
              ? `<a class="drawer__secondary" href="account.html">${Icons.svg("user")} Account</a><a class="drawer__secondary" href="seller.html">${Icons.svg("sliders")} Seller dashboard</a>${Auth.isAdmin ? `<a class="drawer__secondary" href="admin.html">${Icons.svg("sliders")} Admin</a>` : ""}<button class="drawer__secondary" type="button" data-logout>${Icons.svg("log-out")} Sign out</button>`
              : `<a class="drawer__secondary" href="login.html">${Icons.svg("user")} Sign in</a>`
          }
        </div>
      </nav>`;
    document.body.append(drawer);
  }

  /* ---------------------------------------------------------------------
     Footer
     --------------------------------------------------------------------- */

  function renderFooter(target) {
    if (!target) return;
    const shopLinks = Catalog.rooms.map((room) => `<li><a class="footer-link" href="shop.html?room=${room.id}">${room.label}</a></li>`).join("");

    target.innerHTML = `
      <div class="container">
        <div class="site-footer__content">
          <div class="site-footer__brand">
            <a class="wordmark wordmark--footer" href="index.html">Furnora</a>
            <p class="site-footer__text">Thoughtful furniture. Meaningful spaces. Contemporary pieces for the way you live.</p>
            <ul class="social-links">
              <li><a href="https://www.instagram.com/" target="_blank" rel="noopener" aria-label="Instagram">${Icons.svg("instagram", "icon--sm")}</a></li>
              <li><a href="https://www.facebook.com/" target="_blank" rel="noopener" aria-label="Facebook">${Icons.svg("facebook", "icon--sm")}</a></li>
              <li><a href="https://www.youtube.com/" target="_blank" rel="noopener" aria-label="YouTube">${Icons.svg("youtube", "icon--sm")}</a></li>
            </ul>
          </div>
          <div class="site-footer__links">
            <div class="link-group">
              <h2 class="link-group__title">Shop</h2>
              <ul>${shopLinks}</ul>
            </div>
            <div class="link-group">
              <h2 class="link-group__title">Support</h2>
              <ul>
                <li><button class="footer-link" type="button" data-info="contact">Contact us</button></li>
                <li><button class="footer-link" type="button" data-info="delivery">Delivery &amp; returns</button></li>
                <li><button class="footer-link" type="button" data-info="care">Care guide</button></li>
                <li><button class="footer-link" type="button" data-info="ar-help">AR help</button></li>
              </ul>
            </div>
            <div class="link-group">
              <h2 class="link-group__title">About</h2>
              <ul>
                <li><a class="footer-link" href="index.html#about">Our story</a></li>
                <li><a class="footer-link" href="index.html#materials">Our materials</a></li>
                <li><a class="footer-link" href="index.html#ar-experience">Design approach</a></li>
                <li><a class="footer-link" href="add-listing.html">Sell on Furnora</a></li>
                <li><a class="footer-link" href="pricing.html">Pricing</a></li>
              </ul>
            </div>
          </div>
        </div>
        <div class="site-footer__legal">
          <p>© 2026 Furnora. All rights reserved.</p>
          <ul class="site-footer__policies">
            <li><button class="footer-link" type="button" data-info="privacy">Privacy policy</button></li>
            <li><button class="footer-link" type="button" data-info="terms">Terms of use</button></li>
            <li><button class="footer-link" type="button" data-info="credits">3D model credits</button></li>
          </ul>
        </div>
      </div>`;
  }

  function updateCounts() {
    const saved = Store.getWishlist().length;
    document.querySelectorAll("[data-wish-count]").forEach((el) => {
      el.hidden = saved === 0;
      el.textContent = saved;
      el.closest("a")?.setAttribute("aria-label", `Wishlist, ${saved} saved`);
    });
    const count = Store.cartCount();
    document.querySelectorAll("[data-cart-count]").forEach((el) => {
      if (el.textContent !== String(count)) {
        el.textContent = count;
        el.classList.remove("is-bumped");
        void el.offsetWidth; // restart the animation
        el.classList.add("is-bumped");
      }
      el.closest("a")?.setAttribute("aria-label", `Cart, ${count} item${count === 1 ? "" : "s"}`);
    });
  }

  /* ---------------------------------------------------------------------
     Product card
     variant: "default" | "wishlist"
     --------------------------------------------------------------------- */

  function productCard(product, variant = "default", index = 0) {
    const url = `product.html?id=${encodeURIComponent(product.id)}`;
    const name = escapeHtml(product.name);
    const image = escapeHtml(product.image);
    const model = getProductModel(product);
    const saved = Store.isSaved(product.id);
    const isWishlist = variant === "wishlist";
    const mpBadges = typeof Marketplace !== "undefined" ? Marketplace.badgesHTML(product, { include3d: false }) : "";
    const mpSeller = typeof Marketplace !== "undefined" ? Marketplace.sellerLineHTML(product) : "";
    const mpCondition = typeof Marketplace !== "undefined" ? Marketplace.conditionLabel(product) : "";

    const topAction = isWishlist
      ? `<button class="round-btn product-card__save" type="button" aria-label="Remove ${name} from wishlist" data-remove-saved="${product.id}">${Icons.svg("x")}</button>`
      : `<button class="round-btn product-card__save${saved ? " is-saved" : ""}" type="button" aria-pressed="${saved}" aria-label="Save ${name} to wishlist" data-save="${product.id}">${Icons.svg("heart")}</button>`;

    const bottomAction = isWishlist
      ? `<button class="btn btn--secondary btn--block" type="button" data-add-to-cart="${product.id}">Add to Cart</button>`
      : `<a class="text-link product-card__link" href="${url}">View Product</a>`;

    return `
      <article class="product-card${isWishlist ? " product-card--wishlist" : ""}" data-product-id="${product.id}" data-reveal style="--i:${index % 12}">
        <div class="product-card__media">
          <a class="product-card__image-link" href="${url}" tabindex="-1" aria-hidden="true">
            <img class="product-card__image" src="${image}" alt="" loading="lazy" decoding="async" width="306" height="312" />
          </a>
          ${topAction}
          ${model ? `<span class="ar-badge">${Icons.svg("box", "icon--xs")}${model.ar ? "AR Available" : "3D View"}</span>` : ""}
          <button class="btn btn--light product-card__quick" type="button" data-quick-view="${product.id}">Quick View</button>
        </div>
        <div class="product-card__info">
          <h3 class="product-card__name"><a href="${url}">${name}</a></h3>
          <p class="product-card__finish">${escapeHtml(product.finish)}</p>
          ${mpBadges}
          ${mpSeller}
          ${mpCondition ? `<p class="mp-seller-line">Condition: ${mpCondition}${product.city ? ` · ${escapeHtml(product.city)}` : ""}</p>` : product.city ? `<p class="mp-seller-line">${escapeHtml(product.city)}</p>` : ""}
          <div class="product-card__meta">
            <span class="product-card__price">${formatPrice(product.price)}</span>
            <span class="product-card__rating" aria-label="Rated ${product.rating} out of 5 from ${product.reviews} reviews">★ ${product.rating} (${product.reviews})</span>
          </div>
        </div>
        ${bottomAction}
      </article>`;
  }

  /** Placeholder cards shown while the catalogue is loading. */
  function skeletonCards(count = 8) {
    return Array.from({ length: count }, () => `
      <div class="product-card product-card--skeleton" aria-hidden="true">
        <div class="product-card__media skeleton"></div>
        <div class="skeleton skeleton--line"></div>
        <div class="skeleton skeleton--line skeleton--short"></div>
      </div>`).join("");
  }

  /* ---------------------------------------------------------------------
     Modal dialog (shared by quick view, info pages, AR instructions)
     --------------------------------------------------------------------- */

  let activeModal = null;
  let lastFocus = null;

  function openModal({ title, content, className = "", onClose } = {}) {
    closeModal();
    lastFocus = document.activeElement;

    const modal = document.createElement("div");
    modal.className = `modal ${className}`;
    modal.innerHTML = `
      <div class="modal__backdrop" data-modal-close></div>
      <div class="modal__dialog" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">
        <div class="modal__head">
          <h2 class="modal__title" id="modal-title">${title}</h2>
          <button class="icon-btn" type="button" aria-label="Close" data-modal-close>${Icons.svg("x")}</button>
        </div>
        <div class="modal__body">${content}</div>
      </div>`;

    modal.addEventListener("click", (event) => {
      if (event.target.closest("[data-modal-close]")) closeModal();
    });

    document.body.append(modal);
    document.body.classList.add("has-overlay");
    activeModal = { el: modal, onClose };
    requestAnimationFrame(() => {
      modal.classList.add("is-open");
      modal.querySelector(".modal__dialog").focus();
    });
    return modal;
  }

  function closeModal() {
    if (!activeModal) return;
    const { el, onClose } = activeModal;
    activeModal = null;
    el.classList.remove("is-open");
    el.classList.add("is-closing");
    setTimeout(() => el.remove(), 220);
    document.body.classList.remove("has-overlay");
    if (onClose) onClose();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function openInfo(key) {
    const page = INFO_PAGES[key];
    if (page) openModal({ title: page.title, content: `<div class="prose">${page.body}</div>`, className: "modal--info" });
  }

  /* ---------------------------------------------------------------------
     Added-to-cart confirmation (UI kit 07)
     --------------------------------------------------------------------- */

  let toastTimer;

  function showAddedToCart(productId, qty = 1) {
    const product = getProduct(productId);
    if (!product) return;
    document.querySelector(".cart-toast")?.remove();
    clearTimeout(toastTimer);

    const count = Store.cartCount();
    const line = Store.getCart().find((item) => item.id === productId);
    const finish = finishLabel(product, line && line.finish);
    const toast = document.createElement("section");
    toast.className = "cart-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-label", "Added to cart");
    toast.innerHTML = `
      <div class="cart-toast__head">
        ${Icons.svg("circle-check")}
        <p class="cart-toast__message">${escapeHtml(product.shortName)} is in your cart.</p>
        <button class="icon-btn icon-btn--sm" type="button" aria-label="Dismiss" data-toast-close>${Icons.svg("x", "icon--sm")}</button>
      </div>
      <div class="cart-toast__item">
        <img src="${escapeHtml(product.image)}" alt="" width="96" height="96" />
        <div>
          <p class="cart-toast__name">${escapeHtml(product.name)}</p>
          <p class="meta-text">${finish}</p>
          <p class="cart-toast__amount">${qty} × ${formatPrice(product.price)}</p>
        </div>
      </div>
      <div class="cart-toast__summary">
        <span class="meta-text">Cart · ${count} item${count === 1 ? "" : "s"}</span>
        <span>Subtotal ${formatPrice(Store.cartSubtotal())}</span>
      </div>
      <div class="cart-toast__actions">
        <a class="btn btn--primary" href="cart.html">View Cart</a>
        <button class="btn btn--secondary" type="button" data-toast-close>Continue Shopping</button>
      </div>`;

    toast.addEventListener("click", (event) => {
      if (event.target.closest("[data-toast-close]")) dismissToast(toast);
    });
    document.body.append(toast);
    requestAnimationFrame(() => toast.classList.add("is-visible"));
    toastTimer = setTimeout(() => dismissToast(toast), 7000);
  }

  /** Small status message (errors, confirmations). type: "info" | "success" | "error". */
  function notify(message, type = "info") {
    let region = document.querySelector(".flash-region");
    if (!region) {
      region = document.createElement("div");
      region.className = "flash-region";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      document.body.append(region);
    }
    const flash = document.createElement("div");
    flash.className = `flash flash--${type}`;
    flash.innerHTML = `${Icons.svg(type === "error" ? "alert" : "circle-check")}<span></span>`;
    flash.querySelector("span").textContent = message;
    region.append(flash);
    requestAnimationFrame(() => flash.classList.add("is-visible"));
    setTimeout(() => {
      flash.classList.remove("is-visible");
      setTimeout(() => flash.remove(), 300);
    }, type === "error" ? 6000 : 3500);
  }

  /** Queue a message to show on the next page (used across sign-in / sign-out redirects). */
  function queueFlash(message, type = "info") {
    try {
      sessionStorage.setItem("furnora-flash", JSON.stringify({ message, type }));
    } catch (error) {
      /* ignore */
    }
  }

  function showQueuedFlash() {
    try {
      const raw = sessionStorage.getItem("furnora-flash");
      if (!raw) return;
      sessionStorage.removeItem("furnora-flash");
      const { message, type } = JSON.parse(raw);
      notify(message, type);
    } catch (error) {
      /* ignore */
    }
  }

  function dismissToast(toast) {
    toast.classList.remove("is-visible");
    setTimeout(() => toast.remove(), 300);
  }

  return {
    renderHeader,
    renderFooter,
    updateCounts,
    productCard,
    openModal,
    closeModal,
    openInfo,
    showAddedToCart,
    notify,
    queueFlash,
    showQueuedFlash,
    skeletonCards,
    isModalOpen: () => Boolean(activeModal),
  };
})();
