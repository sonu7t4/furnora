/* ==========================================================================
   Furnora — Navigation
   Mobile drawer, header search panel and keyboard handling.
   ========================================================================== */

const Navigation = (() => {
  function init() {
    initDrawer();
    initSearch();
    initAccountMenu();

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (UI.isModalOpen()) UI.closeModal();
      else {
        closeDrawer();
        closeSearch();
        closeAccountMenu(true);
      }
    });
  }

  /* ---- Mobile drawer ---- */

  function initDrawer() {
    document.addEventListener("click", (event) => {
      if (event.target.closest("[data-menu-open]")) openDrawer();
      else if (event.target.closest("[data-menu-close]") || event.target.closest(".drawer__link")) closeDrawer();
    });

    // Close the drawer if the viewport grows past the mobile breakpoint.
    window.matchMedia("(min-width: 768px)").addEventListener("change", (query) => {
      if (query.matches) closeDrawer();
    });
  }

  function openDrawer() {
    const drawer = document.getElementById("mobile-menu");
    if (!drawer) return;
    drawer.hidden = false;
    document.body.classList.add("has-overlay");
    document.querySelector("[data-menu-open]")?.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {
      drawer.classList.add("is-open");
      drawer.querySelector(".drawer__link")?.focus();
    });
  }

  function closeDrawer() {
    const drawer = document.getElementById("mobile-menu");
    if (!drawer || drawer.hidden) return;
    drawer.classList.remove("is-open");
    document.body.classList.remove("has-overlay");
    const trigger = document.querySelector("[data-menu-open]");
    trigger?.setAttribute("aria-expanded", "false");
    setTimeout(() => (drawer.hidden = true), 300);
    trigger?.focus();
  }

  /* ---- Account menu ---- */

  function closeAccountMenu(returnFocus = false) {
    const menu = document.querySelector("[data-account-menu]");
    if (!menu) return;
    const panel = menu.querySelector(".account-menu__panel");
    if (panel.hidden) return;
    menu.classList.remove("is-open");
    menu.querySelector("[data-account-trigger]").setAttribute("aria-expanded", "false");
    setTimeout(() => (panel.hidden = true), 160);
    if (returnFocus) menu.querySelector("[data-account-trigger]").focus();
  }

  function initAccountMenu() {
    const menu = document.querySelector("[data-account-menu]");
    if (!menu) return;
    const trigger = menu.querySelector("[data-account-trigger]");
    const panel = menu.querySelector(".account-menu__panel");

    trigger.addEventListener("click", () => {
      if (menu.classList.contains("is-open")) return closeAccountMenu();
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      requestAnimationFrame(() => menu.classList.add("is-open"));
      panel.querySelector("a")?.focus();
    });
    document.addEventListener("click", (event) => {
      if (!menu.contains(event.target)) closeAccountMenu();
    });
    panel.addEventListener("keydown", (event) => {
      const items = [...panel.querySelectorAll("a, button")];
      const index = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown") items[(index + 1) % items.length].focus();
      else if (event.key === "ArrowUp") items[(index - 1 + items.length) % items.length].focus();
      else return;
      event.preventDefault();
    });
  }

  /* ---- Search ---- */

  function initSearch() {
    const panel = document.getElementById("search-panel");
    if (!panel) return;
    const input = panel.querySelector("[data-search-input]");
    const results = panel.querySelector("[data-search-results]");

    document.addEventListener("click", (event) => {
      if (event.target.closest("[data-search-open]")) {
        panel.hidden ? openSearch() : closeSearch();
      } else if (event.target.closest("[data-search-close]")) {
        closeSearch();
      } else if (!panel.hidden && !event.target.closest(".site-header")) {
        closeSearch();
      }
    });

    let timer;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => renderResults(input.value, results), 180);
    });
  }

  function openSearch() {
    const panel = document.getElementById("search-panel");
    panel.hidden = false;
    document.querySelector("[data-search-open]")?.setAttribute("aria-expanded", "true");
    const input = panel.querySelector("[data-search-input]");
    input.value = new URLSearchParams(location.search).get("q") || "";
    renderResults(input.value, panel.querySelector("[data-search-results]"));
    input.focus();
  }

  function closeSearch() {
    const panel = document.getElementById("search-panel");
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    document.querySelector("[data-search-open]")?.setAttribute("aria-expanded", "false");
  }

  let searchSeq = 0;

  async function renderResults(query, list) {
    const term = query.trim();
    const seq = ++searchSeq;
    if (!term) {
      list.innerHTML = "";
      return;
    }
    let matches;
    try {
      matches = await Catalog.search({ q: term, limit: 5, sort: "popular" });
    } catch (error) {
      if (seq === searchSeq) list.innerHTML = `<li class="search-results__empty">Search is unavailable right now. Please try again.</li>`;
      return;
    }
    if (seq !== searchSeq) return; // a newer keystroke superseded this response
    list.innerHTML = matches.length
      ? matches
          .map(
            (product) => `
            <li>
              <a class="search-result" href="product.html?id=${product.id}">
                <img src="${escapeHtml(product.image)}" alt="" width="48" height="48" />
                <span class="search-result__name">${escapeHtml(product.name)}</span>
                <span class="search-result__price">${formatPrice(product.price)}</span>
              </a>
            </li>`
          )
          .join("") + `<li><a class="search-results__all" href="shop.html?q=${encodeURIComponent(term)}">See all results for “${escapeHtml(term)}”</a></li>`
      : `<li class="search-results__empty">No pieces match “${escapeHtml(term)}”. Try “chair”, “oak” or “lamp”.</li>`;
  }

  return { init, closeSearch };
})();
