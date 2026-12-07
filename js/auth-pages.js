/* ==========================================================================
   LUMINA — Login / sign-up pages and the account page
   Client-side validation mirrors the server rules (server/http.js); the server
   remains the source of truth and its field errors are shown inline.
   ========================================================================== */

const AuthPages = (() => {
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const REASONS = {
    cart: "Sign in or create an account to add pieces to your cart.",
    wishlist: "Sign in or create an account to save pieces to your wishlist.",
    expired: "Your session has ended. Please sign in again.",
    notify: "Sign in or create an account so we know where to email you when a piece is back.",
    page: "Sign in to see your saved pieces and cart.",
  };

  const RULES = {
    name: (v) => (v.trim().length < 2 || v.trim().length > 60 ? "Enter your name (2–60 characters)." : ""),
    email: (v) => (!EMAIL_RE.test(v.trim()) ? "Enter a valid email address." : ""),
    passwordNew: (v) => (v.length < 8 ? "Use at least 8 characters." : !/[A-Za-z]/.test(v) || !/\d/.test(v) ? "Include at least one letter and one number." : ""),
    passwordCurrent: (v) => (!v ? "Enter your password." : ""),
  };

  function setFieldError(form, name, message) {
    const input = form.elements[name];
    const error = form.querySelector(`[data-error-for="${name}"]`);
    if (!input || !error) return;
    error.textContent = message || "";
    input.closest(".field").classList.toggle("has-error", Boolean(message));
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function setBusy(button, busy, label) {
    button.disabled = busy;
    button.classList.toggle("is-loading", busy);
    button.querySelector("[data-label]").textContent = busy ? label : button.dataset.idleLabel;
  }

  function showAlert(form, message) {
    const alert = document.querySelector("[data-form-alert]");
    alert.textContent = message;
    alert.hidden = !message;
  }

  function init(mode) {
    const form = document.querySelector("[data-auth-form]");
    const params = new URLSearchParams(location.search);
    const next = Auth.safeNext(params.get("next"));
    const submit = form.querySelector('[type="submit"]');
    submit.dataset.idleLabel = submit.querySelector("[data-label]").textContent;

    // Keep the destination when switching between sign in and sign up.
    document.querySelectorAll("[data-auth-switch]").forEach((link) => {
      const q = new URLSearchParams();
      if (params.get("next")) q.set("next", params.get("next"));
      if (params.get("reason")) q.set("reason", params.get("reason"));
      link.href = `${link.getAttribute("href").split("?")[0]}${q.size ? "?" + q : ""}`;
    });

    const reason = REASONS[params.get("reason")] || "";
    const note = document.querySelector("[data-auth-reason]");
    if (reason && note) {
      note.textContent = reason;
      note.hidden = false;
    }

    const rules = {
      name: RULES.name,
      email: RULES.email,
      password: mode === "signup" ? RULES.passwordNew : RULES.passwordCurrent,
    };

    // Validate a field when the user leaves it, and clear its error as they fix it.
    Object.keys(rules).forEach((name) => {
      const input = form.elements[name];
      if (!input) return;
      input.addEventListener("blur", () => input.value && setFieldError(form, name, rules[name](input.value)));
      input.addEventListener("input", () => form.querySelector(`[data-error-for="${name}"]`).textContent && setFieldError(form, name, rules[name](input.value)));
    });

    form.querySelectorAll("[data-toggle-password]").forEach((button) =>
      button.addEventListener("click", () => {
        const input = form.elements.password;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.setAttribute("aria-pressed", String(show));
        button.setAttribute("aria-label", show ? "Hide password" : "Show password");
        button.innerHTML = Icons.svg(show ? "eye-off" : "eye");
      })
    );

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      showAlert(form, "");
      let firstInvalid = null;
      Object.keys(rules).forEach((name) => {
        if (!form.elements[name]) return;
        const message = rules[name](form.elements[name].value);
        setFieldError(form, name, message);
        if (message && !firstInvalid) firstInvalid = form.elements[name];
      });
      if (firstInvalid) return firstInvalid.focus();

      setBusy(submit, true, mode === "signup" ? "Creating account…" : "Signing in…");
      try {
        const user =
          mode === "signup"
            ? await Auth.register(form.elements.name.value, form.elements.email.value, form.elements.password.value)
            : await Auth.login(form.elements.email.value, form.elements.password.value);
        UI.queueFlash(mode === "signup" ? `Welcome to LUMINA, ${user.name.split(" ")[0]}.` : `Welcome back, ${user.name.split(" ")[0]}.`, "success");
        await Store.init();
        await Store.replay(Auth.takePending());
        location.href = next;
      } catch (error) {
        setBusy(submit, false);
        Object.entries(error.fields || {}).forEach(([name, message]) => setFieldError(form, name, message));
        if (!Object.keys(error.fields || {}).length || error.status === 401 || error.status === 429) showAlert(form, error.message);
        const invalid = form.querySelector(".has-error input");
        if (invalid) invalid.focus();
      }
    });
  }

  return { init };
})();

const AccountPage = (() => {
  function init() {
    const user = Auth.user;
    const set = (name, value) => document.querySelectorAll(`[data-field="${name}"]`).forEach((el) => (el.textContent = value));
    set("name", user.name);
    set("first-name", user.name.split(" ")[0]);
    set("email", user.email);
    set("initial", user.name.trim().charAt(0).toUpperCase());
    set("since", new Date(user.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" }));

    const render = () => {
      const cartCount = Store.cartCount();
      const saved = Store.getWishlist().length;
      set("cart-count", `${cartCount} item${cartCount === 1 ? "" : "s"}`);
      set("wishlist-count", `${saved} saved piece${saved === 1 ? "" : "s"}`);
    };
    document.addEventListener("store:change", render);
    render();
  }
  return { init };
})();
