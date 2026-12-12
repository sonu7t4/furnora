/* ==========================================================================
   Furnora Concierge — a small rule-based help desk (no AI, no external services)
   Keyword intents + quick-reply chips + short honest answers. Stock answers
   come straight from the catalogue API; nothing is claimed that the data
   doesn't say. Notify-me goes through the shared Notify helper.
   ========================================================================== */

const Chatbot = (() => {
  const STORE_KEY = "furnora-chat";
  const MAX_MESSAGES = 60;
  const DEFAULT_CHIPS = ["How do I order?", "Delivery time", "Is a piece in stock?", "Create an account", "Talk to a person"];

  // Words that carry intent but don't name a piece.
  const STOP_WORDS = new Set(
    ("a an the is are was do does you have has any in on at of for to it its this that there be got get me my i we our your can could would " +
      "please available availability stock stocked instock out back notify notified waitlist wait list when will if still what about piece pieces product item items " +
      "sell selling carry carrying looking look want need im hi hello hey tell show find").split(" ")
  );

  let panel;
  let launcher;
  let log;
  let chips;
  let input;
  let messages = []; // [{ from, text, actions?, products?: [id], searchQuery? }]
  let awaitingProduct = false;
  let currentProduct = null; // product on the page, when on product.html / ar-viewer.html
  const inFlight = new Set();

  /* ---- Persistence (transcript only, no personal data) ---- */

  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ messages: messages.slice(-MAX_MESSAGES), awaitingProduct }));
    } catch (error) {
      /* storage unavailable: the chat still works for this page */
    }
  }

  function load() {
    try {
      const data = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
      if (data && Array.isArray(data.messages)) {
        messages = data.messages;
        awaitingProduct = Boolean(data.awaitingProduct);
      }
    } catch (error) {
      messages = [];
    }
  }

  /* ---- Rendering (textContent only: product and user text is never parsed as HTML) ---- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stockText(product) {
    if (product.stock === "out_of_stock") return "Out of stock";
    if (product.stock === "low_stock") return `Only ${product.stockQty} left`;
    return "In stock";
  }

  function renderProductCard(product) {
    const card = el("a", "chat-product");
    card.href = `product.html?id=${encodeURIComponent(product.id)}`;
    const img = el("img", "chat-product__image");
    img.src = product.image;
    img.alt = "";
    img.loading = "lazy";
    const body = el("span", "chat-product__body");
    body.append(el("span", "chat-product__name", product.name), el("span", "chat-product__price", formatPrice(product.price)));
    body.append(el("span", `stock-badge stock-badge--${product.stock}`, stockText(product)));
    card.append(img, body);
    return card;
  }

  function renderAction(action) {
    if (action.type === "notify") {
      const button = el("button", "chat-action chat-action--primary");
      button.type = "button";
      button.dataset.chatNotify = action.productId;
      button.innerHTML = Icons.svg("bell", "icon--sm");
      button.append(el("span", "", action.label));
      return button;
    }
    if (action.type === "info") {
      const button = el("button", "chat-action");
      button.type = "button";
      button.dataset.chatInfo = action.key;
      button.append(el("span", "", action.label));
      return button;
    }
    const link = el("a", "chat-action" + (action.primary ? " chat-action--primary" : ""));
    link.href = action.href;
    link.append(el("span", "", action.label));
    return link;
  }

  async function renderMessage(message) {
    const row = el("div", `chat-msg chat-msg--${message.from}`);
    const bubble = el("div", "chat-msg__bubble", message.text);
    row.append(bubble);

    if (message.products && message.products.length) {
      const list = el("div", "chat-products");
      const found = await Promise.all(
        message.products.map((id) => Catalog.get(id) || Catalog.fetchProduct(id).then((data) => data.product).catch(() => null))
      );
      found.filter(Boolean).forEach((product) => list.append(renderProductCard(product)));
      if (list.children.length) row.append(list);
    }
    if (message.actions && message.actions.length) {
      const actions = el("div", "chat-actions");
      message.actions.forEach((action) => actions.append(renderAction(action)));
      row.append(actions);
    }
    return row;
  }

  async function renderLog() {
    const rows = await Promise.all(messages.map(renderMessage));
    log.replaceChildren(...rows);
    log.scrollTop = log.scrollHeight;
  }

  async function push(message) {
    messages.push(message);
    save();
    const row = await renderMessage(message);
    log.append(row);
    log.scrollTop = log.scrollHeight;
  }

  function renderChips(labels) {
    chips.replaceChildren(
      ...labels.map((label) => {
        const chip = el("button", "chat-chip", label);
        chip.type = "button";
        chip.dataset.chatChip = label;
        return chip;
      })
    );
  }

  /* ---- Context ---- */

  function pageName() {
    return document.body.dataset.page || "";
  }

  async function detectProduct() {
    const page = pageName();
    if (page !== "product" && page !== "ar-viewer") return;
    const id = new URLSearchParams(location.search).get("id");
    if (!id) return;
    try {
      currentProduct = (await Catalog.fetchProduct(id)).product;
    } catch (error) {
      currentProduct = null;
    }
  }

  function chipsForPage() {
    if (currentProduct) {
      const labels = ["Is it in stock?"];
      if (currentProduct.stock === "out_of_stock") labels.push("Get notified when it's back");
      if (currentProduct.model) labels.push("View in AR");
      labels.push("Delivery time", "Talk to a person");
      return labels;
    }
    const page = pageName();
    if (page === "cart") return ["How do I order?", "Delivery time", "Returns", "Talk to a person"];
    if (page === "wishlist") return ["How do I order?", "Is a piece in stock?", "Delivery time", "Talk to a person"];
    if (page === "login" || page === "signup") return ["Create an account", "Talk to a person"];
    return DEFAULT_CHIPS;
  }

  /* ---- Knowledge base ---- */

  const SHOP = { type: "link", label: "Browse the shop", href: "shop.html" };

  const ANSWERS = {
    account: () => ({
      text: "Tap Sign in in the header, then choose Create account. You'll need your name, an email, and a password of 8+ characters with at least one letter and one number. You need an account to use the cart, wishlist and notify-me.",
      actions: [{ type: "link", label: "Create account", href: "signup.html", primary: true }, { type: "link", label: "Sign in", href: "login.html" }],
    }),
    order: () => ({
      text: "Browse the Shop, filter by room, category or price, then open a piece, pick a finish and quantity, and choose Add to Cart. Then go to your Cart and continue to Checkout. If you're signed out you'll be sent to sign in first, and your action carries on afterwards. Checkout isn't connected in this preview, so no real orders can be placed yet.",
      actions: [{ ...SHOP, primary: true }, { type: "link", label: "Open cart", href: "cart.html" }],
    }),
    delivery: () => ({
      text: "Most Furnora orders arrive within 3 days. Charges and exact timing are shown at checkout once you add your address.",
      actions: [{ type: "info", label: "Delivery & returns", key: "delivery" }],
    }),
    returns: () => ({
      text: "Unused pieces can be returned within 30 days in their original packaging.",
      actions: [{ type: "info", label: "Delivery & returns", key: "delivery" }],
    }),
    ar: () => ({
      text: "View in AR works on compatible phones (ARCore on Android, ARKit on iPhone) and lets you place a piece in your room at real size. On a computer you can still rotate and zoom the piece in 3D. A few pieces are photo-only or 3D-only, and their pages say so.",
      actions: [{ type: "link", label: "Open the AR viewer", href: "ar-viewer.html?id=sora-lounge-chair", primary: true }],
    }),
    wishlist: () => ({
      text: "Tap the heart on any piece to save it to your wishlist. It's tied to your account, so it's there next time you sign in. You'll need to be signed in to save.",
      actions: [{ type: "link", label: "Open wishlist", href: "wishlist.html" }],
    }),
    care: () => ({
      text: "Every piece page lists its materials and dimensions. Natural materials vary a little in grain and tone, which is part of their character. Our care guide covers looking after them.",
      actions: [{ type: "info", label: "Care guide", key: "care" }],
    }),
    privacy: () => ({
      text: "We only keep what your account needs: your name, email, cart, wishlist and any notify-me requests, plus the optional profile details you choose to add (phone, address, date of birth, country). You can edit or clear them any time on your account page. This chat's history stays in your browser tab and is cleared when you close it.",
      actions: [{ type: "info", label: "Privacy", key: "privacy" }],
    }),
    contact: () => ({
      text: "You can reach a person at hello@furnora.example. We reply within one working day.",
      actions: [{ type: "info", label: "Contact us", key: "contact", primary: true }],
    }),
    greeting: () => ({ text: "Hi! I can help you find your way around Furnora. What would you like to know?" }),
  };

  const STRONG_INTENTS = new Set(["account", "delivery", "returns", "order", "contact", "greeting"]);

  const INTENTS = [
    ["availability", /\b(availab\w*|in stock|out of stock|stock\w*|do you (have|sell|carry)|notify|notified|back in|waitlist|wait list|sold out)\b/],
    ["account", /\b(account|sign ?up|register|create (an? )?(profile|login)|log ?in|sign ?in|password)\b/],
    ["delivery", /\b(deliver\w*|ship\w*|arriv\w*|how long|3 days|dispatch)\b/],
    ["returns", /\b(return\w*|refund\w*|exchange|money back)\b/],
    ["order", /\b(order\w*|buy\w*|purchas\w*|check ?out|how (do|does|to)|cart|pay\w*)\b/],
    ["ar", /\b(ar|augmented|3d|in (my|your) room|view in|try (it )?at home)\b/],
    ["wishlist", /\b(wish ?list|favou?rite\w*|saved?|heart)\b/],
    ["care", /\b(care|clean\w*|material\w*|maintain\w*|wood|fabric|leather)\b/],
    ["privacy", /\b(privacy|cookies?|my data|gdpr)\b/],
    ["contact", /\b(contact|person|human|someone|agent|support|email|phone|talk)\b/],
    ["greeting", /^(hi|hello|hey|hiya|yo|good (morning|afternoon|evening))\b/],
  ];

  /* ---- Availability + notify ---- */

  /** Strip intent/filler words so "do you have the Sora chair in stock?" searches for "sora chair". */
  function extractTerms(text) {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word && !STOP_WORDS.has(word));
  }

  async function findProducts(terms) {
    if (!terms.length) return [];
    // Whole phrase first, then each plain word on its own (drops tokens like "x" that would match almost anything).
    const singles = terms.filter((term) => term.length >= 3 && /^[a-z]+$/.test(term)).map((term) => (term.length > 3 ? term.replace(/s$/, "") : term));
    const attempts = [terms.join(" "), ...singles];
    for (const q of [...new Set(attempts)]) {
      const results = await Catalog.search({ q, limit: 5 });
      if (results.length) return results;
    }
    return [];
  }

  async function answerStock(product) {
    if (product.stock === "in_stock") {
      return push({ from: "bot", text: `${product.name} is in stock — arrives in 3 days.`, products: [product.id], actions: [{ type: "link", label: "View piece", href: `product.html?id=${encodeURIComponent(product.id)}` }] });
    }
    if (product.stock === "low_stock") {
      return push({ from: "bot", text: `Only ${product.stockQty} left of the ${product.name} — arrives in 3 days.`, products: [product.id], actions: [{ type: "link", label: "View piece", href: `product.html?id=${encodeURIComponent(product.id)}` }] });
    }
    return offerNotify(product);
  }

  async function offerNotify(product) {
    const productUrl = `product.html?id=${encodeURIComponent(product.id)}`;
    if (Notify.isAvailable()) {
      return push({
        from: "bot",
        text: `The ${product.name} is out of stock right now. I can add you to the notify list so you get an email when it's back.`,
        products: [product.id],
        actions: [{ type: "notify", label: "Notify me when it's back", productId: product.id }],
      });
    }
    const href = `login.html?${new URLSearchParams({ next: productUrl, reason: "notify" })}`;
    return push({
      from: "bot",
      text: `The ${product.name} is out of stock right now. You'll need an account so we know where to email you.`,
      products: [product.id],
      actions: [{ type: "link", label: "Sign in to get notified", href, primary: true }],
    });
  }

  async function runNotify(productId, button) {
    if (inFlight.has(productId)) return;
    inFlight.add(productId);
    button.setAttribute("aria-disabled", "true");
    const result = await Notify.request(productId);
    inFlight.delete(productId);
    button.removeAttribute("aria-disabled");
    if (result.ok) {
      await push({ from: "bot", text: `Done — we'll email you at ${Auth.user ? Auth.user.email : "your account email"} when it's back.` });
    } else if (result.reason === "error") {
      await push({ from: "bot", text: "I couldn't save that just now. Please try again in a moment, or contact us." , actions: [{ type: "info", label: "Contact us", key: "contact" }] });
    }
  }

  async function handleAvailability(text) {
    const terms = extractTerms(text);
    if (!terms.length) {
      if (currentProduct) return answerStock(await refreshProduct(currentProduct.id));
      awaitingProduct = true;
      save();
      return push({ from: "bot", text: "Which piece are you asking about? Type its name, for example “Sora lounge chair”." });
    }
    return lookupPiece(terms);
  }

  async function refreshProduct(id) {
    try {
      return (await Catalog.fetchProduct(id)).product;
    } catch (error) {
      return currentProduct;
    }
  }

  async function lookupPiece(terms) {
    const results = await findProducts(terms);
    if (!results.length) {
      return push({
        from: "bot",
        text: "We don't carry that yet. You can browse everything we do have, or contact us.",
        actions: [{ ...SHOP, primary: true }, { type: "info", label: "Contact us", key: "contact" }],
      });
    }
    const shown = results.slice(0, 3);
    if (shown.length === 1) return answerStock(shown[0]);
    return push({
      from: "bot",
      text: "Here's what I found. Open one to see its stock, or ask me about it by name.",
      products: shown.map((p) => p.id),
      actions: [{ type: "link", label: "See all results", href: `shop.html?q=${encodeURIComponent(terms.join(" "))}` }],
    });
  }

  /* ---- Conversation ---- */

  async function respond(text) {
    const lower = text.toLowerCase();

    const intent = INTENTS.find(([, pattern]) => pattern.test(lower));

    if (awaitingProduct) {
      awaitingProduct = false;
      save();
      // A clear question about something else wins over treating the text as a piece name.
      if (!(intent && STRONG_INTENTS.has(intent[0]))) return lookupPiece(extractTerms(text));
    }
    if (intent && intent[0] === "availability") return handleAvailability(text);
    if (intent) return push({ from: "bot", ...ANSWERS[intent[0]]() });

    // No keyword intent: treat it as a product name before giving up.
    const terms = extractTerms(text);
    const results = terms.length ? await findProducts(terms) : [];
    if (results.length) {
      return push({
        from: "bot",
        text: "Here's what I found.",
        products: results.slice(0, 3).map((p) => p.id),
        actions: [{ type: "link", label: "See all results", href: `shop.html?q=${encodeURIComponent(terms.join(" "))}` }],
      });
    }
    return push({
      from: "bot",
      text: "I'm a simple help desk, so I may have missed that. Try one of the quick replies, or contact us and a person will help.",
      actions: [{ type: "info", label: "Contact us", key: "contact", primary: true }],
    });
  }

  const CHIP_HANDLERS = {
    "How do I order?": () => push({ from: "bot", ...ANSWERS.order() }),
    "Delivery time": () => push({ from: "bot", ...ANSWERS.delivery() }),
    Returns: () => push({ from: "bot", ...ANSWERS.returns() }),
    "Create an account": () => push({ from: "bot", ...ANSWERS.account() }),
    "Talk to a person": () => push({ from: "bot", ...ANSWERS.contact() }),
    "Is a piece in stock?": () => handleAvailability(""),
    "Is it in stock?": async () => currentProduct && answerStock(await refreshProduct(currentProduct.id)),
    "Get notified when it's back": async () => {
      if (!currentProduct) return;
      const product = await refreshProduct(currentProduct.id);
      return product.stock === "out_of_stock" ? offerNotify(product) : answerStock(product);
    },
    "View in AR": () =>
      push({
        from: "bot",
        ...ANSWERS.ar(),
        actions: [{ type: "link", label: "Open in the AR viewer", href: `ar-viewer.html?id=${encodeURIComponent(currentProduct ? currentProduct.id : "sora-lounge-chair")}`, primary: true }],
      }),
  };

  async function say(text, handler) {
    await push({ from: "user", text });
    try {
      await handler();
    } catch (error) {
      await push({ from: "bot", text: "Something went wrong on my side. Please try again, or contact us.", actions: [{ type: "info", label: "Contact us", key: "contact" }] });
    }
    renderChips(chipsForPage());
  }

  function greet() {
    const text = currentProduct
      ? `Hi! I can answer questions about the ${currentProduct.name}, delivery, AR, or anything else on Furnora.`
      : "Hi, I'm the Furnora Concierge. I can help you find your way around, explain how ordering and AR work, and check whether a piece is in stock.";
    return push({ from: "bot", text });
  }

  async function startOver() {
    messages = [];
    awaitingProduct = false;
    try {
      sessionStorage.removeItem(STORE_KEY);
    } catch (error) {
      /* ignore */
    }
    log.replaceChildren();
    await greet();
    renderChips(chipsForPage());
  }

  /* ---- Open / close ---- */

  async function open() {
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add("is-open"));
    launcher.setAttribute("aria-expanded", "true");
    if (!messages.length) await greet();
    else if (!log.children.length) await renderLog();
    renderChips(chipsForPage());
    log.scrollTop = log.scrollHeight;
    input.focus();
  }

  function close() {
    panel.classList.remove("is-open");
    launcher.setAttribute("aria-expanded", "false");
    const finish = () => {
      if (!panel.classList.contains("is-open")) panel.hidden = true;
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
    else setTimeout(finish, 250);
    launcher.focus();
  }

  function isOpen() {
    return launcher.getAttribute("aria-expanded") === "true";
  }

  /* ---- Build ---- */

  function build() {
    launcher = el("button", "chat-launcher");
    launcher.type = "button";
    launcher.id = "chat-launcher";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "chat-panel");
    launcher.innerHTML = `${Icons.svg("message")}<span>Need a hand?</span>`;

    panel = el("section", "chat");
    panel.id = "chat-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Furnora Concierge");
    panel.innerHTML = `
      <header class="chat__head">
        <div><p class="chat__title">Furnora Concierge</p><p class="chat__sub">Quick answers, no waiting</p></div>
        <button class="chat__close" type="button" aria-label="Close chat">${Icons.svg("x", "icon--sm")}</button>
      </header>
      <div class="chat__log" role="log" aria-live="polite" aria-label="Conversation"></div>
      <div class="chat__chips" role="group" aria-label="Quick replies"></div>
      <form class="chat__form" autocomplete="off">
        <label class="visually-hidden" for="chat-input">Type your question</label>
        <input class="chat__input" id="chat-input" type="text" maxlength="200" placeholder="Ask about delivery, AR, stock…" />
        <button class="chat__send" type="submit" aria-label="Send">${Icons.svg("send", "icon--sm")}</button>
      </form>
      <footer class="chat__foot">
        <button class="chat__link" type="button" data-chat-contact>Contact us</button>
        <button class="chat__link" type="button" data-chat-reset>Start over</button>
      </footer>`;

    document.body.append(launcher, panel);
    log = panel.querySelector(".chat__log");
    chips = panel.querySelector(".chat__chips");
    input = panel.querySelector(".chat__input");

    launcher.addEventListener("click", () => (isOpen() ? close() : open()));
    panel.querySelector(".chat__close").addEventListener("click", close);
    panel.querySelector("[data-chat-contact]").addEventListener("click", () => UI.openInfo("contact"));
    panel.querySelector("[data-chat-reset]").addEventListener("click", startOver);

    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    });

    panel.querySelector(".chat__form").addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      say(text, () => respond(text));
    });

    panel.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-chat-chip]");
      if (chip) {
        const label = chip.dataset.chatChip;
        say(label, CHIP_HANDLERS[label] || (() => respond(label)));
        return;
      }
      const info = event.target.closest("[data-chat-info]");
      if (info) {
        UI.openInfo(info.dataset.chatInfo);
        return;
      }
      const notify = event.target.closest("[data-chat-notify]");
      if (notify && notify.getAttribute("aria-disabled") !== "true") runNotify(notify.dataset.chatNotify, notify);
    });

    // Keep clear of the add-to-cart toast, which sits in the same corner.
    const syncRaised = () => {
      const toast = document.querySelector(".cart-toast");
      document.body.classList.toggle("chat--raised", Boolean(toast));
      document.body.style.setProperty("--chat-lift", toast ? `${toast.offsetHeight + 12}px` : "0px");
    };
    new MutationObserver(syncRaised).observe(document.body, { childList: true });
    syncRaised();
  }

  async function init() {
    if (document.getElementById("chat-launcher")) return;
    load();
    build();
    await detectProduct();
  }

  return { init };
})();
