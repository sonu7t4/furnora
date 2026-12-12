/* ==========================================================================
   Furnora — Wishlist page
   ========================================================================== */

const WishlistPage = (() => {
  function init() {
    const grid = document.querySelector("[data-wishlist-grid]");
    if (!grid) return;
    document.addEventListener("store:change", render);
    render();
  }

  function render() {
    const items = Store.getWishlist();
    Products.renderGrid(document.querySelector("[data-wishlist-grid]"), items, "wishlist");
    document.querySelector("[data-saved-count]").textContent = `${items.length} saved piece${items.length === 1 ? "" : "s"}`;
    document.querySelector("[data-wishlist-page]").classList.toggle("is-empty", items.length === 0);
  }

  return { init };
})();
