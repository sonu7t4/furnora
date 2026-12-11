/* ==========================================================================
   Furnora — Scroll reveal
   Fades [data-reveal] elements in as they enter the viewport. Elements added
   later (product grids rendered from the API) are picked up automatically.
   Without JavaScript, or with reduced motion, everything is simply visible.
   ========================================================================== */

const Reveal = (() => {
  let observer = null;

  function show(el) {
    el.classList.add("is-revealed");
  }

  function observe(el) {
    if (el.classList.contains("is-revealed")) return;
    if (observer) observer.observe(el);
    else show(el);
  }

  function scan(root) {
    if (root.matches && root.matches("[data-reveal]")) observe(root);
    root.querySelectorAll && root.querySelectorAll("[data-reveal]").forEach(observe);
  }

  function init() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !("IntersectionObserver" in window)) {
      document.querySelectorAll("[data-reveal]").forEach(show);
      new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((n) => n.nodeType === 1 && scan(n)))).observe(document.body, { childList: true, subtree: true });
      return;
    }

    document.documentElement.classList.add("has-reveal");
    observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          show(entry.target);
          observer.unobserve(entry.target);
        }),
      { rootMargin: "0px 0px -6% 0px", threshold: 0.08 }
    );
    scan(document.body);
    new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((n) => n.nodeType === 1 && scan(n)))).observe(document.body, { childList: true, subtree: true });
  }

  return { init };
})();
