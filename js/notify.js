/* ==========================================================================
   Furnora — "Notify me when it's back"
   Shared by the product page and the Concierge so both behave identically.
   The server takes the email from the session, never from this request.
   ========================================================================== */

const Notify = (() => {
  function isAvailable() {
    return Auth.isSignedIn;
  }

  /** Returns { ok } or { ok: false, reason: "auth" | "error" }. Guests are sent to sign in and return to this page. */
  async function request(productId) {
    if (!Auth.isSignedIn) {
      Auth.redirectToLogin("notify");
      return { ok: false, reason: "auth" };
    }
    try {
      await Api.post("/notify", { productId });
      UI.notify("We'll email you when it's back.", "success");
      return { ok: true };
    } catch (error) {
      UI.notify(error.message || "We couldn't save that request. Please try again.", "error");
      return { ok: false, reason: "error" };
    }
  }

  return { isAvailable, request };
})();
