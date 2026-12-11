/* ==========================================================================
   Furnora — Login / sign-up pages and the account page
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
    passwordConfirm: (v, form) => (!v ? "Confirm your password." : (form && v !== form.elements.password.value) ? "Passwords do not match." : ""),
    cnic: (v) => {
      const raw = String(v||"").trim();
      if (!raw) return "CNIC is required.";
      return /^\d{5}-?\d{7}-?\d$/.test(raw) ? "" : "Enter a valid CNIC (e.g. 35201-1234567-1).";
    },
    residentialAddress: (v) => (String(v||"").trim().length < 5 ? "Residential address is required." : ""),
    sellerType: (v) => (["individual","business"].includes(v) ? "" : "Choose a seller type."),
    businessName: (v) => (String(v||"").trim().length < 2 ? "Business/shop name is required." : ""),
    businessAddress: (v) => (String(v||"").trim().length < 5 ? "Business address is required." : ""),
    businessPhone: (v) => RULES.phone(v) || (!String(v||"").trim() ? "Business phone number is required." : ""),
    representativeName: (v) => (String(v||"").trim().length < 2 ? "Representative name is required." : ""),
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
    // Required variants used on the sign-up form (the base rules above stay optional for profile editing).
    phoneRequired: (v) => (!String(v || "").trim() ? "Enter your phone number." : RULES.phone(v)),
    streetRequired: (v) => (String(v || "").trim().length < 5 ? "Enter your street address." : RULES.addressStreet(v)),
    cityRequired: (v) => (!String(v || "").trim() ? "Enter your city." : RULES.addressCity(v)),
    postalRequired: (v) => (!String(v || "").trim() ? "Enter your postal code." : RULES.addressPostal(v)),
    residencyRequired: (v) => (!String(v || "").trim() ? "Enter your country of residence." : RULES.residency(v)),
    storeName: (v) => (String(v || "").trim().length < 2 ? "Enter your store name." : ""),
    storeCity: (v) => (!String(v || "").trim() ? "Enter your store city." : ""),
    storePhone: (v) => (!String(v || "").trim() ? "Enter your store phone number." : RULES.phone(v)),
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
    const rawNext = params.get("next");
    const next = Auth.safeNext(rawNext);
    const submit = form.querySelector('[type="submit"]');
    const submitLabel = submit.querySelector("[data-label]");

    const chooser = document.querySelector("[data-role-choose]");
    const roleBar = document.querySelector("[data-role-bar]");
    const titleEl = document.querySelector("[data-auth-title]");
    const eyebrowEl = document.querySelector("[data-auth-eyebrow]");
    const subEl = document.querySelector("[data-auth-sub]");
    const sellerOnly = Array.from(document.querySelectorAll("[data-seller-only]"));
    let role = ["buyer", "seller"].includes(params.get("role")) ? params.get("role") : "";

    const COPY = {
      signup: {
        buyer: { eyebrow: "Join Furnora", title: "Create your buyer account.", sub: "Save pieces you love, keep your cart safe and check out faster.", submit: "Create buyer account" },
        seller: { eyebrow: "Sell on Furnora", title: "Create your seller account.", sub: "Open your store, list furniture and reach buyers across Pakistan.", submit: "Create seller account" },
      },
      login: {
        buyer: { eyebrow: "Welcome back", title: "Buyer sign in.", sub: "Your cart and wishlist are waiting where you left them.", submit: "Sign in" },
        seller: { eyebrow: "Seller access", title: "Seller sign in.", sub: "Sign in to manage your store, listings and orders.", submit: "Sign in to dashboard" },
      },
    };

    // Keep the destination and chosen role when switching between sign in and sign up.
    function syncSwitchLinks() {
      document.querySelectorAll("[data-auth-switch]").forEach((link) => {
        const q = new URLSearchParams();
        if (rawNext) q.set("next", rawNext);
        if (params.get("reason")) q.set("reason", params.get("reason"));
        if (role) q.set("role", role);
        link.href = `${link.getAttribute("href").split("?")[0]}${q.size ? "?" + q : ""}`;
      });
    }

    function applyRole(nextRole, updateUrl) {
      if (nextRole !== "buyer" && nextRole !== "seller") return;
      role = nextRole;
      if (chooser) chooser.hidden = true;
      if (roleBar) roleBar.hidden = false;
      form.hidden = false;
      document.querySelectorAll("[data-choose-role]").forEach((el) => {
        const active = el.dataset.chooseRole === role;
        el.classList.toggle("is-active", active);
        el.setAttribute("aria-pressed", String(active));
      });
      sellerOnly.forEach((el) => (el.hidden = role !== "seller"));
      const copy = (COPY[mode] || COPY.signup)[role] || {};
      if (eyebrowEl && copy.eyebrow) eyebrowEl.textContent = copy.eyebrow;
      if (titleEl && copy.title) titleEl.textContent = copy.title;
      if (subEl && copy.sub) subEl.textContent = copy.sub;
      if (submitLabel && copy.submit) submitLabel.textContent = copy.submit;
      if (copy.submit) submit.dataset.idleLabel = copy.submit;
      if (role !== "seller") ["storeName", "storeCity", "storePhone"].forEach((name) => setFieldError(form, name, ""));
      syncSwitchLinks();
      if (updateUrl) {
        const q = new URLSearchParams(location.search);
        q.set("role", role);
        history.replaceState(null, "", `${location.pathname}?${q}${location.hash}`);
      }
    }

    document.querySelectorAll("[data-choose-role]").forEach((btn) => {
      btn.addEventListener("click", () => applyRole(btn.dataset.chooseRole, true));
    });

    if (role) {
      applyRole(role, false);
    } else if (chooser) {
      form.hidden = true;
      roleBar.hidden = true;
      syncSwitchLinks();
    } else {
      applyRole("buyer", false);
    }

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
      rules.phone = RULES.phoneRequired;
      rules.addressStreet = RULES.streetRequired;
      rules.addressCity = RULES.cityRequired;
      rules.addressPostal = RULES.postalRequired;
      rules.residency = RULES.residencyRequired;
      rules.dateOfBirth = RULES.dateOfBirth;
      rules.storeName = (v) => (role === "seller" ? RULES.storeName(v) : "");
      rules.storeCity = (v) => (role === "seller" ? RULES.storeCity(v) : "");
      rules.storePhone = (v) => (role === "seller" ? RULES.storePhone(v) : "");
      limitDobInput(form.elements.dateOfBirth);
    }

    // Validate a field when the user leaves it, and clear its error as they fix it.
    Object.keys(rules).forEach((name) => {
      const input = form.elements[name];
      if (!input) return;
      const run = () => rules[name](input.value, form);
      input.addEventListener("blur", () => input.value && setFieldError(form, name, run()));
      input.addEventListener("input", () => form.querySelector(`[data-error-for="${name}"]`).textContent && setFieldError(form, name, run()));
      input.addEventListener("change", () => form.querySelector(`[data-error-for="${name}"]`) && setFieldError(form, name, run()));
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
            ? await Auth.register(form.elements.name.value, form.elements.email.value, form.elements.password.value, { ...optionalValues(form), accountType: "buyer" })
            : await Auth.login(form.elements.email.value, form.elements.password.value);

        // A seller is a buyer account with a store; upgrade the new account right after sign-up.
        if (mode === "signup" && role === "seller") {
          try {
            const result = await Api.post("/marketplace/seller/onboard", {
              storeName: form.elements.storeName.value.trim(),
              city: form.elements.storeCity.value.trim() || "Lahore",
              phone: form.elements.storePhone.value.trim(),
              whatsapp: (form.elements.storeWhatsapp && form.elements.storeWhatsapp.value.trim()) || form.elements.storePhone.value.trim(),
            });
            if (result && result.user) Auth.setUser(result.user);
          } catch (error) {
            try {
              sessionStorage.setItem("furnora-seller-onboard-failed", "1");
            } catch (e) {
              /* storage unavailable: the account page still shows seller onboarding */
            }
          }
        }

        UI.queueFlash(mode === "signup" ? `Welcome to Furnora, ${user.name.split(" ")[0]}.` : `Welcome back, ${user.name.split(" ")[0]}.`, "success");
        await Store.init();
        await Store.replay(Auth.takePending());
        const signedIn = Auth.user || user;
        let destination = next;
        if (!rawNext && role === "seller") destination = signedIn && signedIn.isSeller ? "seller.html" : "account.html";
        location.href = destination;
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
