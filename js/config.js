/* ==========================================================================
   Furnora — Shared configuration, catalogue cache and lookup helpers
   --------------------------------------------------------------------------
   The product catalogue now lives in PostgreSQL (see server/data/catalog.js
   for the seed data) and is loaded through the JSON API. This file holds the
   UI constants plus `Catalog`, a small in-memory cache so that cards, the
   cart and quick view can look products up synchronously once they have been
   fetched.

   3D MODELS
   Each product row has an optional `model` object:
     { src, cameraOrbit?, exposure?, shadowIntensity?, ar?, placement?, credit? }
   A product without a model (model = null) shows its photograph instead and
   simply hides the AR call-to-action — nothing else breaks.
   ========================================================================== */

const MODEL_DEFAULTS = {
  cameraOrbit: "35deg 75deg 115%",
  exposure: 1,
  shadowIntensity: 1,
  ar: true,
  placement: "floor", // "floor" | "wall"
};

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "popular", label: "Most popular" },
  { id: "price-asc", label: "Price: Low to High" },
  { id: "price-desc", label: "Price: High to Low" },
];

/* Finish swatches shared by the catalogue */
const FINISHES = {
  oatmeal: { label: "Oatmeal", color: "var(--swatch-oatmeal)" },
  taupe: { label: "Warm taupe", color: "var(--swatch-taupe)" },
  olive: { label: "Olive", color: "var(--swatch-olive)" },
  natural: { label: "As photographed", color: "var(--swatch-natural)" },
};

/* --------------------------------------------------------------------------
   Catalogue cache
   -------------------------------------------------------------------------- */
const Catalog = (() => {
  const products = new Map();
  let meta = { rooms: [], categories: [], priceRange: { min: 0, max: 0 } };
  let metaPromise = null;

  /** Remember every product we have seen so synchronous lookups work. */
  function remember(list) {
    list.forEach((product) => products.set(product.id, product));
    return list;
  }

  function loadMeta() {
    if (!metaPromise) {
      metaPromise = Api.get("/catalog/meta").then((data) => (meta = data));
      metaPromise.catch(() => (metaPromise = null));
    }
    return metaPromise;
  }

  async function search(params = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") query.set(key, value);
    });
    const data = await Api.get(`/catalog/products${query.size ? "?" + query : ""}`);
    return remember(data.products);
  }

  async function fetchProduct(id) {
    const data = await Api.get(`/catalog/products/${encodeURIComponent(id)}`);
    remember([data.product, ...data.related]);
    return data;
  }

  return {
    remember,
    loadMeta,
    search,
    fetchProduct,
    get: (id) => products.get(id) || null,
    get rooms() {
      return meta.rooms;
    },
    get categories() {
      return meta.categories;
    },
    get priceRange() {
      return meta.priceRange;
    },
  };
})();

/* --------------------------------------------------------------------------
   Lookup helpers
   -------------------------------------------------------------------------- */
const getProduct = (id) => Catalog.get(id);
const getRoom = (id) => Catalog.rooms.find((room) => room.id === id) || null;
const getCategory = (id) => Catalog.categories.find((category) => category.id === id) || null;

/** Resolve the 3D model for a product, or null when it has none. */
function getProductModel(product) {
  if (!product || !product.model || !product.model.src) return null;
  return { ...MODEL_DEFAULTS, ...product.model };
}

/** Display text for a product in a given finish, e.g. "Natural oak / Warm taupe". */
function finishLabel(product, key) {
  if (!key || key === product.finishes[0] || !FINISHES[key]) return product.finish;
  return `${product.finish.split(" / ")[0]} / ${FINISHES[key].label}`;
}

function formatPrice(value) {
  return "Rs. " + value.toLocaleString("en-PK");
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value;
  return div.innerHTML;
}
