# LUMINA — furniture store with 3D & AR

Vanilla HTML / CSS / JavaScript storefront, an Express JSON API and PostgreSQL.
Customers browse a 47-piece catalogue, preview pieces in 3D and AR, and keep a cart and wishlist on their own account.

## Run it

```bash
npm install
npm run dev        # starts an embedded PostgreSQL (data in .pgdata/), seeds it, serves http://localhost:5500
```

`npm run dev` needs no database setup. For a real database set `DATABASE_URL` and run `npm start`
(the schema is applied on start; `npm run seed` loads/updates the catalogue). Set `NODE_ENV=production`
behind HTTPS so the session cookie is marked `Secure`.

On macOS/Linux install the matching embedded binary for dev, e.g. `npm i -D @embedded-postgres/darwin-arm64`.

## Accounts & security

* Register / sign in / sign out via `/api/auth/*`; `login.html`, `signup.html`, `account.html`.
* Passwords: scrypt with a per-user salt. Sessions: random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie; only its SHA-256 hash is stored.
* Cart (`/api/cart`) and wishlist (`/api/wishlist`) require a session and are scoped to the user in SQL. Guests who try to add items are sent to sign in, and the action is replayed afterwards.
* Input is validated in the browser and again on the server. Cross-origin writes are rejected; login/register are rate-limited.

## Layout

```
server/  app.js · routes/ (auth, catalog, shop, notify) · products.js · schema.sql · seed.js · dev.js · data/catalog.js
css/     variables · base · components · pages · responsive
js/      api · config (Catalog cache) · auth · store · components · navigation · model-viewer · products · cart · wishlist · auth-pages · reveal · main
assets/  images · models (GLB)
```

## Catalogue & 3D models

`server/data/catalog.js` is the seed source (rooms, categories, products). Search, room/category/price filters and sorting run in SQL (`GET /api/catalog/products`).

* Products with `model: null` show their photograph and hide the AR button. `ar: false` (ceiling lights) offers 3D only; `placement: "wall"` is used for mirrors.
* The 40 new pieces use CC0 models from [Poly Haven](https://polyhaven.com/models) (artist credited on each product page), packed to single-file GLB with 1024px WebP textures. Their studio images are renders of the same models.
* Sora Lounge Chair keeps its original model. **Aalto Sideboard** uses a representative CC0 model (proportions differ). **Forma, Pebble, Noma, Miro, Etta and Linea have no 3D model yet** — drop a GLB into `assets/models/`, set `model: { src: "assets/models/<id>.glb" }` in the catalogue and run `npm run seed`.

## Stock, notify-me & the Concierge

* **Stock** is a real column (`products.stock_qty`, seeded from `stock` in `server/data/catalog.js`). The API exposes `stockQty` plus a derived `stock`: `out_of_stock` (0), `low_stock` (1–5), `in_stock`. The dev server only seeds an empty database, so on an existing `.pgdata` run `npm run seed` once to apply stock values (the migration adds the column on start).
* **Notify me** is offered only on out-of-stock pieces. `POST /api/notify { productId }` requires a session, takes the email from the account (never from the body), is rate-limited, returns 409 for pieces that are in stock, and ignores duplicates. Requests are stored in `notify_requests`; sending the email is not implemented.
* **LUMINA Concierge** (`js/chatbot.js`, `css/chatbot.css`) is a rule-based help widget: keyword intents, quick replies and real links, no AI or external service. Stock answers and the notify action use the same data and `Notify` helper (`js/notify.js`) as the product page. Its transcript lives in `sessionStorage` only.
* Delivery copy says most orders arrive within 3 days; checkout itself is still not connected.
