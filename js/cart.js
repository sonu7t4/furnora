/* ==========================================================================
   LUMINA — Cart page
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
        UI.openInfo("checkout");
      }
    });

    document.addEventListener("store:change", render);
    render();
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
  }

  return { init };
})();
