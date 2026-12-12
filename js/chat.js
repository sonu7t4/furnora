/* ==========================================================================
   Furnora — Marketplace chat (buyer + seller, one thread)
   Inbox + thread on one page. Sign-in required. The marketplace backend is
   built separately; every call below fails gracefully with a friendly note
   when the chat API is not available yet.
   ========================================================================== */

const ChatPage = (() => {
  const state = {
    chats: [],
    filter: "all",
    query: "",
    activeId: null,
    chat: null,
    messages: [],
    pendingImage: null, // { name, dataUrl } chosen with "Attach photo", sent with the next message
    newChatProduct: null, // product object when ?product= has no chat yet
    pollTimer: null,
  };
  let root;

  const esc = (value) => escapeHtml(String(value ?? ""));
  const qs = (selector, scope = root) => scope.querySelector(selector);
  const qsa = (selector, scope = root) => [...scope.querySelectorAll(selector)];

  /* Prices are PKR. formatPrice is the shared helper; if it still returns a
     non-PKR figure (config.js not yet converted), fall back to Rs. here. */
  const pkr = (value) => {
    const amount = Number(value) || 0;
    try {
      const shown = formatPrice(amount);
      if (/Rs\.?|PKR/.test(shown)) return shown;
    } catch (error) {
      /* fall through to the local PKR format */
    }
    return `Rs. ${amount.toLocaleString("en-PK")}`;
  };

  const initialOf = (name) => (String(name || "?").trim().charAt(0) || "?").toUpperCase();

  function timeAgo(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 60) return "Just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
  }

  const timeOf = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" });
  };

  const dayLabel = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const today = new Date();
    const sameDay = (a, b) => a.toDateString() === b.toDateString();
    if (sameDay(date, today)) return "Today";
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (sameDay(date, yesterday)) return "Yesterday";
    return date.toLocaleDateString("en-PK", { day: "numeric", month: "long", year: "numeric" });
  };

  function fail(error, fallback = "Messages are not available right now. Please try again later.") {
    UI.notify(error && error.message ? error.message : fallback, "error");
  }

  /* ---- Boot ---- */

  async function init() {
    root = document.querySelector("[data-chat-page]");
    if (!root) return;
    await Auth.init();
    if (!Auth.isSignedIn) {
      Auth.redirectToLogin("chat");
      return;
    }
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("submit", onSubmit);
    root.addEventListener("change", onChange);

    const params = new URLSearchParams(location.search);
    const openId = params.get("id");
    const productId = params.get("product");
    const orderId = params.get("order");

    await loadChats();
    if (productId) await startChatForProduct(productId);
    else if (orderId) await startChatForOrder(orderId);
    else if (openId) await openChat(openId, { silent: true });
    renderInbox();
  }

  /* ---- Data ---- */

  async function loadChats() {
    try {
      const data = await Api.get("/marketplace/chat");
      state.chats = Array.isArray(data.chats) ? data.chats : [];
    } catch (error) {
      state.chats = [];
      showInboxError();
      if (error && error.status === 404) {
        UI.notify("Messaging is still being set up. Please check back soon.", "error");
      } else {
        fail(error, "We couldn't load your messages. Please try again later.");
      }
    }
  }

  function showInboxError() {
    const list = qs("[data-chat-list]");
    if (list && !state.chats.length) {
      list.innerHTML = `<div class="chat__empty"><h2>Messages aren't available yet</h2><p>The marketplace chat service is still being connected. Please try again later.</p></div>`;
    }
  }

  /** ?order= opens the chat about the first item of that order. */
  async function startChatForOrder(orderId) {
    try {
      const data = await Api.get(`/marketplace/orders/${encodeURIComponent(orderId)}`);
      const order = data.order || data;
      const items = (order && order.items) || [];
      const productId = items[0] && (items[0].productId || items[0].id);
      if (productId) await startChatForProduct(productId);
      else fail(new Error("That order has no product to chat about."), "We couldn't open a chat for that order.");
    } catch (error) {
      fail(error, "We couldn't open a chat for that order.");
    }
  }

  /** ?product= starts a new chat via POST /marketplace/chat. */
  async function startChatForProduct(productId) {
    try {
      const { chat } = await Api.post("/marketplace/chat", {
        productId,
        message: "Hi, I'm interested in this piece.",
      });
      if (chat && chat.id) {
        await loadChats();
        await openChat(chat.id, { silent: true });
        return;
      }
      throw new Error("No chat was created.");
    } catch (error) {
      /* No chat yet: show the product card with the composer, and create the
         chat when the first real message is sent. */
      try {
        const data = await Catalog.fetchProduct(productId);
        state.newChatProduct = data.product;
        state.activeId = null;
        state.chat = {
          id: null,
          product: data.product,
          otherParty: { name: data.product.sellerName || data.product.storeName || "Seller", storeName: data.product.storeName || "" },
          role: "buying",
        };
        state.messages = [];
        renderThread();
      } catch (productError) {
        fail(productError, "We couldn't open a chat for that product.");
      }
    }
  }

  async function openChat(id, { silent = false } = {}) {
    stopPolling();
    state.activeId = id;
    state.newChatProduct = null;
    renderInbox();
    try {
      const data = await Api.get(`/marketplace/chat/${encodeURIComponent(id)}`);
      state.chat = data.chat || null;
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      const row = state.chats.find((c) => String(c.id) === String(id));
      if (row) row.unread = 0;
      renderInbox();
      renderThread();
      scrollMessagesToBottom();
      startPolling();
    } catch (error) {
      if (!silent) fail(error, "We couldn't open that conversation. Please try again.");
      state.chat = null;
      state.messages = [];
      renderThread();
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      if (!state.activeId || document.hidden) return;
      try {
        const data = await Api.get(`/marketplace/chat/${encodeURIComponent(state.activeId)}`);
        if (data.chat) state.chat = data.chat;
        if (Array.isArray(data.messages)) {
          state.messages = data.messages;
          renderMessages();
        }
      } catch (error) {
        /* keep the thread on screen; the next poll retries */
      }
    }, 20000);
  }

  function stopPolling() {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }

  /* ---- Inbox ---- */

  function filteredChats() {
    const q = state.query.trim().toLowerCase();
    return state.chats.filter((chat) => {
      if (state.filter === "unread" && !chat.unread) return false;
      if (state.filter === "buying" && chat.role !== "buying") return false;
      if (state.filter === "selling" && chat.role !== "selling") return false;
      if (q) {
        const haystack = `${chat.otherParty?.name || ""} ${chat.otherParty?.storeName || ""} ${chat.product?.title || ""} ${chat.lastMessage || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function renderInbox() {
    const list = qs("[data-chat-list]");
    if (!list) return;
    const chats = filteredChats();
    if (!chats.length) {
      list.innerHTML = state.chats.length
        ? `<div class="chat__empty"><p>No conversations match. Try a different search or filter.</p></div>`
        : `<div class="chat__empty"><h2>No messages yet</h2><p>When you message a seller — or a buyer messages you — the conversation will appear here.</p><p><a class="text-link" href="shop.html">Browse furniture</a></p></div>`;
      return;
    }
    list.innerHTML = chats
      .map((chat) => {
        const party = chat.otherParty || {};
        const name = party.storeName || party.name || "Furnora member";
        const product = chat.product || {};
        return `
        <button class="chat__row${String(chat.id) === String(state.activeId) ? " is-active" : ""}" type="button" data-chat-open="${esc(chat.id)}">
          <span class="chat__avatar" aria-hidden="true">${esc(initialOf(party.name || party.storeName))}</span>
          <span class="chat__row-body">
            <span class="chat__row-top">
              <span class="chat__row-name">${esc(name)}${chat.role === "selling" ? ' <span class="chat__role">Selling</span>' : ""}${chat.role === "buying" ? ' <span class="chat__role">Buying</span>' : ""}</span>
              <span class="chat__row-time">${esc(timeAgo(chat.lastAt))}</span>
            </span>
            ${product.title ? `<span class="chat__row-product">${product.image ? `<img src="${esc(product.image)}" alt="" loading="lazy" />` : ""}${esc(product.title)}</span>` : ""}
            <span class="chat__row-last${chat.unread ? " is-unread" : ""}">${esc(chat.lastMessage || "No messages yet")}</span>
          </span>
          ${chat.unread ? `<span class="chat__unread" aria-label="${chat.unread} unread message${chat.unread === 1 ? "" : "s"}">${chat.unread}</span>` : ""}
        </button>`;
      })
      .join("");
  }

  /* ---- Thread ---- */

  function renderThread() {
    const empty = qs("[data-chat-empty]");
    const body = qs("[data-chat-thread-body]");
    if (!state.chat) {
      if (empty) empty.hidden = false;
      if (body) body.hidden = true;
      qs("[data-chat-layout]")?.classList.remove("chat--thread-open");
      return;
    }
    if (empty) empty.hidden = true;
    if (body) body.hidden = false;
    qs("[data-chat-layout]")?.classList.add("chat--thread-open");
    renderProductCard();
    renderMessages();
  }

  function renderProductCard() {
    const box = qs("[data-chat-product]");
    if (!box || !state.chat) return;
    const product = state.chat.product || state.newChatProduct || {};
    const party = state.chat.otherParty || {};
    const roleLabel = state.chat.role === "selling" ? "You're selling" : state.chat.role === "buying" ? "You're buying" : "";
    box.innerHTML = `
      ${product.image ? `<img src="${esc(product.image)}" alt="" />` : ""}
      <div>
        <p class="chat__product-name">${esc(product.title || product.name || "Product")}</p>
        <p class="chat__product-price">${product.price !== undefined && product.price !== null ? esc(pkr(product.price)) : ""}</p>
        <p class="caption-text">Chatting with ${esc(party.storeName || party.name || "Furnora member")}${roleLabel ? ` · <span class="chat__role">${esc(roleLabel)}</span>` : ""}</p>
      </div>
      <div style="margin-left:auto">
        ${product.id ? `<a class="btn btn--secondary btn--sm" href="product.html?id=${encodeURIComponent(product.id)}">View product</a>` : ""}
      </div>`;
  }

  function renderMessages() {
    const box = qs("[data-chat-messages]");
    if (!box) return;
    if (!state.messages.length) {
      box.innerHTML = `<div class="chat__empty"><p>No messages yet. Say hello — ask about availability, delivery to Lahore, or the price.</p></div>`;
      return;
    }
    let lastDay = "";
    box.innerHTML = state.messages
      .map((message) => {
        const day = dayLabel(message.createdAt);
        const dayRow = day && day !== lastDay ? `<p class="chat__day">${esc(day)}</p>` : "";
        lastDay = day || lastDay;
        const mine = Boolean(message.mine);
        const image = message.imageUrl
          ? `<img src="${esc(message.imageUrl)}" alt="Photo shared in chat" loading="lazy" />`
          : "";
        const text = message.text ? `<p>${esc(message.text)}</p>` : "";
        const ticks = mine
          ? `<span class="chat__ticks${message.read ? " is-read" : ""}" aria-label="${message.read ? "Read" : "Sent"}">${message.read ? "✓✓" : "✓"}</span>`
          : "";
        return `${dayRow}
        <div class="chat__msg${mine ? " chat__msg--mine" : ""}">
          ${image}${text}
          <div class="chat__msg-meta"><span>${esc(timeOf(message.createdAt))}</span>${ticks}</div>
        </div>`;
      })
      .join("");
  }

  function scrollMessagesToBottom() {
    const box = qs("[data-chat-messages]");
    if (box) box.scrollTop = box.scrollHeight;
  }

  /* ---- Sending ---- */

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("That photo couldn't be read."));
      reader.readAsDataURL(file);
    });
  }

  async function sendMessage(text, imageUrl) {
    const trimmed = (text || "").trim();
    if (!trimmed && !imageUrl) return;
    if (!state.chat) return;

    /* A chat started from ?product= is created with the first message. */
    if (!state.activeId && state.newChatProduct) {
      try {
        const { chat } = await Api.post("/marketplace/chat", {
          productId: state.newChatProduct.id,
          message: trimmed || "Shared a photo.",
        });
        if (!chat || !chat.id) throw new Error("No chat was created.");
        state.activeId = chat.id;
        state.newChatProduct = null;
        history.replaceState(null, "", `chat.html?id=${encodeURIComponent(chat.id)}`);
        await loadChats();
        await openChat(chat.id, { silent: true });
        if (imageUrl) await sendMessage("", imageUrl);
        return;
      } catch (error) {
        fail(error, "We couldn't start this chat. Please try again.");
        return;
      }
    }

    const optimistic = {
      id: `local-${Date.now()}`,
      mine: true,
      senderName: Auth.user ? Auth.user.name : "You",
      text: trimmed,
      imageUrl: imageUrl || "",
      createdAt: new Date().toISOString(),
      read: false,
    };
    state.messages = [...state.messages, optimistic];
    renderMessages();
    scrollMessagesToBottom();

    try {
      const { message } = await Api.post(`/marketplace/chat/${encodeURIComponent(state.activeId)}/messages`, {
        text: trimmed,
        imageUrl: imageUrl || "",
      });
      if (message) {
        state.messages = state.messages.map((m) => (m.id === optimistic.id ? message : m));
        renderMessages();
        scrollMessagesToBottom();
      }
      const row = state.chats.find((c) => String(c.id) === String(state.activeId));
      if (row) {
        row.lastMessage = trimmed || "Shared a photo.";
        row.lastAt = new Date().toISOString();
        renderInbox();
      }
    } catch (error) {
      state.messages = state.messages.filter((m) => m.id !== optimistic.id);
      renderMessages();
      fail(error, "Your message didn't send. Please try again.");
    }
  }

  function clearComposer() {
    const input = qs("[data-chat-input]");
    if (input) input.value = "";
    const urlInput = qs("[data-chat-image-url]");
    if (urlInput) urlInput.value = "";
    state.pendingImage = null;
    renderAttachPreview();
  }

  function renderAttachPreview() {
    const box = qs("[data-chat-attach-preview]");
    if (!box) return;
    if (!state.pendingImage) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    box.innerHTML = `<img src="${esc(state.pendingImage.dataUrl)}" alt="Photo ready to send" /><span>Photo ready: ${esc(state.pendingImage.name)}</span><button class="btn btn--secondary btn--sm" type="button" data-chat-remove-photo>Remove</button>`;
  }

  /* ---- Events ---- */

  async function onClick(event) {
    const t = event.target;

    const filter = t.closest("[data-chat-filter]");
    if (filter) {
      state.filter = filter.dataset.chatFilter;
      qsa("[data-chat-filter]").forEach((button) => button.setAttribute("aria-pressed", String(button === filter)));
      return renderInbox();
    }

    const open = t.closest("[data-chat-open]");
    if (open) {
      history.replaceState(null, "", `chat.html?id=${encodeURIComponent(open.dataset.chatOpen)}`);
      return openChat(open.dataset.chatOpen);
    }

    if (t.closest("[data-chat-back]")) {
      state.activeId = null;
      state.chat = null;
      state.messages = [];
      stopPolling();
      history.replaceState(null, "", "chat.html");
      return renderThread();
    }

    if (t.closest("[data-chat-remove-photo]")) {
      state.pendingImage = null;
      const fileInput = qs("[data-chat-file]");
      if (fileInput) fileInput.value = "";
      return renderAttachPreview();
    }

    const quick = t.closest("[data-quick-reply]");
    if (quick) {
      await sendMessage(quick.dataset.quickReply, "");
      return;
    }
  }

  function onInput(event) {
    const t = event.target;
    if (t.matches("[data-chat-search]")) {
      state.query = t.value;
      renderInbox();
    }
  }

  async function onChange(event) {
    const t = event.target;
    if (!t.matches("[data-chat-file]")) return;
    const file = t.files && t.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      UI.notify("Choose a photo file (JPG, PNG or WebP).", "error");
      t.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      UI.notify("That photo is larger than 5 MB. Choose a smaller one.", "error");
      t.value = "";
      return;
    }
    try {
      state.pendingImage = { name: file.name, dataUrl: await readFileAsDataUrl(file) };
      renderAttachPreview();
    } catch (error) {
      fail(error);
    }
  }

  async function onSubmit(event) {
    if (!event.target.matches("[data-chat-composer]")) return;
    event.preventDefault();
    const input = qs("[data-chat-input]");
    const urlInput = qs("[data-chat-image-url]");
    const imageUrl = (urlInput?.value || "").trim() || (state.pendingImage ? state.pendingImage.dataUrl : "");
    await sendMessage(input ? input.value : "", imageUrl);
    clearComposer();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  return { init };
})();
