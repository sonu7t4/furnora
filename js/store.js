/* ==========================================================================
   Furnora — Client state (cart & wishlist)
   Both lists belong to the signed-in account and are stored in PostgreSQL via
   the API. This module keeps a local mirror so the UI can read synchronously,
   and broadcasts a "store:change" event so any component can re-render.
   Visitors who are not signed in are sent to the login page instead.
   ========================================================================== */

const Store = (() => {
  const MAX_QTY = 10;
  let cart = []; // [{ id, qty, finish, product }]
  let wishlist = []; // [product]

  const emit = () => document.dispatchEvent(new CustomEvent("store:change"));

  function setCart(items) {
    cart = items;
    Catalog.remember(items.map((line) => line.product));
  }

  function setWishlist(items) {
    wishlist = items;
    Catalog.remember(items);
  }

  /** Load the account's cart and wishlist (no-op for guests). */
  async function init() {
    if (!Auth.isSignedIn) {
      cart = [];
      wishlist = [];
      return emit();
    }
    try {
      const [cartData, wishData] = await Promise.all([Api.get("/cart"), Api.get("/wishlist")]);
      setCart(cartData.items);
      setWishlist(wishData.items);
    } catch (error) {
      if (error.status !== 401) UI.notify(error.message, "error");
    }
    emit();
  }

  /** Guests are redirected to sign in; returns true when the caller may continue. */
  function requireSignIn(reason, pending) {
    if (Auth.isSignedIn) return true;
    Auth.redirectToLogin(reason, pending);
    return false;
  }

  async function guard(action) {
    try {
      return await action();
    } catch (error) {
      if (error.status === 401) Auth.redirectToLogin("expired");
      else UI.notify(error.message, "error");
      return false;
    }
  }

  /* ---- Cart ---- */

  const getCart = () => cart;
  const cartCount = () => cart.reduce((sum, line) => sum + line.qty, 0);
  const cartSubtotal = () => cart.reduce((sum, line) => sum + line.product.price * line.qty, 0);

  function addToCart(id, qty = 1, finish) {
    if (!requireSignIn("cart", { type: "cart", id, qty, finish })) return Promise.resolve(false);
    return guard(async () => {
      setCart((await Api.post("/cart/items", { productId: id, qty, finish })).items);
      emit();
      return true;
    });
  }

  function setQuantity(id, qty) {
    const quantity = Math.max(1, Math.min(MAX_QTY, qty));
    return guard(async () => {
      setCart((await Api.patch(`/cart/items/${encodeURIComponent(id)}`, { qty: quantity })).items);
      emit();
      return true;
    });
  }

  function removeFromCart(id) {
    return guard(async () => {
      setCart((await Api.delete(`/cart/items/${encodeURIComponent(id)}`)).items);
      emit();
      return true;
    });
  }

  /* ---- Wishlist ---- */

  const isSaved = (id) => wishlist.some((product) => product.id === id);
  const getWishlist = () => wishlist;

  /** Optimistic toggle: the heart responds instantly and rolls back if the server refuses. */
  function toggleSaved(id) {
    if (!requireSignIn("wishlist", { type: "wishlist", id })) return Promise.resolve(false);
    const before = wishlist;
    const product = getProduct(id);
    wishlist = isSaved(id) ? wishlist.filter((item) => item.id !== id) : product ? [product, ...wishlist] : wishlist;
    emit();
    const saving = isSaved(id);

    return guard(async () => {
      const data = saving ? await Api.put(`/wishlist/${encodeURIComponent(id)}`) : await Api.delete(`/wishlist/${encodeURIComponent(id)}`);
      setWishlist(data.items);
      emit();
      return true;
    }).then((ok) => {
      if (!ok) {
        wishlist = before;
        emit();
      }
      return ok;
    });
  }

  /** Run an action the visitor attempted before signing in. */
  async function replay(pending) {
    if (!pending || !getProduct(pending.id) && !(await Catalog.fetchProduct(pending.id).catch(() => null))) return;
    if (pending.type === "cart") await addToCart(pending.id, pending.qty || 1, pending.finish);
    else if (pending.type === "wishlist" && !isSaved(pending.id)) await toggleSaved(pending.id);
  }

  return { init, getCart, addToCart, setQuantity, removeFromCart, cartCount, cartSubtotal, isSaved, toggleSaved, getWishlist, requireSignIn, replay };
})();
