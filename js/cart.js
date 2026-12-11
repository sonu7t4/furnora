/* ==========================================================================
   Furnora — Cart page
   ========================================================================== */

const CartPage = (() => {
  const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

  function init() {
    const page = document.querySelector("[data-cart-page]");
    if (!page) return;

    page.addEventListener("click", (event) => {
      const step = event.target.closest("[data-line-step]");
      const remove = event.target.closest("[data-line-remove]");
      if (step) {
        const line = Store.getCart().find((item) => item.id === step.dataset.lineId);
        if (line) Store.setQuantity(line.id, Math.min(10, line.qty + Number(step.dataset.lineStep)));
      } else if (remove) {
        Store.removeFromCart(remove.dataset.lineRemove);
      } else if (event.target.closest("[data-checkout]")) {
        document.querySelector("[data-checkout-section]")?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.querySelector("[data-co-name]")?.focus({ preventScroll: true });
      } else if (event.target.closest("[data-place-order]")) {
        // The form submit handler below does the work; this only stops the
        // button acting as a plain button when JS validation runs first.
      }
    });

    const checkoutForm = page.querySelector("[data-checkout-form]");
    checkoutForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      placeOrder();
    });

    document.addEventListener("store:change", render);
    render();
  }

  /** Group cart lines by seller and total their delivery charges (once per seller). */
  function deliveryBySeller(lines) {
    const groups = new Map();
    lines.forEach((line) => {
      const seller = line.product.seller || {};
      const key = seller.id || "furnora";
      // Backend charges delivery per line (default Rs. 1,500); group the sum per seller.
      const charge = Number(line.product.deliveryCharge ?? 1500);
      if (!groups.has(key)) groups.set(key, { name: seller.storeName || "Furnora", charge: 0 });
      groups.get(key).charge += charge;
    });
    return [...groups.values()];
  }

  async function placeOrder() {
    const page = document.querySelector("[data-cart-page]");
    const errorEl = page.querySelector("[data-place-order-error]");
    const showError = (message) => {
      errorEl.hidden = false;
      errorEl.textContent = message;
    };
    if (!Auth.isSignedIn) return Auth.redirectToLogin("checkout");
    const name = page.querySelector("[data-co-name]").value.trim();
    const phone = page.querySelector("[data-co-phone]").value.trim();
    const street = page.querySelector("[data-co-street]").value.trim();
    const city = page.querySelector("[data-co-city]").value;
    const postal = page.querySelector("[data-co-postal]").value.trim();
    if (!name || !street || !postal) return showError("Please fill in your name, street address and postal code.");
    if (!/^03\d{2}-\d{7}$/.test(phone)) return showError("Please enter your phone as 03XX-XXXXXXX.");
    const paymentMethod = page.querySelector('input[name="paymentMethod"]:checked')?.value || "cod";
    const lines = Store.getCart();
    if (!lines.length) return showError("Your cart is empty.");
    const button = page.querySelector("[data-place-order]");
    button.disabled = true;
    errorEl.hidden = true;
    try {
      const data = await Marketplace.placeOrder({
        address: { name, phone, street, city, postal },
        paymentMethod,
        deliveryMethod: "self",
      });
      const orders = data.orders || [];
      const numbers = orders.map((order) => order.number || order.id).filter(Boolean);
      page.querySelector("[data-checkout-form]").hidden = true;
      const confirmation = page.querySelector("[data-order-confirmation]");
      confirmation.hidden = false;
      page.querySelector("[data-order-numbers]").textContent = numbers.length
        ? `Your order${numbers.length === 1 ? " is" : "s are"} confirmed: ${numbers.join(", ")}. Pay ${paymentMethod === "cod" ? "in cash when your furniture arrives" : `via ${typeof Marketplace !== "undefined" ? Marketplace.paymentLabel(paymentMethod) : paymentMethod}`}.`
        : "Your order is confirmed. You can track it under My orders.";
      confirmation.scrollIntoView({ behavior: "smooth", block: "start" });
      await Store.init(); // the server clears the cart once the order is placed
      render();
    } catch (error) {
      showError(error.message || "Couldn't place your order. Please try again.");
    } finally {
      button.disabled = false;
    }
  }

  function quantityControl(line) {
    return `
      <div class="qty" aria-label="Quantity for ${escapeHtml(line.product.name)}">
        <button class="qty__btn" type="button" data-line-id="${line.id}" data-line-step="-1" aria-label="Decrease quantity"${line.qty <= 1 ? " disabled" : ""}>${Icons.svg("minus", "icon--sm")}</button>
        <span class="qty__value" aria-live="polite">${line.qty}</span>
        <button class="qty__btn" type="button" data-line-id="${line.id}" data-line-step="1" aria-label="Increase quantity">${Icons.svg("plus", "icon--sm")}</button>
      </div>
      <button class="link-btn" type="button" data-line-remove="${line.id}">Remove</button>`;
  }

  function render() {
    const lines = Store.getCart();
    const count = Store.cartCount();
    const subtotal = formatPrice(Store.cartSubtotal());
    const list = document.querySelector("[data-cart-lines]");
    const page = document.querySelector("[data-cart-page]");

    page.classList.toggle("is-empty", lines.length === 0);
    document.querySelector("[data-cart-intro]").textContent = lines.length
      ? `${NUMBER_WORDS[count] || count} considered piece${count === 1 ? "" : "s"}. One space that feels more like you.`
      : "Nothing here yet. Your next favorite piece is waiting.";
    document.querySelector("[data-cart-heading-count]").textContent = `Your items (${count})`;

    list.innerHTML = lines
      .map((line) => {
        const finish = finishLabel(line.product, line.finish);
        return `
          <li class="cart-line">
            <a class="cart-line__media" href="product.html?id=${line.id}"><img src="${escapeHtml(line.product.image)}" alt="${escapeHtml(line.product.name)}" width="148" height="148" loading="lazy" /></a>
            <div class="cart-line__details">
              <h2 class="cart-line__name"><a href="product.html?id=${line.id}">${escapeHtml(line.product.name)}</a></h2>
              <p class="cart-line__variant">${finish}</p>
              <p class="cart-line__unit">${formatPrice(line.product.price)} each</p>
            </div>
            <div class="cart-line__controls">${quantityControl(line)}</div>
            <p class="cart-line__total">${formatPrice(line.product.price * line.qty)}</p>
          </li>`;
      })
      .join("");

    document.querySelectorAll("[data-subtotal-label]").forEach((el) => (el.textContent = `Subtotal · ${count} item${count === 1 ? "" : "s"}`));
    document.querySelectorAll("[data-subtotal], [data-total]").forEach((el) => (el.textContent = subtotal));
    document.querySelector("[data-checkout]").disabled = lines.length === 0;

    // Checkout section: delivery grouped per seller, product + delivery total.
    const checkoutSection = document.querySelector("[data-checkout-section]");
    if (checkoutSection) {
      const confirmation = document.querySelector("[data-order-confirmation]");
      checkoutSection.hidden = lines.length === 0 || (confirmation && !confirmation.hidden);
      const groups = deliveryBySeller(lines);
      const deliveryTotal = groups.reduce((sum, group) => sum + group.charge, 0);
      const deliveryRows = document.querySelector("[data-delivery-rows]");
      if (deliveryRows) {
        deliveryRows.innerHTML = groups
          .map((group) => `<div class="summary__row"><dt>Delivery · ${escapeHtml(group.name)}</dt><dd class="summary__amount">${formatPrice(group.charge)}</dd></div>`)
          .join("");
      }
      const deliverySummary = document.querySelector("[data-delivery-summary]");
      if (deliverySummary) deliverySummary.textContent = lines.length ? formatPrice(deliveryTotal) : "At checkout";
      const checkoutTotal = document.querySelector("[data-checkout-total]");
      if (checkoutTotal) checkoutTotal.textContent = formatPrice(Store.cartSubtotal() + deliveryTotal);
    }
  }

  return { init };
})();
