# Furnora — furniture store with 3D & AR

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

## User profile

Signed-in users manage their own details on `account.html`: name, email, and optional phone, address (street / city / postal code), date of birth and country of residence. Optional fields can be given at sign-up (under "Add delivery details") or added later; empty ones show "Not added yet". There is also a separate "Change password" form.

| Endpoint | What it does |
| --- | --- |
| `GET /api/profile` | The signed-in user's profile (never the password hash). |
| `PATCH /api/profile` | Partial update of `name`, `email`, `phone`, `addressStreet`, `addressCity`, `addressPostal`, `dateOfBirth` (`YYYY-MM-DD`, age 13–120), `residency`. Empty text clears an optional field. Duplicate email → `409` with `fields.email`. |
| `POST /api/profile/password` | Body `{ currentPassword, newPassword }`. Wrong current password → `401`; weak new password → `400` with field errors; rate-limited. On success every *other* session of the user is deleted and the current one stays signed in. |

All three return `401` when signed out and only ever act on the session's own user. Errors use the usual `{ error: { code, message, fields } }` shape. `/api/auth/me`, login and register return the same profile fields. Columns are added idempotently in `server/schema.sql`, so existing accounts and the seeded owner keep working with empty values.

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
* **Furnora Concierge** (`js/chatbot.js`, `css/chatbot.css`) is a rule-based help widget: keyword intents, quick replies and real links, no AI or external service. Stock answers and the notify action use the same data and `Notify` helper (`js/notify.js`) as the product page. Its transcript lives in `sessionStorage` only.
* Delivery copy says most orders arrive within 3 days; checkout itself is still not connected.

## Admin panel (owner)

Sign in at http://localhost:5500/login.html with the owner account, then open **Admin** from the account menu (or go to `/admin.html`). Only users with `role = 'admin'` can load the page or any `/api/admin/*` route (guests get 401 or a redirect to sign-in, customers get 403).

**Owner login.** The owner is an ordinary `users` row with `role='admin'`, created on start-up (`db.migrate`) from environment variables:

| Variable | Purpose | Local-dev default |
| --- | --- | --- |
| `ADMIN_EMAIL` | owner's email | `owner@furnora.local` |
| `ADMIN_PASSWORD` | owner's password (8+ chars, a letter and a number) | `Owner-dev-123` |

The defaults apply only outside production. With `NODE_ENV=production` both variables must be set, otherwise no owner is created. If a user with `ADMIN_EMAIL` already exists it is promoted to admin and its password is left unchanged, so change a password through the database rather than by editing the variable.

**What it manages.** Products (every editable column of `products`, plus the photo and 3D model), categories and rooms. A category or room that products still use cannot be deleted until you choose where to move those products. Rows you create or edit are marked `origin='admin'` and are never overwritten or deleted by `npm run seed`; untouched catalogue rows keep following `server/data/catalog.js`. The dev server only seeds an empty database, so run `npm run seed` after changing the catalogue file.

**Uploads.** Photos (JPG, PNG or WebP, 5 MB) go to `assets/uploads/`, models (`.glb`, 40 MB) to `assets/models/`. File types are checked from the file's bytes and names are generated. `assets/uploads/` is git-ignored.

**3D models.** Upload a `.glb` by hand (always available), or use **Convert to 3D**, which is enabled only when a provider is configured:

| Variable | Purpose |
| --- | --- |
| `MODEL3D_PROVIDER` | currently `meshy` |
| `MODEL3D_API_KEY` | the provider's API key (server-side only, never sent to the browser) |
| `MODEL3D_API_BASE` | optional API base URL override |
| `MODEL3D_POLL_MS`, `MODEL3D_TIMEOUT_MS` | optional polling interval (default 5 s) and give-up time (default 15 min) |

`POST /api/admin/products/:id/generate-3d` queues a job (table `model_jobs`). The server sends the saved product photo (JPG or PNG only) to the provider, polls it, downloads the GLB and attaches it with `source: "generated"`. `GET /api/admin/jobs/:id` reports progress, and unfinished jobs resume after a restart. Generated models are approximations: review them before keeping them, and check the provider's licence terms.

**Manual GLB workflow (always available).** Admin → Products → *New product* (or *Edit*) → drop, paste or choose a photo (on a phone, *Take photo* opens the camera) → in the **3D model** card drop or choose a `.glb` → fill in the details → *Create product* / *Save changes* (Ctrl/Cmd + S). *Remove 3D model* clears it and the storefront falls back to the photo. Products without a model keep `model = null`. Attached models are stored as `{ src, source: "manual", uploadedAt, ... }`.

**Admin routes** (all behind `requireAdmin`; JSON errors use `{ error: { code, message, fields } }`):

| Route | Purpose |
| --- | --- |
| `GET /admin.html` | the page; guests are redirected to sign-in, customers get 403 |
| `GET /api/admin/config` | 3D provider status, finish keys, upload limits |
| `GET/POST /api/admin/products`, `GET/PUT/PATCH/DELETE /api/admin/products/:id` | list/search, create, read, replace, partial update (quick stock edits), delete |
| `GET/POST /api/admin/rooms`, `PATCH/DELETE /api/admin/rooms/:id` | rooms; deleting one in use needs `?reassignTo=<other room>` |
| `GET/POST /api/admin/categories`, `PATCH/DELETE /api/admin/categories/:id` | same for categories |
| `POST /api/admin/uploads`, `POST /api/admin/uploads/model` | photo and `.glb` upload (multipart, field `file`) |
| `POST /api/admin/products/:id/generate-3d`, `GET /api/admin/jobs`, `GET /api/admin/jobs/:id` | optional conversion job, recent jobs, job status |

Deleting a product also removes its cart, wishlist and notify-me rows (`ON DELETE CASCADE`). Multipart parsing is a small built-in reader (`server/multipart.js`), so there are no new dependencies. Admin-uploaded models (`<name>-<8 hex>.glb`) and `assets/uploads/` are git-ignored.

**Where to plug in a 3D provider.** `server/model3d.js` has a `PROVIDERS` map; each provider is `{ label, defaultBase, start({ base, key, dataUri }) -> externalId, poll({ base, key, id }) -> { state: "running"|"succeeded"|"failed", progress, glbUrl, error } }`. Only `meshy` is included, written against Meshy's public image-to-3D API but **not tested against the live service**; its request/response mapping was exercised against a local stand-in. Add another entry and set `MODEL3D_PROVIDER` to its key. Jobs cannot be cancelled once submitted; a failed job can be retried from the activity list.

**Run it.** `npm run dev` starts the embedded database and creates the owner. To apply catalogue-file changes to an existing dev database run `npm run seed` with `DATABASE_URL` set (for the embedded one: `postgres://furnora:furnora-dev@localhost:54329/furnora` while `npm run dev` is running). There is no lint or typecheck script in this project.
