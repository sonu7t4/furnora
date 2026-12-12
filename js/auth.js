/* ==========================================================================
   Furnora — Authentication state
   The session itself is an httpOnly cookie managed by the server; this module
   only mirrors "who am I" for the UI and handles redirects to sign-in.
   ========================================================================== */

const Auth = (() => {
  const PENDING_KEY = "furnora-pending-action";
  let user = null;

  async function init() {
    try {
      user = (await Api.get("/auth/me")).user;
    } catch (error) {
      user = null;
    }
    return user;
  }

  async function login(email, password) {
    user = (await Api.post("/auth/login", { email, password })).user;
    return user;
  }

  /** `extra` carries optional/profile/registration fields. */
  async function register(name, email, password, extra) {
    const payload = { ...extra, name, email, password };
    const path = payload.accountType === 'seller' ? '/auth/register/seller' : payload.accountType === 'buyer' ? '/auth/register/buyer' : '/auth/register';
    user = (await Api.post(path, payload)).user;
    return user;
  }

  /** Replace the cached user after the profile changes (keeps the header/account menu in step). */
  function setUser(next) {
    user = next;
  }

  async function logout() {
    try {
      await Api.post("/auth/logout");
    } finally {
      user = null;
    }
  }

  /** Only same-origin relative paths are accepted as a post-login destination. */
  function safeNext(value) {
    try {
      const url = new URL(value || "", location.origin);
      if (url.origin !== location.origin) return "index.html";
      const target = url.pathname.replace(/^\//, "") + url.search + url.hash;
      return target && !/^(login|signup)\.html/.test(target) ? target : "index.html";
    } catch (error) {
      return "index.html";
    }
  }

  function currentLocation() {
    return location.pathname.replace(/^\//, "") + location.search + location.hash || "index.html";
  }

  /** Send a visitor to sign in, optionally remembering what they were trying to do. */
  function redirectToLogin(reason, pending) {
    try {
      if (pending) sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      else sessionStorage.removeItem(PENDING_KEY);
    } catch (error) {
      /* storage unavailable: the redirect still works, the action just isn't replayed */
    }
    const params = new URLSearchParams({ next: currentLocation() });
    if (reason) params.set("reason", reason);
    location.href = `login.html?${params}`;
  }

  /** Return (and clear) the action saved before the sign-in redirect. */
  function takePending() {
    try {
      const raw = sessionStorage.getItem(PENDING_KEY);
      sessionStorage.removeItem(PENDING_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  return {
    init,
    login,
    register,
    setUser,
    logout,
    safeNext,
    redirectToLogin,
    takePending,
    get user() {
      return user;
    },
    get isSignedIn() {
      return Boolean(user);
    },
    get isAdmin() {
      return Boolean(user && user.role === "admin");
    },
  };
})();
