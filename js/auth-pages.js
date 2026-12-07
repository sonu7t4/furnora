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
    // Optional profile fields: empty is fine, anything entered must be valid (mirrors validateProfile in server/http.js).
    phone: (v) => {
      v = v.trim();
      if (!v) return "";
      const digits = v.replace(/\D/g, "").length;
      return !/^\+?[\d\s().-]+$/.test(v) || digits < 7 || digits > 15 ? "Enter a valid phone number (7–15 digits)." : "";
    },
    addressStreet: (v) => (v.trim().length > 120 ? "Street address is too long (120 characters at most)." : ""),
    addressCity: (v) => (v.trim().length > 60 ? "City is too long (60 characters at most)." : ""),
    addressPostal: (v) => {
      v = v.trim();
      return v.length > 12 ? "Postal code is too long (12 characters at most)." : v && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(v) ? "Use letters, numbers, spaces or dashes only." : "";
    },
    residency: (v) => (v.trim().length > 60 ? "Country is too long (60 characters at most)." : ""),
    dateOfBirth: (v) => {
      if (!v) return "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Use a date like 1990-04-23.";
      const [y, m, d] = v.split("-").map(Number);
      const real = new Date(Date.UTC(y, m - 1, d));
      if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return "That date doesn't exist.";
      const now = new Date();
      if (v > todayIso()) return "Date of birth can't be in the future.";
      let age = now.getFullYear() - y;
      if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
      return age < 13 ? "You must be at least 13 years old." : age > 120 ? "Enter a realistic date of birth." : "";
    },
  };
  const OPTIONAL = ["phone", "addressStreet", "addressCity", "addressPostal", "residency", "dateOfBirth"];

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /** Keep the optional date picker within the allowed range. */
  function limitDobInput(input) {
    if (!input) return;
    input.max = todayIso();
    input.min = `${new Date().getFullYear() - 120}-01-01`;
  }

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
    const alert = form.querySelector("[data-form-alert]") || document.querySelector("[data-form-alert]");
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
    if (mode === "signup") {
      OPTIONAL.forEach((name) => (rules[name] = RULES[name]));
      limitDobInput(form.elements.dateOfBirth);
    }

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
      if (firstInvalid) {
        const more = firstInvalid.closest("details");
        if (more) more.open = true;
        return firstInvalid.focus();
      }

      setBusy(submit, true, mode === "signup" ? "Creating account…" : "Signing in…");
      try {
        const user =
          mode === "signup"
            ? await Auth.register(form.elements.name.value, form.elements.email.value, form.elements.password.value, optionalValues(form))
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
        if (invalid) {
          const more = invalid.closest("details");
          if (more) more.open = true;
          invalid.focus();
        }
      }
    });
  }

  /** Optional fields that exist on this form, as { phone: "...", ... } (empty ones are sent too so the server can clear them). */
  function optionalValues(form) {
    const out = {};
    OPTIONAL.forEach((name) => {
      if (form.elements[name]) out[name] = form.elements[name].value;
    });
    return out;
  }

  return { init, RULES, OPTIONAL, setFieldError, setBusy, showAlert, limitDobInput, optionalValues };
})();

const AccountPage = (() => {
  const { RULES, OPTIONAL, setFieldError, setBusy, showAlert, limitDobInput } = AuthPages;
  const EMPTY = "Not added yet";
  const PROFILE_FIELDS = ["name", "email", ...OPTIONAL];

  const set = (name, value) => document.querySelectorAll(`[data-field="${name}"]`).forEach((el) => (el.textContent = value));

  /** Show a value, or a muted "Not added yet" placeholder when it is empty. */
  function setOptional(name, value) {
    document.querySelectorAll(`[data-field="${name}"]`).forEach((el) => {
      el.textContent = value || EMPTY;
      el.classList.toggle("is-empty", !value);
    });
  }

  function formatDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  }

  function render(user) {
    set("name", user.name);
    set("first-name", user.name.split(" ")[0]);
    set("email", user.email);
    set("initial", user.name.trim().charAt(0).toUpperCase());
    set("since", new Date(user.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" }));
    setOptional("phone", user.phone);
    setOptional("address", [user.addressStreet, [user.addressCity, user.addressPostal].filter(Boolean).join(" ")].filter(Boolean).join(", "));
    setOptional("dateOfBirth", formatDate(user.dateOfBirth));
    setOptional("residency", user.residency);

    // Keep the header's account menu in step after a rename or email change.
    const avatar = document.querySelector(".account-menu__avatar");
    if (avatar) avatar.textContent = user.name.trim().charAt(0).toUpperCase();
    const who = document.querySelector(".account-menu__who");
    if (who) {
      const [strong, span] = [who.querySelector("strong"), who.querySelector("span")];
      if (strong) strong.textContent = user.name;
      if (span) span.textContent = user.email;
    }
  }

  function fillForm(form, user) {
    PROFILE_FIELDS.forEach((name) => {
      if (form.elements[name]) form.elements[name].value = user[name] || "";
    });
    PROFILE_FIELDS.forEach((name) => setFieldError(form, name, ""));
    showAlert(form, "");
  }

  /** Blur validates, typing clears a shown error as soon as the value is fixed. */
  function liveValidate(form, rules) {
    Object.keys(rules).forEach((name) => {
      const input = form.elements[name];
      if (!input) return;
      const error = form.querySelector(`[data-error-for="${name}"]`);
      input.addEventListener("blur", () => input.value && setFieldError(form, name, rules[name](input.value)));
      input.addEventListener("input", () => error.textContent && setFieldError(form, name, rules[name](input.value)));
    });
  }

  /** Validate every rule, show errors, return the first invalid input (or null). */
  function validateAll(form, rules) {
    let firstInvalid = null;
    Object.keys(rules).forEach((name) => {
      if (!form.elements[name]) return;
      const message = rules[name](form.elements[name].value);
      setFieldError(form, name, message);
      if (message && !firstInvalid) firstInvalid = form.elements[name];
    });
    return firstInvalid;
  }

  function showServerErrors(form, error) {
    Object.entries(error.fields || {}).forEach(([name, message]) => setFieldError(form, name, message));
    if (!Object.keys(error.fields || {}).length || error.status === 429) showAlert(form, error.message);
    const invalid = form.querySelector(".has-error input");
    if (invalid) invalid.focus();
  }

  function initProfileForm(getUser, onSaved) {
    const form = document.querySelector("[data-profile-form]");
    const view = document.querySelector("[data-profile-view]");
    const edit = document.querySelector("[data-edit-profile]");
    const submit = form.querySelector('[type="submit"]');
    submit.dataset.idleLabel = submit.querySelector("[data-label]").textContent;
    limitDobInput(form.elements.dateOfBirth);

    const rules = { name: RULES.name, email: RULES.email };
    OPTIONAL.forEach((name) => (rules[name] = RULES[name]));
    liveValidate(form, rules);

    const open = (show) => {
      form.hidden = !show;
      view.hidden = show;
      edit.hidden = show;
      if (show) {
        fillForm(form, getUser());
        form.elements.name.focus();
      } else {
        edit.focus();
      }
    };
    edit.addEventListener("click", () => open(true));
    form.querySelector("[data-cancel]").addEventListener("click", () => open(false));
    form.addEventListener("keydown", (event) => event.key === "Escape" && open(false));

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      showAlert(form, "");
      const invalid = validateAll(form, rules);
      if (invalid) return invalid.focus();

      const body = {};
      PROFILE_FIELDS.forEach((name) => (body[name] = form.elements[name].value));
      setBusy(submit, true, "Saving…");
      try {
        const { user } = await Api.patch("/profile", body);
        Auth.setUser(user);
        onSaved(user);
        open(false);
        UI.notify("Profile saved.", "success");
      } catch (error) {
        if (error.status === 401) return Auth.redirectToLogin("expired");
        showServerErrors(form, error);
      }
      setBusy(submit, false);
    });
  }

  function initPasswordForm() {
    const form = document.querySelector("[data-password-form]");
    const submit = form.querySelector('[type="submit"]');
    submit.dataset.idleLabel = submit.querySelector("[data-label]").textContent;

    const rules = {
      currentPassword: RULES.passwordCurrent,
      newPassword: (v) => RULES.passwordNew(v) || (v && v === form.elements.currentPassword.value ? "Choose a password different from your current one." : ""),
      confirmPassword: (v) => (v !== form.elements.newPassword.value ? "The passwords don't match." : ""),
    };
    liveValidate(form, rules);
    // Changing the new password can invalidate the confirmation, so re-check it.
    form.elements.newPassword.addEventListener("input", () => form.elements.confirmPassword.value && setFieldError(form, "confirmPassword", rules.confirmPassword(form.elements.confirmPassword.value)));

    form.querySelectorAll("[data-toggle-password]").forEach((button) =>
      button.addEventListener("click", () => {
        const inputs = [...form.querySelectorAll("[data-password-input]")];
        const show = inputs[0].type === "password";
        inputs.forEach((input) => (input.type = show ? "text" : "password"));
        form.querySelectorAll("[data-toggle-password]").forEach((b) => {
          b.setAttribute("aria-pressed", String(show));
          b.setAttribute("aria-label", show ? "Hide passwords" : "Show passwords");
          b.innerHTML = Icons.svg(show ? "eye-off" : "eye");
        });
      })
    );

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      showAlert(form, "");
      const invalid = validateAll(form, rules);
      if (invalid) return invalid.focus();

      setBusy(submit, true, "Updating…");
      try {
        const result = await Api.post("/profile/password", { currentPassword: form.elements.currentPassword.value, newPassword: form.elements.newPassword.value });
        form.reset();
        ["currentPassword", "newPassword", "confirmPassword"].forEach((name) => setFieldError(form, name, ""));
        UI.notify(result.signedOutElsewhere ? "Password updated. Other devices have been signed out." : "Password updated.", "success");
      } catch (error) {
        if (error.status === 401 && !(error.fields && error.fields.currentPassword)) return Auth.redirectToLogin("expired");
        showServerErrors(form, error);
      }
      setBusy(submit, false);
    });
  }

  async function init() {
    let user = Auth.user;
    render(user);

    initProfileForm(() => user, (next) => {
      user = next;
      render(user);
    });
    initPasswordForm();

    // The session user is cached from page load; fetch the saved profile so the details are current.
    try {
      user = (await Api.get("/profile")).user;
      Auth.setUser(user);
      render(user);
    } catch (error) {
      if (error.status === 401) return Auth.redirectToLogin("expired");
    }

    const renderCounts = () => {
      const cartCount = Store.cartCount();
      const saved = Store.getWishlist().length;
      set("cart-count", `${cartCount} item${cartCount === 1 ? "" : "s"}`);
      set("wishlist-count", `${saved} saved piece${saved === 1 ? "" : "s"}`);
    };
    document.addEventListener("store:change", renderCounts);
    renderCounts();
  }
  return { init };
})();
